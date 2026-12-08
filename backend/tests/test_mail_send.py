# SPDX-License-Identifier: Apache-2.0
"""发送链路：失败保留草稿、成功本地副本 + APPEND + 投递账本、回复收件人推导。"""

from __future__ import annotations

import pytest
from app.models.job import Job
from app.models.mail_content import MailAttachment, MailMessage, MailThread
from app.models.mail_sync import MailDraft
from app.models.resume import ResumeRecord
from app.models.resume_delivery import DELIVERY_SOURCE_MAIL, ResumeDeliveryRecord
from app.models.user_file import UserFile
from app.schemas.mail_content import MailSendIn
from app.services.mail.provider.base import MailProviderError
from app.services.mail.send import MailSendError, send_mail
from app.services.user_files import save_from_bytes
from tests.test_mail_fakes import fake_provider, make_account


def _payload(account, **overrides) -> MailSendIn:
    data = {
        "account_id": account.id,
        "kind": "compose",
        "to": ["hr@acme.example.test"],
        "subject": "应聘后端工程师",
        "body_text": "您好，附件是我的简历。",
    }
    data.update(overrides)
    return MailSendIn(**data)


def _device_file(db, data: bytes = b"device-file-bytes") -> UserFile:
    file_id = save_from_bytes(
        db,
        data,
        original_name="我的简历.pdf",
        mime="application/pdf",
        source_type="mail_attachment",
        source_ref="mail:test",
    )
    return db.get(UserFile, file_id)


def test_send_success_writes_local_copy_and_appends(db_session):
    provider = fake_provider()
    account = make_account(db_session)
    file = _device_file(db_session)
    payload = _payload(
        account,
        attachments=[{"source": "device", "user_file_id": file.id}],
    )
    result = send_mail(db_session, payload, provider_factory=lambda _account: provider)

    assert result.ok is True
    assert result.message_id
    assert result.local_message_id is not None
    assert result.remote_saved is True
    assert len(provider.sent_messages) == 1
    sent = provider.sent_messages[0]
    assert sent.attachments[0].filename == "我的简历.pdf"
    assert len(provider.appended) == 1

    local = db_session.get(MailMessage, result.local_message_id)
    assert local is not None
    assert local.origin == "local"
    assert local.is_sent is True
    assert local.subject == "应聘后端工程师"
    attachments = db_session.query(MailAttachment).filter_by(message_id=local.id).all()
    assert len(attachments) == 1
    assert attachments[0].source == "device"
    draft = db_session.query(MailDraft).one()
    assert draft.status == "sent"
    assert draft.error == ""
    thread = db_session.get(MailThread, local.thread_id)
    assert thread is not None and thread.has_outbound is True


def test_send_failure_keeps_draft_and_attachments(db_session):
    provider = fake_provider()
    provider.send_error = MailProviderError("SMTP 服务器拒绝", retryable=True, code="network")
    account = make_account(db_session)
    file = _device_file(db_session)
    payload = _payload(
        account,
        subject="失败也要保留",
        body_text="这段正文不能丢",
        attachments=[{"source": "device", "user_file_id": file.id}],
    )
    with pytest.raises(MailSendError) as info:
        send_mail(db_session, payload, provider_factory=lambda _account: provider)
    assert info.value.saved_draft_id is not None
    assert info.value.retryable is True

    draft = db_session.get(MailDraft, info.value.saved_draft_id)
    assert draft is not None
    assert draft.status == "failed"
    assert draft.error
    assert draft.payload["subject"] == "失败也要保留"
    assert draft.payload["body_text"] == "这段正文不能丢"
    assert len(draft.payload["attachments"]) == 1
    assert db_session.query(MailMessage).count() == 0


def test_send_append_failure_only_warns(db_session):
    provider = fake_provider()
    provider.append_error = MailProviderError("APPEND 失败", retryable=True, code="append_failed")
    account = make_account(db_session)
    result = send_mail(db_session, _payload(account), provider_factory=lambda _account: provider)
    assert result.ok is True
    assert result.remote_saved is False
    assert result.warning
    assert db_session.query(MailMessage).filter(MailMessage.origin == "local").count() == 1


def _seed_original(db, account) -> MailMessage:
    from datetime import datetime

    from app.models.mail_account import MailFolder
    from app.services.mail.common import dataset_key

    folder = MailFolder(
        dataset_key=account.dataset_key,
        account_id=account.id,
        remote_name="INBOX",
        display_name="收件箱",
        role="inbox",
        uidvalidity=1,
    )
    db.add(folder)
    db.flush()
    original = MailMessage(
        dataset_key=dataset_key(),
        account_id=account.id,
        folder_id=folder.id,
        message_id="orig-1@acme.example.test",
        subject="面试邀请：后端工程师",
        from_address="hr@acme.example.test",
        to_list=[{"name": "", "address": "me@example.test"}],
        cc_list=[{"name": "", "address": "mentor@acme.example.test"}],
        reply_to_list=[{"name": "", "address": "reply-to@acme.example.test"}],
        received_at=datetime(2026, 1, 1, 12, 0, 0),
    )
    db.add(original)
    db.commit()
    db.refresh(original)
    return original


def test_reply_uses_reply_to_and_in_reply_to_headers(db_session):
    provider = fake_provider()
    account = make_account(db_session)
    original = _seed_original(db_session, account)

    payload = _payload(
        account,
        kind="reply",
        to=[],
        in_reply_to_message_id=original.id,
        subject="",
        body_text="可以参加。",
    )
    result = send_mail(db_session, payload, provider_factory=lambda _account: provider)
    sent = provider.sent_messages[0]
    # 有 Reply-To 时按邮件协议优先回复 Reply-To（而不是 From）
    assert sent.to[0].address == "reply-to@acme.example.test"
    assert sent.headers["In-Reply-To"] == "<orig-1@acme.example.test>"
    assert "orig-1@acme.example.test" in sent.headers["References"]
    assert sent.subject.startswith("Re:")
    local = db_session.get(MailMessage, result.local_message_id)
    assert local.in_reply_to == "orig-1@acme.example.test"


def test_reply_all_excludes_self_and_keeps_other_recipients(db_session):
    provider = fake_provider()
    account = make_account(db_session)
    original = _seed_original(db_session, account)

    payload = _payload(account, kind="reply_all", to=[], cc=[], in_reply_to_message_id=original.id)
    send_mail(db_session, payload, provider_factory=lambda _account: provider)
    sent = provider.sent_messages[0]
    addresses = {item.address for item in (*sent.to, *sent.cc)}
    assert "mentor@acme.example.test" in addresses
    assert account.email_address not in addresses


def test_send_with_internal_resume_freezes_delivery_record(db_session):
    provider = fake_provider()
    account = make_account(db_session)
    job = Job(title="后端工程师", company="示例科技")
    db_session.add(job)
    db_session.commit()
    resume = ResumeRecord(
        title="投递版简历",
        content={"version": 2, "header": {"items": []}, "sections": [], "note": "mail"},
        page_limit=1,
    )
    db_session.add(resume)
    db_session.commit()
    db_session.refresh(resume)

    payload = _payload(
        account,
        attachments=[{"source": "internal_resume", "resume_id": resume.id, "export_format": "pdf"}],
        job_id=job.id,
    )
    result = send_mail(db_session, payload, provider_factory=lambda _account: provider)
    assert result.delivery_record_id is not None
    delivery = db_session.get(ResumeDeliveryRecord, result.delivery_record_id)
    assert delivery is not None
    assert delivery.source == DELIVERY_SOURCE_MAIL
    assert delivery.source_mail_message_id == result.local_message_id
    assert delivery.mail_account_id == account.id
    assert delivery.job_title == "后端工程师"
    # 附件字节来自真实精确导出管线
    sent = provider.sent_messages[0]
    assert sent.attachments[0].data.startswith(b"%PDF")
    assert db_session.query(ResumeDeliveryRecord).count() == 1


def test_send_invalid_recipient_rejected_and_draft_saved(db_session):
    provider = fake_provider()
    account = make_account(db_session)
    payload = _payload(account, to=["not-an-email"])
    with pytest.raises(MailSendError) as info:
        send_mail(db_session, payload, provider_factory=lambda _account: provider)
    assert info.value.code == "invalid_recipient"
    draft = db_session.get(MailDraft, info.value.saved_draft_id)
    assert draft is not None and draft.status == "failed"


def test_send_unknown_account_rejected(db_session):
    provider = fake_provider()
    payload = MailSendIn(account_id=999, to=["hr@acme.example.test"], subject="x")
    with pytest.raises(MailSendError) as info:
        send_mail(db_session, payload, provider_factory=lambda _account: provider)
    assert info.value.code == "account_missing"
