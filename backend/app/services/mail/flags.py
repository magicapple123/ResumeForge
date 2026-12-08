# SPDX-License-Identifier: Apache-2.0
r"""邮件标志双向同步：本地改 `\Seen` / `\Flagged` 先调远端 STORE，成功才落库。

顺序是硬要求：先写本地再调 Remote 会出现"界面显示已星标、服务器其实没变"，
下次同步又被服务器状态覆盖回去。这里失败一律抛 `MailFlagError` 且**本地不改**。
本地发出的副本（origin=local）没有远端 UID，直接改本地。
"""

from __future__ import annotations

import logging

from sqlalchemy.orm import Session

from ...models.mail_account import MailAccount, MailFolder
from ...models.mail_content import MAIL_ORIGIN_REMOTE, MailMessage
from .common import dataset_key
from .provider.base import MAIL_FLAG_FLAGGED, MAIL_FLAG_SEEN, MailProvider, MailProviderError
from .thread_merge import refresh_thread

logger = logging.getLogger(__name__)


class MailFlagError(Exception):
    """标志更新失败（远端拒绝/网络失败；本地没有任何改动）。"""

    def __init__(self, message: str, *, code: str = "flag_failed", retryable: bool = False):
        super().__init__(message)
        self.message = message
        self.code = code
        self.retryable = retryable


def _build_provider(db: Session, account: MailAccount, provider_factory) -> MailProvider:
    if provider_factory is not None:
        return provider_factory(account)
    from .accounts import build_provider_for_account

    return build_provider_for_account(db, account)


def set_message_flags(
    db: Session,
    message_id: int,
    *,
    is_read: bool | None,
    is_starred: bool | None,
    provider_factory=None,
) -> tuple[bool, bool]:
    """改一封邮件的已读/星标；返回落库后的 (is_read, is_starred)。"""
    message = db.get(MailMessage, int(message_id))
    if message is None or message.dataset_key != dataset_key():
        raise MailFlagError("邮件不存在", code="not_found")
    add: set[str] = set()
    remove: set[str] = set()
    if is_read is not None:
        (add if is_read else remove).add(MAIL_FLAG_SEEN)
    if is_starred is not None:
        (add if is_starred else remove).add(MAIL_FLAG_FLAGGED)
    remote_uid = message.remote_uid
    needs_remote = (
        message.origin == MAIL_ORIGIN_REMOTE
        and remote_uid is not None
        and message.remote_deleted_at is None
        and bool(add or remove)
    )
    if needs_remote and remote_uid is not None:
        account = db.get(MailAccount, message.account_id)
        folder = db.get(MailFolder, message.folder_id)
        if account is None or folder is None:
            raise MailFlagError("邮件所属账户或文件夹已删除", code="not_found")
        provider = _build_provider(db, account, provider_factory)
        try:
            provider.set_flags(
                folder.remote_name,
                int(remote_uid),
                add=frozenset(add),
                remove=frozenset(remove),
            )
        except MailProviderError as exc:
            raise MailFlagError(exc.message, code=exc.code, retryable=exc.retryable) from exc
        finally:
            provider.close()
    if is_read is not None:
        message.is_read = bool(is_read)
    if is_starred is not None:
        message.is_starred = bool(is_starred)
    db.flush()
    if message.thread_id is not None:
        from ...models.mail_content import MailThread

        thread = db.get(MailThread, message.thread_id)
        if thread is not None:
            refresh_thread(db, thread)
    db.commit()
    return bool(message.is_read), bool(message.is_starred)


__all__ = ["MailFlagError", "set_message_flags"]
