# SPDX-License-Identifier: Apache-2.0
"""同步的落库层：文件夹游标、邮件 upsert、删除对账、正文/附件落库。

`sync.py` 负责"编排"（建 run、逐页拉取、失败收尾），这里负责"一次改动怎么写库"。
两条硬语义：

1. **墓碑只能由完整可信快照设置/清除**（`finish_folder` 里按 effective_full +
   complete 判定）；增量批次绝不删行、绝不设置墓碑。
2. **UIDVALIDITY 变化 = UID 空间重建**：先把旧行的 remote_uid 置空（绕开
   `(folder_id, remote_uid)` 唯一约束），再按 Message-ID 匹配更新；没匹配上的旧行
   在完整重扫后墓碑化——不复制、不重复插。
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from datetime import datetime

from sqlalchemy import func
from sqlalchemy.orm import Session

from ...models.mail_account import (
    MAIL_FOLDER_DRAFTS,
    MAIL_FOLDER_SENT,
    MAIL_SYNCED_FOLDER_ROLES,
    MailAccount,
    MailFolder,
)
from ...models.mail_content import (
    MAIL_ORIGIN_LOCAL,
    MAIL_ORIGIN_REMOTE,
    MailAttachment,
    MailMessage,
    MailThread,
)
from ...models.mail_sync import MailSyncRun
from ...models.profile import utcnow
from . import thread_merge
from .common import dataset_key, normalize_message_id
from .html_style_sanitize import MAIL_BODY_RENDER_VERSION
from .mime import ParsedMessage
from .provider.base import (
    MAIL_FLAG_DRAFT,
    MAIL_FLAG_FLAGGED,
    MAIL_FLAG_SEEN,
    RemoteFolder,
    RemoteMessageSummary,
)

logger = logging.getLogger(__name__)


@dataclass
class FolderOutcome:
    """一个文件夹本轮同步的结论（写进 mail_sync_run.folder_results）。"""

    folder_id: int
    role: str
    complete: bool = False
    effective_full: bool = False
    last_uid: int = 0
    uidvalidity: int = 0
    fetched: int = 0
    updated: int = 0
    deleted: int = 0
    error: str = ""
    seen_uids: set[int] = field(default_factory=set)

    @property
    def trusted(self) -> bool:
        return self.complete and not self.error and self.effective_full

    def result_dict(self) -> dict:
        return {
            "folder_id": self.folder_id,
            "role": self.role,
            "phase": "done" if self.complete else "failed",
            "last_uid": self.last_uid,
            "uidvalidity": self.uidvalidity,
            "trusted": self.complete and not self.error,
            "error": self.error,
            "fetched": self.fetched,
            "updated": self.updated,
            "deleted": self.deleted,
        }


def upsert_folders(
    db: Session, account: MailAccount, remote_folders: list[RemoteFolder]
) -> dict[str, MailFolder]:
    """把远端文件夹登记/更新到本地，返回 remote_name → MailFolder。"""
    from .provider.presets import folder_role_from_name

    existing = {
        folder.remote_name: folder
        for folder in db.query(MailFolder).filter(MailFolder.account_id == account.id).all()
    }
    synced_roles: dict[str, MailFolder] = {}
    for folder in existing.values():
        if folder.role in MAIL_SYNCED_FOLDER_ROLES:
            synced_roles[folder.role] = folder
    mapping: dict[str, MailFolder] = {}
    for remote in remote_folders:
        role = remote.role or folder_role_from_name(remote.display_name or remote.name)
        local = existing.get(remote.name)
        if local is None:
            local = MailFolder(
                dataset_key=dataset_key(),
                account_id=account.id,
                remote_name=remote.name[:255],
                display_name=(remote.display_name or remote.name)[:255],
                role=role,
            )
            db.add(local)
            existing[remote.name] = local
            db.flush()
        else:
            local.display_name = (remote.display_name or remote.name)[:255]
            local.role = role
        if role in MAIL_SYNCED_FOLDER_ROLES:
            previous = synced_roles.get(role)
            if previous is not None and previous.id != local.id:
                # 同一角色只允许一个文件夹参与同步（例如服务器把旧 Sent 改名后又建了
                # 新的 "Sent Items"）：旧行降级成 custom，避免两处写同一个 role。
                previous.role = "custom"
            synced_roles[role] = local
        # uidvalidity 刻意**不在这里更新**：它是否变化是同步层判定"整夹重扫"的依据，
        # 先写成本地等于远端就等于把变化悄悄抹掉（UID 空间重建会被当成增量）。
        local.uidnext = int(remote.uidnext or 0)
        local.message_count = int(remote.message_count or 0)
        local.unread_count = int(remote.unread_count or 0)
        mapping[remote.name] = local
    db.flush()
    return mapping


def reset_folder_uid_space(db: Session, folder: MailFolder, remote_uidvalidity: int) -> None:
    """UIDVALIDITY 变化：旧 UID 全部作废（置空），游标归零，等待整夹重扫匹配。"""
    rows = (
        db.query(MailMessage)
        .filter(MailMessage.folder_id == folder.id, MailMessage.remote_uid.isnot(None))
        .all()
    )
    for row in rows:
        row.remote_uid = None
        row.remote_uidvalidity = None
    folder.uidvalidity = int(remote_uidvalidity or 0)
    folder.uidnext = 0
    folder.last_uid = 0
    folder.last_complete_uid = 0
    db.flush()
    logger.info(
        "邮件文件夹 UIDVALIDITY 变化，已重置游标 folder_id=%s 行数=%s", folder.id, len(rows)
    )


def _find_existing(
    db: Session, *, account: MailAccount, folder: MailFolder, summary: RemoteMessageSummary
) -> MailMessage | None:
    by_uid = (
        db.query(MailMessage)
        .filter(MailMessage.folder_id == folder.id, MailMessage.remote_uid == int(summary.uid))
        .one_or_none()
    )
    if by_uid is not None:
        return by_uid
    normalized = normalize_message_id(summary.message_id)
    if not normalized:
        return None
    lowered = func.lower(MailMessage.message_id)
    same_folder = (
        db.query(MailMessage)
        .filter(MailMessage.folder_id == folder.id, lowered == normalized.casefold())
        .one_or_none()
    )
    if same_folder is not None:
        return same_folder
    # 本地已发送副本 vs 服务器已发送文件夹：同一封邮件只能有一行（发送成功时先写了
    # origin=local 的副本，后续同步把远端 UID 补到这一行上）。
    return (
        db.query(MailMessage)
        .filter(
            MailMessage.account_id == account.id,
            MailMessage.origin == MAIL_ORIGIN_LOCAL,
            lowered == normalized.casefold(),
        )
        .order_by(MailMessage.id.asc())
        .first()
    )


def _address_dicts(values) -> list[dict]:
    result: list[dict] = []
    for item in values or ():
        address = str(getattr(item, "address", "") or "").strip()
        if not address:
            continue
        result.append(
            {"name": str(getattr(item, "name", "") or "")[:200], "address": address[:320]}
        )
    return result


def apply_summary(
    db: Session,
    *,
    account: MailAccount,
    folder: MailFolder,
    summary: RemoteMessageSummary,
    run: MailSyncRun,
) -> tuple[MailMessage, bool]:
    """落一封邮件的头信息；返回 (行, 是否新建)。不 commit。"""
    flags = set(summary.flags or ())
    role = folder.role
    received_at = summary.internal_date or utcnow()
    row = _find_existing(db, account=account, folder=folder, summary=summary)
    created = row is None
    if row is None:
        row = MailMessage(
            dataset_key=dataset_key(),
            account_id=account.id,
            folder_id=folder.id,
            origin=MAIL_ORIGIN_REMOTE,
            received_at=received_at,
        )
        db.add(row)
    row.folder_id = folder.id
    row.remote_uid = int(summary.uid)
    row.remote_uidvalidity = int(folder.uidvalidity or 0)
    row.message_id = normalize_message_id(summary.message_id) or row.message_id
    row.in_reply_to = normalize_message_id(summary.in_reply_to) or row.in_reply_to
    row.references = list(summary.references or []) or (row.references or [])
    row.subject = (summary.subject or row.subject or "")[:500]
    row.from_name = (summary.from_name or "")[:200]
    row.from_address = (summary.from_address or "")[:320]
    if summary.to:
        row.to_list = _address_dicts(summary.to)
    if summary.cc:
        row.cc_list = _address_dicts(summary.cc)
    row.received_at = received_at
    if row.sent_at is None and role == MAIL_FOLDER_SENT:
        row.sent_at = received_at
    row.size_bytes = int(summary.size or 0)
    # 正文已解析过的消息，附件标记以解析结果为准；头解析启发式只用于尚未解析
    # 正文的新消息，避免下一次增量同步把解析出的 False 又 OR 回 True。
    if not (row.body_text or row.body_html):
        row.has_attachment = bool(summary.has_attachment) or bool(row.has_attachment)
    row.is_read = MAIL_FLAG_SEEN in flags
    row.is_starred = MAIL_FLAG_FLAGGED in flags
    row.is_draft = role == MAIL_FOLDER_DRAFTS or MAIL_FLAG_DRAFT in flags
    row.is_sent = role == MAIL_FOLDER_SENT or bool(row.is_sent)
    if row.origin == MAIL_ORIGIN_LOCAL:
        # 保留本地副本语义；服务器标志只更新星标/已读，不把 origin 改成 remote。
        row.is_sent = True
        row.is_read = row.is_read or True
    row.last_seen_run_id = run.id
    if summary.snippet:
        row.snippet = summary.snippet[:200]
    db.flush()
    if row.thread_id is None:
        thread_merge.assign_thread(db, row)
    return row, created


def store_parsed_body(db: Session, message: MailMessage, parsed: ParsedMessage) -> None:
    """把解析后的正文/附件元数据写进已有消息行（不 commit）。"""
    message.body_text = parsed.body_text
    message.body_html = parsed.body_html
    message.body_render_version = MAIL_BODY_RENDER_VERSION
    if parsed.snippet:
        message.snippet = parsed.snippet[:200]
    message.has_attachment = parsed.has_attachment
    message.size_bytes = message.size_bytes or parsed.raw_size
    if parsed.message_id and not message.message_id:
        message.message_id = parsed.message_id
    if parsed.in_reply_to and not message.in_reply_to:
        message.in_reply_to = parsed.in_reply_to
    if parsed.references and not message.references:
        message.references = list(parsed.references)
    if parsed.reply_to:
        message.reply_to_list = _address_dicts(parsed.reply_to)
    if not message.from_address and parsed.from_address:
        message.from_address = parsed.from_address[:320]
        message.from_name = parsed.from_name[:200]
    if parsed.sent_at is not None and message.sent_at is None:
        message.sent_at = parsed.sent_at
    _replace_remote_attachments(db, message, parsed)
    db.flush()
    if message.thread_id is None:
        thread_merge.assign_thread(db, message)
    else:
        thread = db.get(MailThread, message.thread_id)
        if thread is not None:
            thread_merge.refresh_thread(db, thread)


def _replace_remote_attachments(db: Session, message: MailMessage, parsed: ParsedMessage) -> None:
    existing = (
        db.query(MailAttachment)
        .filter(
            MailAttachment.message_id == message.id,
            MailAttachment.source == "remote",
        )
        .all()
    )
    existing_by_key = {(item.content_id or "", item.filename or ""): item for item in existing}
    seen_keys: set[tuple[str, str]] = set()
    for item in parsed.attachments:
        key = (item.content_id or "", item.filename or "")
        if key in seen_keys:
            continue
        seen_keys.add(key)
        row = existing_by_key.get(key)
        if row is None:
            row = MailAttachment(
                dataset_key=dataset_key(),
                message_id=message.id,
                source="remote",
            )
            db.add(row)
        row.filename = (item.filename or "")[:255]
        row.content_type = (item.content_type or "application/octet-stream")[:128]
        row.size_bytes = int(item.size_bytes or 0)
        row.content_id = (item.content_id or "")[:255]
        row.is_inline = bool(item.is_inline)
    for key, row in existing_by_key.items():
        if key not in seen_keys:
            db.delete(row)
    db.flush()


def finish_folder(
    db: Session,
    *,
    folder: MailFolder,
    outcome: FolderOutcome,
    run: MailSyncRun,
) -> None:
    """写文件夹游标；只有"完整 + 整夹快照"才做删除对账。"""
    folder.uidvalidity = int(outcome.uidvalidity or folder.uidvalidity or 0)
    folder.uidnext = int(folder.uidnext or 0)
    folder.last_uid = max(int(folder.last_uid or 0), int(outcome.last_uid or 0))
    folder.last_sync_at = utcnow()
    folder.last_error = outcome.error[:500]
    if not outcome.complete or not outcome.effective_full:
        db.flush()
        return
    folder.last_complete_uid = max(int(folder.last_complete_uid or 0), int(outcome.last_uid or 0))
    seen = {int(uid) for uid in outcome.seen_uids}
    local_rows = (
        db.query(MailMessage)
        .filter(
            MailMessage.folder_id == folder.id,
            MailMessage.origin == MAIL_ORIGIN_REMOTE,
            MailMessage.remote_uid.isnot(None),
        )
        .all()
    )
    deleted = 0
    for row in local_rows:
        if int(row.remote_uid or 0) in seen or row.remote_uidvalidity != folder.uidvalidity:
            continue
        if row.remote_deleted_at is None:
            row.remote_deleted_at = utcnow()
            row.last_seen_run_id = run.id
            deleted += 1
    orphans = (
        db.query(MailMessage)
        .filter(
            MailMessage.folder_id == folder.id,
            MailMessage.origin == MAIL_ORIGIN_REMOTE,
            MailMessage.remote_uid.is_(None),
        )
        .all()
    )
    for row in orphans:
        if row.remote_deleted_at is None:
            row.remote_deleted_at = utcnow()
            row.last_seen_run_id = run.id
            deleted += 1
    for row in local_rows:
        if row.remote_deleted_at is not None and int(row.remote_uid or 0) in seen:
            # 恢复出现：完整可信快照里重新看到它，清墓碑。
            row.remote_deleted_at = None
            row.last_seen_run_id = run.id
    outcome.deleted = deleted
    db.flush()


def pending_body_messages(
    db: Session, *, account_id: int, folder_ids: list[int], limit: int
) -> list[MailMessage]:
    """需要补正文的远端邮件（新邮件优先）：正文为空且未墓碑。"""
    if limit <= 0 or not folder_ids:
        return []
    return (
        db.query(MailMessage)
        .filter(
            MailMessage.account_id == account_id,
            MailMessage.folder_id.in_(folder_ids),
            MailMessage.origin == MAIL_ORIGIN_REMOTE,
            MailMessage.remote_uid.isnot(None),
            MailMessage.remote_deleted_at.is_(None),
            MailMessage.body_text == "",
            MailMessage.body_html == "",
        )
        .order_by(MailMessage.received_at.desc(), MailMessage.id.desc())
        .limit(limit)
        .all()
    )


def folder_by_id(db: Session, folder_id: int) -> MailFolder | None:
    return db.get(MailFolder, folder_id)


def utcnow_or_none(value: datetime | None) -> datetime | None:
    return value or utcnow()


__all__ = [
    "FolderOutcome",
    "apply_summary",
    "finish_folder",
    "folder_by_id",
    "pending_body_messages",
    "reset_folder_uid_space",
    "store_parsed_body",
    "upsert_folders",
]
