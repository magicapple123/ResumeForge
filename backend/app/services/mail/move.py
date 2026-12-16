# SPDX-License-Identifier: Apache-2.0
r"""「不是垃圾邮件」：把误判进垃圾邮件夹的邮件移回收件箱（写回远端）。

顺序与标志回写一致：先调远端 `provider.move`，成功才落库；远端失败一律抛
`MailMoveError` 且**本地不改任何字段**。移动成功后本地把邮件迁到收件箱文件夹、
清空远端 UID（UID 随文件夹变化，下次收件箱同步按 Message-ID 匹配回填）；没有
Message-ID 的行直接删除，依赖下次同步重建。
"""

from __future__ import annotations

import logging

from sqlalchemy.orm import Session

from ...models.mail_account import (
    MAIL_FOLDER_INBOX,
    MAIL_FOLDER_SPAM,
    MailAccount,
    MailFolder,
)
from ...models.mail_content import MAIL_ORIGIN_REMOTE, MailMessage, MailThread
from . import thread_merge
from .common import dataset_key
from .provider.base import MailProvider, MailProviderError

logger = logging.getLogger(__name__)


class MailMoveError(Exception):
    """移回收件箱失败（远端拒绝/网络失败/状态不合法；本地没有任何改动）。"""

    def __init__(self, message: str, *, code: str = "move_failed", retryable: bool = False):
        super().__init__(message)
        self.message = message
        self.code = code
        self.retryable = retryable


def _build_provider(db: Session, account: MailAccount, provider_factory) -> MailProvider:
    if provider_factory is not None:
        return provider_factory(account)
    from .accounts import build_provider_for_account

    return build_provider_for_account(db, account)


def mark_message_not_spam(db: Session, message: MailMessage, *, provider_factory=None) -> None:
    """把一封垃圾邮件移回收件箱；失败抛 `MailMoveError`，本地保持原样。"""
    if message.origin != MAIL_ORIGIN_REMOTE:
        raise MailMoveError("本地草稿不能移回收件箱", code="not_remote")
    if message.remote_deleted_at is not None:
        raise MailMoveError("这封邮件已从服务器删除，无法移回收件箱", code="message_deleted")
    folder = db.get(MailFolder, message.folder_id)
    if folder is None or folder.role != MAIL_FOLDER_SPAM:
        raise MailMoveError("这封邮件不在垃圾邮件夹中", code="not_spam")
    if message.remote_uid is None:
        raise MailMoveError("这封邮件缺少远端标识，请先重新同步", code="missing_uid")
    account = db.get(MailAccount, message.account_id)
    if account is None or account.dataset_key != dataset_key():
        raise MailMoveError("邮件所属账户已删除", code="not_found")
    inbox = (
        db.query(MailFolder)
        .filter(
            MailFolder.account_id == account.id,
            MailFolder.role == MAIL_FOLDER_INBOX,
        )
        .one_or_none()
    )
    if inbox is None:
        raise MailMoveError("账户下没有收件箱文件夹，请先同步文件夹", code="no_inbox")

    provider: MailProvider | None = None
    try:
        provider = _build_provider(db, account, provider_factory)
        provider.move(folder.remote_name, int(message.remote_uid), inbox.remote_name)
    except MailProviderError as exc:
        raise MailMoveError(exc.message, code=exc.code, retryable=exc.retryable) from exc
    finally:
        if provider is not None:
            provider.close()

    message_pk = message.id
    if not (message.message_id or "").strip():
        # 没有 Message-ID：本地行无法在收件箱侧续上，删掉等下次同步重建。
        db.delete(message)
    else:
        message.folder_id = inbox.id
        message.remote_uid = None
        if message.thread_id is not None:
            thread = db.get(MailThread, message.thread_id)
            if thread is not None:
                thread_merge.refresh_thread(db, thread)
    db.commit()
    # commit 后已删除实例的行属性会过期/失效，日志用提交前捕获的主键。
    logger.info("邮件已从垃圾邮件夹移回收件箱 message_id=%s account_id=%s", message_pk, account.id)


__all__ = ["MailMoveError", "mark_message_not_spam"]
