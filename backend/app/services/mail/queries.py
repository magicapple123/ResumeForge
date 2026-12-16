# SPDX-License-Identifier: Apache-2.0
"""求职邮件中心的读侧查询（api 层不得构造查询，统一收在这里）。

路由层只做参数校验、调用本模块、把结果组装成响应模型与事务收尾；本模块只读不写，
返回 ORM 行或轻量聚合，不做序列化（响应形状归 api/mail_common.py / mail_context.py）。

为什么单独成文件而不是塞进 sync/send：那些模块是同步与发送的工作单元，读侧列表/详情
不走它们；混在一起会让一次列表查询被迫 import 整个同步栈。
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import Session, aliased

from ...models.external_resume import ExternalResume
from ...models.mail_account import (
    MAIL_FOLDER_SENT,
    MAIL_FOLDER_SPAM,
    MailAccount,
    MailCredential,
    MailFolder,
)
from ...models.mail_content import MailAttachment, MailMessage, MailThread
from ...models.mail_sync import MailDraft, MailSyncRun
from ...models.reminder import Reminder
from ...models.resume import ResumeRecord
from ...models.resume_delivery import ResumeDeliveryRecord
from ...models.tracker import ApplicationTrackEvent
from ...models.user_file import UserFile

_VIEWS = {"all", "job", "starred", "unread", "sent", "drafts", "spam"}
#: 列表排序（无效值回退 newest；非 newest 时忽略游标、next_cursor 为空）。
MESSAGE_SORTS: tuple[str, ...] = (
    "newest",
    "oldest",
    "unread",
    "sender",
    "category_priority",
)
#: 公共视图范围：收件箱 + 归档 + 已发送；垃圾邮件夹里被识别为求职相关的邮件
#: 也算进公共范围（招聘/面试邮件被误判进垃圾邮件时不能漏看），其余广告类只在
#: 「垃圾邮件」页签出现。job/unread/starred/sent 必须落在同一范围内，任何视图
#: total 不得超过 all。
_ALL_SCOPE_ROLES: tuple[str, ...] = ("inbox", "archive", "sent")


def normalize_sort(sort: str | None) -> str:
    """排序值归一：未知值回退 newest（不报错，兼容旧前端/手输参数）。"""
    value = (sort or "").strip().lower()
    return value if value in MESSAGE_SORTS else "newest"


def accounts_for_dataset(db: Session, dataset_key: str) -> list[MailAccount]:
    return list(
        db.scalars(
            select(MailAccount)
            .where(MailAccount.dataset_key == dataset_key)
            .order_by(MailAccount.id.asc())
        )
    )


def accounts_by_ids(db: Session, dataset_key: str, ids: list[int]) -> set[int]:
    if not ids:
        return set()
    return set(
        db.scalars(
            select(MailAccount.id).where(
                MailAccount.dataset_key == dataset_key, MailAccount.id.in_(ids)
            )
        )
    )


def credential_for(db: Session, account_id: int) -> MailCredential | None:
    return db.scalar(select(MailCredential).where(MailCredential.account_id == account_id))


def folders_for_account(db: Session, account_id: int) -> list[MailFolder]:
    return list(
        db.scalars(
            select(MailFolder)
            .where(MailFolder.account_id == account_id)
            .order_by(MailFolder.id.asc())
        )
    )


def folders(db: Session, dataset_key: str, *, account_id: int | None = None) -> list[MailFolder]:
    stmt = select(MailFolder).where(MailFolder.dataset_key == dataset_key)
    if account_id is not None:
        stmt = stmt.where(MailFolder.account_id == account_id)
    return list(db.scalars(stmt.order_by(MailFolder.account_id.asc(), MailFolder.id.asc())))


def attachment_sources(
    db: Session, *, limit: int = 100
) -> tuple[list[ResumeRecord], list[ExternalResume], list[UserFile]]:
    resumes = list(
        db.scalars(
            select(ResumeRecord)
            .where(ResumeRecord.draft.is_(False), ResumeRecord.deleted_at.is_(None))
            .order_by(ResumeRecord.updated_at.desc())
            .limit(limit)
        )
    )
    external = list(
        db.scalars(
            select(ExternalResume)
            .where(ExternalResume.deleted_at.is_(None))
            .order_by(ExternalResume.updated_at.desc())
            .limit(limit)
        )
    )
    device = list(
        db.scalars(
            select(UserFile)
            .where(UserFile.source_type == "mail_attachment")
            .order_by(UserFile.id.desc())
            .limit(20)
        )
    )
    return resumes, external, device


def drafts(db: Session, dataset_key: str, *, account_id: int | None = None) -> list[MailDraft]:
    stmt = select(MailDraft).where(MailDraft.dataset_key == dataset_key)
    if account_id is not None:
        stmt = stmt.where(MailDraft.account_id == account_id)
    return list(db.scalars(stmt.order_by(MailDraft.updated_at.desc()).limit(50)))


def latest_delivery(
    db: Session,
    *,
    message_id: int,
    resume_id: int | None,
    track_id: int | None,
) -> ResumeDeliveryRecord | None:
    conditions = [ResumeDeliveryRecord.source_mail_message_id == message_id]
    if resume_id is not None:
        conditions.append(ResumeDeliveryRecord.resume_id == resume_id)
    if track_id is not None:
        conditions.append(ResumeDeliveryRecord.track_id == track_id)
    stmt = select(ResumeDeliveryRecord).where(or_(*conditions))
    return db.scalar(stmt.order_by(ResumeDeliveryRecord.created_at.desc()).limit(1))


def reminders(db: Session, *, message_id: int, track_id: int | None) -> list[Reminder]:
    conditions = [Reminder.source_mail_message_id == message_id]
    if track_id is not None:
        conditions.append(Reminder.track_id == track_id)
    stmt = select(Reminder).where(Reminder.deleted_at.is_(None), or_(*conditions))
    return list(db.scalars(stmt.order_by(Reminder.remind_at.asc()).limit(10)))


def thread_messages(db: Session, thread_id: int) -> list[MailMessage]:
    return list(
        db.scalars(
            select(MailMessage)
            .where(MailMessage.thread_id == thread_id)
            .order_by(MailMessage.received_at.asc())
            .limit(12)
        )
    )


def track_events(db: Session, track_id: int) -> list[ApplicationTrackEvent]:
    return list(
        db.scalars(
            select(ApplicationTrackEvent)
            .where(ApplicationTrackEvent.track_id == track_id)
            .order_by(ApplicationTrackEvent.event_at.asc())
            .limit(12)
        )
    )


def attachments_for_message(db: Session, message_id: int) -> list[MailAttachment]:
    return list(
        db.scalars(
            select(MailAttachment)
            .where(MailAttachment.message_id == message_id)
            .order_by(MailAttachment.id.asc())
        )
    )


def _apply_view(stmt, view: str):
    """视图过滤。

    口径统一：all = 非草稿的公共范围（收件箱+归档+已发送，外加 spam 且 job_related
    的误判求职邮件）；job/unread/starred 必须落在同一范围内（否则 job total 可能
    大于 all）；sent 也限定在该范围内（is_sent 标记 + 已发送文件夹），保证任何视图
    total ≤ all total。spam 视图单列垃圾邮件夹全部邮件（不限 job_related）；草稿由
    drafts 视图单列；自定义文件夹不进入任何列表视图。
    """
    not_draft = MailMessage.is_draft.is_(False)
    in_scope = MailFolder.role.in_(_ALL_SCOPE_ROLES) | (
        (MailFolder.role == MAIL_FOLDER_SPAM) & MailMessage.job_related.is_(True)
    )
    if view == "job":
        stmt = stmt.where(MailMessage.job_related.is_(True), not_draft, in_scope)
    elif view == "starred":
        stmt = stmt.where(MailMessage.is_starred.is_(True), not_draft, in_scope)
    elif view == "unread":
        stmt = stmt.where(MailMessage.is_read.is_(False), not_draft, in_scope)
    elif view == "sent":
        stmt = stmt.where(
            not_draft,
            in_scope,
            or_(MailMessage.is_sent.is_(True), MailFolder.role == "sent"),
        )
    elif view == "drafts":
        stmt = stmt.where(MailMessage.is_draft.is_(True))
    elif view == "spam":
        stmt = stmt.where(not_draft, MailFolder.role == MAIL_FOLDER_SPAM)
    else:  # all：公共范围（不含草稿）
        stmt = stmt.where(not_draft, in_scope)
    return stmt


def query_messages(
    db: Session,
    dataset_key: str,
    *,
    view: str,
    account_id: int | None,
    keyword: str,
    has_attachment: bool | None,
    cursor: tuple[datetime, int] | None,
    limit: int,
    sort: str = "newest",
    exclude_sent: bool = False,
    needs_reply_only: bool = False,
) -> tuple[list[tuple[MailMessage, MailFolder, MailAccount]], int]:
    """列表查询：返回本页行与过滤后的总数。

    sort=newest 时走游标分页（received_at + id 倒序，与旧行为逐字节一致）；
    其余排序不做游标分页（列表 UI 无"加载更多"），调用方应把 cursor 传 None。

    exclude_sent：只保留对方来信（"不显示已发送"开关）。判定取 sent 视图的严格取反，
    因此在 `_apply_view` **之后**追加，保证与 sent 视图互补（all + exclude_sent 的 total
    = all total − sent total）。view=sent 时忽略该参数——那会把该视图清空，属防御而非分支。
    """
    if view not in _VIEWS:
        raise ValueError(f"未知的邮件视图：{view}")
    effective_sort = normalize_sort(sort)
    base = (
        select(MailMessage, MailFolder, MailAccount)
        .join(MailFolder, MailFolder.id == MailMessage.folder_id)
        .join(MailAccount, MailAccount.id == MailMessage.account_id)
        .where(
            MailMessage.dataset_key == dataset_key,
            MailMessage.remote_deleted_at.is_(None),
        )
    )
    if account_id is not None:
        base = base.where(MailMessage.account_id == account_id)
    base = _apply_view(base, view)
    if needs_reply_only:
        inbound_message = aliased(MailMessage)
        latest_inbound_id = (
            select(inbound_message.id)
            .where(
                inbound_message.thread_id == MailThread.id,
                inbound_message.dataset_key == dataset_key,
                inbound_message.is_sent.is_(False),
                inbound_message.is_draft.is_(False),
                inbound_message.remote_deleted_at.is_(None),
            )
            .order_by(inbound_message.received_at.desc(), inbound_message.id.desc())
            .limit(1)
            .correlate(MailThread)
            .scalar_subquery()
        )
        base = base.join(MailThread, MailThread.id == MailMessage.thread_id).where(
            MailThread.needs_reply.is_(True),
            MailMessage.id == latest_inbound_id,
        )
    if exclude_sent and view != "sent":
        # sent 视图本身只含已发送，再排除即为空集；这里显式跳过而不是断言，
        # 因为前端切视图时可能沿用旧的开关状态（不持久化，但请求有先后）。
        base = base.where(MailMessage.is_sent.is_(False), MailFolder.role != MAIL_FOLDER_SENT)
    if has_attachment is not None:
        base = base.where(MailMessage.has_attachment.is_(has_attachment))
    cleaned = keyword.strip()
    if cleaned:
        pattern = f"%{cleaned}%"
        base = base.where(
            or_(
                MailMessage.subject.ilike(pattern),
                MailMessage.from_name.ilike(pattern),
                MailMessage.from_address.ilike(pattern),
                MailMessage.snippet.ilike(pattern),
                MailMessage.body_text.ilike(pattern),
            )
        )
    total = db.scalar(select(func.count()).select_from(base.subquery())) or 0
    if cursor is not None and effective_sort == "newest":
        at, last_id = cursor
        base = base.where(
            or_(
                MailMessage.received_at < at,
                (MailMessage.received_at == at) & (MailMessage.id < last_id),
            )
        )
    if effective_sort == "oldest":
        base = base.order_by(MailMessage.received_at.asc(), MailMessage.id.asc())
    elif effective_sort == "unread":
        base = base.order_by(
            MailMessage.is_read.asc(), MailMessage.received_at.desc(), MailMessage.id.desc()
        )
    elif effective_sort == "sender":
        base = base.order_by(
            func.lower(MailMessage.from_address).asc(),
            MailMessage.received_at.desc(),
            MailMessage.id.desc(),
        )
    elif effective_sort == "category_priority":
        # 求职相关优先：会话分类非 other 或消息本身 job_related；再按时间倒序。
        if not needs_reply_only:
            base = base.outerjoin(MailThread, MailThread.id == MailMessage.thread_id)
        priority = case(
            (or_(MailThread.category != "other", MailMessage.job_related.is_(True)), 1),
            else_=0,
        )
        base = base.order_by(priority.desc(), MailMessage.received_at.desc(), MailMessage.id.desc())
    else:
        base = base.order_by(MailMessage.received_at.desc(), MailMessage.id.desc())
    rows = list(db.execute(base.limit(limit)).all())
    return [(message, folder, account) for message, folder, account in rows], int(total)


def threads_by_ids(db: Session, ids: set[int]) -> dict[int, MailThread]:
    if not ids:
        return {}
    return {
        thread.id: thread for thread in db.scalars(select(MailThread).where(MailThread.id.in_(ids)))
    }


def thread_messages_with_account(
    db: Session, thread_id: int
) -> list[tuple[Any, MailFolder, MailAccount]]:
    rows = db.execute(
        select(MailMessage, MailFolder, MailAccount)
        .join(MailFolder, MailFolder.id == MailMessage.folder_id)
        .join(MailAccount, MailAccount.id == MailMessage.account_id)
        .where(MailMessage.thread_id == thread_id, MailMessage.remote_deleted_at.is_(None))
        .order_by(MailMessage.received_at.asc(), MailMessage.id.asc())
    ).all()
    return [(message, folder, account) for message, folder, account in rows]


def sync_runs(db: Session, dataset_key: str, *, limit: int = 20) -> list[MailSyncRun]:
    return list(
        db.scalars(
            select(MailSyncRun)
            .where(MailSyncRun.dataset_key == dataset_key)
            .order_by(MailSyncRun.id.desc())
            .limit(limit)
        )
    )
