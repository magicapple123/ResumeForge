# SPDX-License-Identifier: Apache-2.0
"""求职邮件中心 API：数据集/行查询与账户、文件夹、邮件列表的响应组装。

只做读取与序列化；求职上下文与识别结果的组装在 mail_context.py（本文件保持精简，
避免超过 500 行生产代码预算）。所有查询都按当前数据集过滤，跨数据集的行一律当 404。
"""

from __future__ import annotations

from typing import cast

from fastapi import HTTPException
from sqlalchemy.orm import Session

from ..models.mail_account import MailAccount, MailFolder
from ..models.mail_content import MailAttachment, MailMessage, MailThread
from ..runtime import dataset_scope
from ..schemas.mail import MailAccountOut, MailFolderOut, MailProvider
from ..schemas.mail_content import (
    MailAccountBriefOut,
    MailAttachmentOut,
    MailMessageListItemOut,
    MailThreadBriefOut,
)
from ..services.mail import queries as mail_queries


def current_dataset_key() -> str:
    return dataset_scope.current_dataset_id()


def get_account(db: Session, account_id: int) -> MailAccount:
    account = db.get(MailAccount, account_id)
    if account is None or account.dataset_key != current_dataset_key():
        raise HTTPException(status_code=404, detail="邮箱账户不存在或已解绑")
    return account


def get_message(db: Session, message_id: int) -> MailMessage:
    message = db.get(MailMessage, message_id)
    if message is None or message.dataset_key != current_dataset_key():
        raise HTTPException(status_code=404, detail="邮件不存在或已从服务器删除")
    return message


def get_thread(db: Session, thread_id: int) -> MailThread:
    thread = db.get(MailThread, thread_id)
    if thread is None or thread.dataset_key != current_dataset_key():
        raise HTTPException(status_code=404, detail="邮件会话不存在")
    return thread


def folder_of(db: Session, message: MailMessage) -> MailFolder | None:
    return db.get(MailFolder, message.folder_id)


def account_of(db: Session, account_id: int) -> MailAccount | None:
    return db.get(MailAccount, account_id)


def account_brief(account: MailAccount) -> MailAccountBriefOut:
    return MailAccountBriefOut(
        id=account.id,
        # 列里是 str，取值域由写入校验（MailAccountCreateIn）保证；出口这里按
        # 契约收窄，让响应模型的 Literal 不必再放宽成任意字符串。
        provider=cast(MailProvider, account.provider),
        email_address=account.email_address,
        display_name=account.display_name,
        label=account.label or account.email_address,
    )


def folder_out(folder: MailFolder) -> MailFolderOut:
    return MailFolderOut(
        id=folder.id,
        account_id=folder.account_id,
        remote_name=folder.remote_name,
        display_name=folder.display_name or folder.remote_name,
        role=folder.role,  # type: ignore[arg-type]
        uidvalidity=folder.uidvalidity,
        last_uid=folder.last_uid,
        message_count=folder.message_count,
        unread_count=folder.unread_count,
        last_sync_at=folder.last_sync_at,
        last_error=folder.last_error,
    )


def account_out(db: Session, account: MailAccount) -> MailAccountOut:
    credential = mail_queries.credential_for(db, account.id)
    folders = mail_queries.folders_for_account(db, account.id)
    return MailAccountOut(
        id=account.id,
        provider=account.provider,  # type: ignore[arg-type]
        email_address=account.email_address,
        display_name=account.display_name,
        label=account.label,
        auth_type=account.auth_type,  # type: ignore[arg-type]
        status=account.status,  # type: ignore[arg-type]
        status_reason=account.status_reason,
        settings=account.settings or {},
        capabilities=account.capabilities or {},
        sync_options=account.sync_options or {},
        storage=credential.storage if credential is not None else "session_only",
        has_secret=bool(
            credential
            and (
                credential.secret_ref
                or credential.secret_ciphertext
                or credential.storage == "session_only"
            )
        ),
        last_sync_at=account.last_sync_at,
        last_sync_error=account.last_sync_error,
        unread_count=sum(folder.unread_count for folder in folders),
        message_count=sum(folder.message_count for folder in folders),
        created_at=account.created_at,
        folders=[folder_out(folder) for folder in folders],
    )


def attachment_out(attachment: MailAttachment) -> MailAttachmentOut:
    return MailAttachmentOut(
        id=attachment.id,
        filename=attachment.filename,
        content_type=attachment.content_type,
        size_bytes=attachment.size_bytes,
        source=attachment.source,  # type: ignore[arg-type]
        status=attachment.status,  # type: ignore[arg-type]
        is_inline=attachment.is_inline,
        content_id=attachment.content_id,
        resume_id=attachment.resume_id,
        external_resume_id=attachment.external_resume_id,
        user_file_id=attachment.user_file_id,
        # 远端附件按需下载（缓存未命中时现场取），只要消息还在就可下载；
        # 来源对象被删时下载接口会返回可读错误。
        can_download=True,
    )


def message_item_out(
    message: MailMessage,
    folder: MailFolder | None,
    account: MailAccount,
    thread: MailThread | None = None,
) -> MailMessageListItemOut:
    return MailMessageListItemOut(
        id=message.id,
        thread_id=message.thread_id,
        account=account_brief(account),
        folder_role=(folder.role if folder is not None else "custom"),  # type: ignore[arg-type]
        subject=message.subject,
        snippet=message.snippet,
        from_name=message.from_name,
        from_address=message.from_address,
        received_at=message.received_at,
        is_read=message.is_read,
        is_starred=message.is_starred,
        is_sent=message.is_sent,
        is_draft=message.is_draft,
        has_attachment=message.has_attachment,
        job_related=message.job_related,
        needs_reply=bool(thread.needs_reply) if thread is not None else False,
        category=(thread.category if thread is not None else "other"),  # type: ignore[arg-type]
        remote_deleted=message.remote_deleted_at is not None,
    )


def thread_brief(thread: MailThread) -> MailThreadBriefOut:
    return MailThreadBriefOut(
        id=thread.id,
        subject=thread.subject,
        message_count=thread.message_count,
        unread_count=thread.unread_count,
        last_message_at=thread.last_message_at,
        needs_reply=thread.needs_reply,
        starred=thread.starred,
        category=thread.category,  # type: ignore[arg-type]
        job_related=thread.job_related,
    )
