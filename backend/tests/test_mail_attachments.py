# SPDX-License-Identifier: Apache-2.0
"""附件解析：内部简历走精确导出管线、外部/设备读原件、远端按需缓存。"""

from __future__ import annotations

import pytest
from app.models.external_resume import ExternalResume
from app.models.mail_content import MailAttachment, MailMessage
from app.models.resume import ResumeRecord
from app.services.mail import attachments as attachment_service
from app.services.mail import cache, sync
from app.services.mail.attachments import (
    MailAttachmentError,
    MailAttachmentUnavailable,
    resolve_message_attachment_bytes,
    resolve_picks,
)
from app.services.user_files import save_from_bytes
from tests.test_mail_fakes import days_ago, fake_provider, make_account, make_raw


def _resume(db) -> ResumeRecord:
    row = ResumeRecord(
        title="投递版简历",
        content={"version": 2, "header": {"items": []}, "sections": [], "note": "att"},
        page_limit=1,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def test_internal_resume_uses_export_pipeline(db_session):
    resume = _resume(db_session)
    resolved = resolve_picks(
        db_session,
        [{"source": "internal_resume", "resume_id": resume.id, "export_format": "pdf"}],
    )
    item = resolved[0]
    assert item.data.startswith(b"%PDF")
    assert item.content_type == "application/pdf"
    assert item.filename.endswith(".pdf")
    assert item.artifact_sha256
    assert item.source_content_sha256
    assert item.render_context is not None and item.content is not None


def test_internal_resume_missing_or_deleted(db_session):
    with pytest.raises(MailAttachmentError) as info:
        resolve_picks(db_session, [{"source": "internal_resume", "resume_id": 9999}])
    assert info.value.code == "resume_missing"


def test_external_resume_reads_original_bytes(db_session):
    file_id = save_from_bytes(
        db_session,
        b"%PDF-external-resume",
        original_name="外部简历.pdf",
        mime="application/pdf",
        source_type="external_resume",
        source_ref="",
    )
    row = ExternalResume(file_id=file_id, name="外部简历", text="")
    db_session.add(row)
    db_session.commit()
    db_session.refresh(row)
    resolved = resolve_picks(
        db_session, [{"source": "external_resume", "external_resume_id": row.id}]
    )
    assert resolved[0].data == b"%PDF-external-resume"
    assert resolved[0].content_type == "application/pdf"


def test_device_file_reads_user_file_copy(db_session):
    file_id = save_from_bytes(
        db_session,
        b"device-bytes",
        original_name="设备文件.txt",
        mime="text/plain",
        source_type="mail_attachment",
        source_ref="",
    )
    resolved = resolve_picks(db_session, [{"source": "device", "user_file_id": file_id}])
    assert resolved[0].data == b"device-bytes"
    assert resolved[0].filename == "设备文件.txt"


def test_attachment_size_limits_enforced(db_session, monkeypatch):
    monkeypatch.setattr(attachment_service, "MAX_ATTACHMENT_BYTES", 4)
    file_id = save_from_bytes(
        db_session,
        b"12345",
        original_name="big.bin",
        mime="application/octet-stream",
        source_type="mail_attachment",
        source_ref="",
    )
    with pytest.raises(MailAttachmentError) as info:
        resolve_picks(db_session, [{"source": "device", "user_file_id": file_id}])
    assert info.value.code == "attachment_too_large"


def test_filename_sanitized_against_path_traversal(db_session):
    file_id = save_from_bytes(
        db_session,
        b"x",
        original_name="../../evil.exe",
        mime="application/octet-stream",
        source_type="mail_attachment",
        source_ref="",
    )
    resolved = resolve_picks(db_session, [{"source": "device", "user_file_id": file_id}])
    assert "/" not in resolved[0].filename and "\\" not in resolved[0].filename


def test_remote_attachment_downloaded_cached_and_reused(db_session):
    provider = fake_provider()
    provider.add_message(
        "INBOX",
        make_raw(
            message_id="<att@x>",
            subject="带附件",
            attachments=(("岗位说明.pdf", "application/pdf", b"%PDF-remote"),),
        ),
        internal_date=days_ago(2),
    )
    account = make_account(db_session)
    sync.sync_account_now(
        db_session,
        account.id,
        trigger="manual",
        full=True,
        provider_factory=lambda _account: provider,
    )
    message = db_session.query(MailMessage).one()
    row = db_session.query(MailAttachment).filter_by(message_id=message.id).one()
    assert row.status == "pending"

    data, filename, content_type = resolve_message_attachment_bytes(
        db_session, row, provider_factory=lambda _account: provider
    )
    assert data == b"%PDF-remote"
    assert filename == "岗位说明.pdf"
    assert content_type == "application/pdf"
    assert row.status == "cached" and row.cache_rel_path
    assert cache.resolve_path(db_session, row.cache_rel_path).is_file()
    first_fetch_count = len(provider.raw_fetches)
    # 第二次命中缓存，不再下载
    resolve_message_attachment_bytes(db_session, row, provider_factory=lambda _account: provider)
    assert len(provider.raw_fetches) == first_fetch_count


def test_cache_rejects_path_traversal(db_session):
    with pytest.raises(cache.MailCacheError):
        cache.read_bytes(db_session, "../outside.bin")
    with pytest.raises(cache.MailCacheError):
        cache.read_bytes(db_session, "/etc/passwd")


def test_remote_attachment_unavailable_when_message_deleted(db_session):
    provider = fake_provider()
    provider.add_message(
        "INBOX",
        make_raw(
            message_id="<att2@x>",
            subject="带附件",
            attachments=(("a.pdf", "application/pdf", b"%PDF-a"),),
        ),
        internal_date=days_ago(2),
    )
    account = make_account(db_session)
    sync.sync_account_now(
        db_session,
        account.id,
        trigger="manual",
        full=True,
        provider_factory=lambda _account: provider,
    )
    message = db_session.query(MailMessage).one()
    message.remote_deleted_at = message.received_at
    db_session.commit()
    row = db_session.query(MailAttachment).filter_by(message_id=message.id).one()
    with pytest.raises(MailAttachmentUnavailable):
        resolve_message_attachment_bytes(
            db_session, row, provider_factory=lambda _account: provider
        )


def test_resolve_picks_rejects_unsupported_source(db_session):
    with pytest.raises(MailAttachmentError):
        resolve_picks(db_session, [{"source": "remote"}])
