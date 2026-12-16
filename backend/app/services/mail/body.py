# SPDX-License-Identifier: Apache-2.0
"""正文补拉：同步窗口内批量补 + 详情页按需补（`ensure_body`）。

正文属于"可延后"的数据：拉取失败只记错误码，绝不让同步批次失败，也绝不删除
本地行。读取用 `BODY.PEEK[]`，保证同步动作不改已读状态。

`ensure_body` 是 API 详情接口的按需入口（契约要求由 A 提供）：本地没有正文时
拉原邮件、解析、写回 body/attachments，并刷新会话聚合与识别字段。
"""

from __future__ import annotations

import logging

from sqlalchemy.orm import Session

from ...models.mail_account import MailAccount, MailFolder
from ...models.mail_content import MAIL_ORIGIN_REMOTE, MailMessage
from . import sync_store
from .html_style_sanitize import MAIL_BODY_RENDER_VERSION
from .mime import parse_raw
from .provider.base import MailProvider, MailProviderError

logger = logging.getLogger(__name__)


class MailBodyUnavailable(Exception):
    def __init__(self, message: str, *, code: str = "body_unavailable"):
        super().__init__(message)
        self.message = message
        self.code = code


def _provider_for(db: Session, account: MailAccount, provider_factory) -> MailProvider:
    if provider_factory is not None:
        return provider_factory(account)
    from .accounts import build_provider_for_account

    return build_provider_for_account(db, account)


def ensure_body(db: Session, message: MailMessage, *, provider_factory=None) -> None:
    """按需拉取一封远端邮件的正文与附件元数据（BODY.PEEK，不改已读）。

    正文版本落后（#4）时也走重拉：重新解析、重洗并升版本。重拉失败（邮件已删除 /
    拉取异常 / MIME 解析异常）时保留旧正文与旧版本，只记日志返回，不覆盖已有内容。
    """
    if message.origin != MAIL_ORIGIN_REMOTE:
        return
    has_body = bool(message.body_text or message.body_html)
    if has_body and message.body_render_version >= MAIL_BODY_RENDER_VERSION:
        return

    if message.remote_deleted_at is not None:
        if has_body:
            logger.info("原邮件已删除，保留旧正文 message_id=%s", message.id)
            return
        raise MailBodyUnavailable("原邮件已删除", code="message_deleted")
    if message.remote_uid is None:
        if has_body:
            return
        raise MailBodyUnavailable("本地没有这封邮件的正文", code="body_unavailable")
    folder = db.get(MailFolder, message.folder_id)
    account = db.get(MailAccount, message.account_id)
    if folder is None or account is None:
        if has_body:
            logger.info("邮件所属账户或文件夹已删除，保留旧正文 message_id=%s", message.id)
            return
        raise MailBodyUnavailable("邮件所属账户或文件夹已删除", code="account_missing")
    provider = _provider_for(db, account, provider_factory)
    try:
        raw = provider.fetch_raw(folder.remote_name, int(message.remote_uid))
    except MailProviderError as exc:
        if has_body:
            logger.warning("正文重拉失败，保留旧正文 message_id=%s code=%s", message.id, exc.code)
            return
        raise MailBodyUnavailable(exc.message, code=exc.code) from exc
    finally:
        provider.close()
    parsed = parse_raw(raw)
    if parsed.parse_error:
        if has_body:
            logger.warning("正文重拉解析失败，保留旧正文 message_id=%s", message.id)
            return
        raise MailBodyUnavailable("这封邮件的格式异常，无法解析正文", code="parse_error")
    sync_store.store_parsed_body(db, message, parsed)
    db.commit()


def fetch_pending_bodies(
    db: Session,
    *,
    account: MailAccount,
    provider: MailProvider,
    folder_ids: list[int],
    limit: int,
) -> int:
    """同步窗口内补正文（条数有上限；超出的由详情页 ensure_body 按需拉）。"""
    if limit <= 0 or not folder_ids:
        return 0
    pending = sync_store.pending_body_messages(
        db, account_id=account.id, folder_ids=folder_ids, limit=limit
    )
    processed = 0
    for message in pending:
        folder = db.get(MailFolder, message.folder_id)
        if folder is None or message.remote_uid is None:
            continue
        try:
            raw = provider.fetch_raw(folder.remote_name, int(message.remote_uid))
        except MailProviderError as exc:
            logger.info("邮件正文拉取失败 message_id=%s code=%s", message.id, exc.code)
            continue
        parsed = parse_raw(raw)
        if parsed.parse_error:
            logger.info("邮件 MIME 解析失败 message_id=%s", message.id)
            continue
        sync_store.store_parsed_body(db, message, parsed)
        db.flush()
        processed += 1
    return processed


__all__ = ["MailBodyUnavailable", "ensure_body", "fetch_pending_bodies"]
