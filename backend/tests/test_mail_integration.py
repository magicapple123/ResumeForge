# SPDX-License-Identifier: Apache-2.0
"""真实本地 IMAP/SMTP 集成（子 Agent D 的 mail_support，明文 TCP、随机端口）。

只连 127.0.0.1；覆盖 Provider 连接/分页/正文/标志/APPEND、同步的 90 天窗口、
增量、外部删除墓碑、UIDVALIDITY 重扫、按需补正文与真实发信。
"""

from __future__ import annotations

import pytest
from app.models.mail_account import MailAccount, MailFolder
from app.models.mail_content import MailAttachment, MailMessage
from app.models.mail_sync import MailSyncRun
from app.schemas.mail_content import MailSendIn
from app.services.mail import sync
from app.services.mail.common import dataset_key
from app.services.mail.mime import parse_raw
from app.services.mail.provider import build_provider
from app.services.mail.provider.base import (
    MailCredentialSecret,
    OutgoingAttachment,
    OutgoingMessage,
    RemoteAddress,
)
from app.services.mail.send import send_mail
from tests.mail_support import (
    JOBSEEKER,
    SMTP_ACCOUNTS,
    LocalImapServer,
    LocalSmtpServer,
    register_imap_accounts,
    seed_standard,
)


@pytest.fixture()
def servers():
    with LocalImapServer() as imap, LocalSmtpServer(accounts=SMTP_ACCOUNTS) as smtp:
        register_imap_accounts(imap)
        seeded = seed_standard(imap)
        imap.clear_command_log()
        yield imap, smtp, seeded


def _settings(imap, smtp) -> dict:
    return {
        "imap_host": imap.host,
        "imap_port": imap.port,
        "imap_security": "none",
        "smtp_host": smtp.host,
        "smtp_port": smtp.port,
        "smtp_security": "none",
    }


def _account(db, imap, smtp, *, provider="imap", auth_type="password") -> MailAccount:
    account = MailAccount(
        dataset_key=dataset_key(),
        provider=provider,
        email_address=JOBSEEKER.address,
        display_name=JOBSEEKER.display_name,
        auth_type=auth_type,
        status="active",
        settings=_settings(imap, smtp),
        sync_options={"first_sync_days": 90},
    )
    db.add(account)
    db.commit()
    db.refresh(account)
    return account


def _factory(account):
    return build_provider(
        account, MailCredentialSecret(auth_type="password", password=JOBSEEKER.password)
    )


def _sync(db, account, *, full=True) -> dict:
    return sync.sync_account_now(
        db, account.id, trigger="manual", full=full, provider_factory=_factory
    )


def test_provider_connects_lists_folders_and_sends(servers):
    imap, smtp, _seeded = servers
    account = MailAccount(
        provider="imap", email_address=JOBSEEKER.address, settings=_settings(imap, smtp)
    )
    provider = _factory(account)
    try:
        probe = provider.test_connection()
        assert probe.ok is True, probe.error
        roles = {folder.role for folder in probe.folders}
        assert {"inbox", "sent"} <= roles
        receipt = provider.send(
            OutgoingMessage(
                from_address=JOBSEEKER.address,
                to=(RemoteAddress(name="王敏", address="hr@acme.example.test"),),
                subject="应聘后端工程师",
                body_text="您好，这是我的简历。",
                attachments=(
                    OutgoingAttachment(
                        filename="简历.pdf", content_type="application/pdf", data=b"%PDF-real"
                    ),
                ),
            )
        )
    finally:
        provider.close()
    assert receipt.accepted == ("hr@acme.example.test",)
    captured = smtp.wait_for_message()
    assert captured.subject == "应聘后端工程师"
    assert captured.attachments()[0][0] == "简历.pdf"


def test_provider_fetch_page_and_peek_does_not_mark_seen(servers):
    imap, smtp, seeded = servers
    account = MailAccount(
        provider="imap", email_address=JOBSEEKER.address, settings=_settings(imap, smtp)
    )
    provider = _factory(account)
    try:
        inbox = next(folder for folder in provider.list_folders() if folder.role == "inbox")
        page = provider.fetch_page(inbox, limit=200)
        assert page.complete is True
        assert len(page.messages) == seeded.count("INBOX")
        raw = provider.fetch_raw("INBOX", seeded.uid("single_recipient"))
    finally:
        provider.close()
    parsed = parse_raw(raw)
    assert "笔试" in parsed.subject
    flags = next(
        message.flags
        for message in imap.messages(JOBSEEKER.address, "INBOX")
        if message.uid == seeded.uid("single_recipient")
    )
    assert r"\Seen" not in flags, "同步读取用 BODY.PEEK，不得改已读"
    assert not any("STORE" in line.upper() for line in imap.command_log)


def test_sync_full_90_days_flags_and_html_sanitize(db_session, servers, monkeypatch):
    monkeypatch.setenv("MAIL_SYNC_BODY_LIMIT", "50")
    imap, smtp, seeded = servers
    account = _account(db_session, imap, smtp)
    result = _sync(db_session, account, full=True)

    assert result["status"] == "succeeded"
    assert result["trusted"] is True
    rows = db_session.query(MailMessage).all()
    subjects = {row.subject for row in rows}
    assert "自动回复：已收到" not in subjects
    inbox_count = (
        db_session.query(MailMessage)
        .join(MailFolder, MailMessage.folder_id == MailFolder.id)
        .filter(MailFolder.role == "inbox")
        .count()
    )
    assert inbox_count == len(seeded.within_90("INBOX"))
    sent_count = (
        db_session.query(MailMessage)
        .join(MailFolder, MailMessage.folder_id == MailFolder.id)
        .filter(MailFolder.role == "sent")
        .count()
    )
    assert sent_count >= 1

    starred = next(row for row in rows if row.subject.startswith("面试反馈"))
    assert starred.is_read is True and starred.is_starred is True

    xss = next(row for row in rows if row.subject == "本周岗位汇总")
    assert xss.body_html and "script" not in xss.body_html
    assert "javascript:" not in xss.body_html
    assert "data-blocked-src=" in xss.body_html
    attachment = db_session.query(MailAttachment).filter_by(message_id=xss.id).count()
    assert attachment == 0

    run = db_session.get(MailSyncRun, result["run_id"])
    assert run.trusted is True
    roles = {item["role"] for item in run.folder_results}
    assert {"inbox", "sent", "drafts", "archive"} <= roles


def test_sync_incremental_external_delete_tombstone(db_session, servers):
    imap, smtp, seeded = servers
    account = _account(db_session, imap, smtp)
    _sync(db_session, account, full=True)
    boundary_subject = "90 天窗口内边界邮件"
    row = db_session.query(MailMessage).filter_by(subject=boundary_subject).one()

    imap.delete_message(JOBSEEKER.address, "INBOX", seeded.uid("boundary_89"))
    _sync(db_session, account, full=False)
    db_session.refresh(row)
    assert row.remote_deleted_at is None, "增量批次不得删除"

    _sync(db_session, account, full=True)
    db_session.refresh(row)
    assert row.remote_deleted_at is not None, "完整快照必须设置墓碑"


def test_sync_uidvalidity_change_without_duplicates(db_session, servers):
    imap, smtp, seeded = servers
    account = _account(db_session, imap, smtp)
    _sync(db_session, account, full=True)
    before = db_session.query(MailMessage).count()
    target_uid = seeded.uid("single_recipient")
    raw = imap.raw_message(JOBSEEKER.address, "INBOX", target_uid)

    imap.bump_uidvalidity(JOBSEEKER.address, "INBOX", clear=True)
    imap.append(JOBSEEKER.address, "INBOX", raw, flags=(r"\Seen",))
    _sync(db_session, account, full=True)
    rows = db_session.query(MailMessage).all()
    message_id = seeded.message_id_of("single_recipient").strip("<>")
    matches = [row for row in rows if row.message_id == message_id]
    assert len(matches) == 1, "UIDVALIDITY 变化后不得重复插入"
    assert before >= 1 and len(rows) >= 1


def test_reconcile_flags_writes_back_to_server(db_session, servers):
    imap, smtp, seeded = servers
    account = _account(db_session, imap, smtp)
    _sync(db_session, account, full=True)
    row = db_session.query(MailMessage).filter_by(subject="笔试通知：后端工程师").one()
    sync.reconcile_message_flags(
        db_session,
        row.id,
        is_read=True,
        is_starred=True,
        provider_factory=_factory,
    )
    db_session.refresh(row)
    assert row.is_read is True and row.is_starred is True
    flags = next(
        message.flags
        for message in imap.messages(JOBSEEKER.address, "INBOX")
        if message.uid == seeded.uid("single_recipient")
    )
    assert r"\Seen" in flags and r"\Flagged" in flags


def test_ensure_body_fetches_on_demand_without_marking_seen(db_session, servers, monkeypatch):
    monkeypatch.setenv("MAIL_SYNC_BODY_LIMIT", "0")
    imap, smtp, seeded = servers
    account = _account(db_session, imap, smtp)
    _sync(db_session, account, full=True)
    row = db_session.query(MailMessage).filter_by(subject="笔试通知：后端工程师").one()
    assert row.body_text == ""
    sync.ensure_body(db_session, row, provider_factory=_factory)
    db_session.refresh(row)
    assert "笔试" in row.body_text
    flags = next(
        message.flags
        for message in imap.messages(JOBSEEKER.address, "INBOX")
        if message.uid == seeded.uid("single_recipient")
    )
    assert r"\Seen" not in flags


def test_send_mail_through_real_smtp_and_append_sent(db_session, servers):
    imap, smtp, _seeded = servers
    account = _account(db_session, imap, smtp)
    payload = MailSendIn(
        account_id=account.id,
        to=["hr@acme.example.test"],
        subject="应聘后端工程师 - 集成测试",
        body_text="附件是我最新版本的简历。",
        attachments=[
            {
                "source": "device",
                "user_file_id": _device_file_id(db_session),
            }
        ],
    )
    result = send_mail(db_session, payload, provider_factory=_factory)
    assert result.ok is True
    assert result.remote_saved is True, result.warning
    captured = smtp.wait_for_message()
    assert captured.subject == "应聘后端工程师 - 集成测试"
    filename, _content_type, data = captured.attachments()[0]
    assert filename.endswith(".pdf") and data.startswith(b"%PDF")
    local = db_session.get(MailMessage, result.local_message_id)
    assert local is not None and local.origin == "local"
    from email import message_from_bytes
    from email.policy import default as default_policy

    sent_messages = imap.messages(JOBSEEKER.address, "Sent")
    subjects = {
        str(message_from_bytes(message.raw, policy=default_policy)["Subject"])
        for message in sent_messages
    }
    assert "应聘后端工程师 - 集成测试" in subjects, "APPEND 后服务器已发送文件夹应能看到本地副本"


def _device_file_id(db) -> int:
    from app.services.user_files import save_from_bytes

    return save_from_bytes(
        db,
        b"%PDF-1.4 device resume bytes",
        original_name="集成测试简历.pdf",
        mime="application/pdf",
        source_type="mail_attachment",
        source_ref="mail:integration",
    )
