# SPDX-License-Identifier: Apache-2.0
"""#4 正文版本与按需重拉：旧版本打开重拉重洗升版本；重拉失败保留旧正文。"""

from __future__ import annotations

from datetime import datetime
from email.message import EmailMessage

from app.models.mail_account import MailAccount, MailFolder
from app.models.mail_content import (
    MAIL_ORIGIN_REMOTE,
    MailAttachment,
    MailMessage,
    MailThread,
)
from app.services.mail import sync_store
from app.services.mail.body import ensure_body
from app.services.mail.html_style_sanitize import MAIL_BODY_RENDER_VERSION
from app.services.mail.mime import parse_raw
from app.services.mail.provider.base import MailProviderError
from tests.test_mail_fakes import make_raw


class _OkProvider:
    def __init__(self, raw: bytes) -> None:
        self._raw = raw
        self.closed = False

    def fetch_raw(self, _folder_name: str, _uid: int) -> bytes:
        return self._raw

    def close(self) -> None:
        self.closed = True


class _FailingProvider:
    def fetch_raw(self, _folder_name: str, _uid: int) -> bytes:
        raise MailProviderError("认证失败", retryable=False, code="auth_failed")

    def close(self) -> None:
        return None


def _seed(db, *, body_text: str, body_html: str, version: int) -> MailMessage:
    account = MailAccount(provider="imap", email_address="me@example.test", status="active")
    db.add(account)
    db.flush()
    folder = MailFolder(account_id=account.id, remote_name="INBOX", role="inbox")
    db.add(folder)
    db.flush()
    message = MailMessage(
        account_id=account.id,
        folder_id=folder.id,
        remote_uid=1,
        origin=MAIL_ORIGIN_REMOTE,
        subject="旧邮件",
        received_at=datetime(2026, 3, 1, 9, 0),
        body_text=body_text,
        body_html=body_html,
        body_render_version=version,
    )
    db.add(message)
    db.flush()
    return message


def test_ensure_body_upgrades_stale_version_and_refreshes_body(db_session):
    raw = make_raw(subject="新邮件", text="新正文内容", html="<p>新正文内容</p>")
    message = _seed(db_session, body_text="旧正文", body_html="旧html", version=0)

    ensure_body(db_session, message, provider_factory=lambda _account: _OkProvider(raw))

    db_session.refresh(message)
    assert "新正文内容" in message.body_text
    assert "新正文内容" in message.body_html
    assert message.body_render_version == MAIL_BODY_RENDER_VERSION


def test_ensure_body_keeps_stored_body_when_repull_fails(db_session):
    message = _seed(db_session, body_text="旧正文", body_html="旧html", version=0)

    ensure_body(db_session, message, provider_factory=lambda _account: _FailingProvider())

    db_session.refresh(message)
    assert message.body_text == "旧正文"
    assert message.body_html == "旧html"
    assert message.body_render_version == 0


def test_store_parsed_body_records_current_render_version(db_session):
    raw = make_raw(text="落库正文", html="<p>落库正文</p>")
    parsed = parse_raw(raw)
    message = _seed(db_session, body_text="", body_html="", version=0)

    sync_store.store_parsed_body(db_session, message, parsed)

    assert message.body_render_version == MAIL_BODY_RENDER_VERSION
    assert "落库正文" in message.body_text


def _cid_raw() -> bytes:
    message = EmailMessage()
    message.set_content("body")
    message.add_alternative('<div><img src="cid:1.png"></div>', subtype="html")
    message.add_attachment(
        b"\x89PNG\r\n\x1a\n" + b"0" * 64,
        maintype="image",
        subtype="png",
        filename="logo.png",
        disposition="attachment",
    )
    image = list(message.iter_attachments())[-1]
    image["Content-ID"] = "<1.png>"
    return message.as_bytes()


def test_ensure_body_reparse_recomputes_inline_flag_and_attachment(db_session):
    """旧版本重拉重解析后：cid 图标记为内联，普通附件位与会话标志随之重算。"""
    message = _seed(
        db_session,
        body_text="旧正文",
        body_html='<div><img src="cid:1.png"></div>',
        version=1,
    )
    old_attachment = MailAttachment(
        message_id=message.id,
        filename="logo.png",
        content_type="image/png",
        content_id="1.png",
        is_inline=False,
        source="remote",
        status="pending",
    )
    db_session.add(old_attachment)
    thread = MailThread(
        account_id=message.account_id,
        subject_key="x",
        subject="x",
        has_attachment=True,
    )
    db_session.add(thread)
    db_session.flush()
    message.thread_id = thread.id
    db_session.flush()

    ensure_body(db_session, message, provider_factory=lambda _account: _OkProvider(_cid_raw()))

    db_session.refresh(message)
    assert message.body_render_version == MAIL_BODY_RENDER_VERSION
    assert message.has_attachment is False
    active = [
        item
        for item in db_session.query(MailAttachment).filter(
            MailAttachment.message_id == message.id
        )
        if item.status != "missing"
    ]
    assert len(active) == 1
    assert active[0].is_inline is True
    assert active[0].content_id == "1.png"
    db_session.refresh(thread)
    assert thread.has_attachment is False
