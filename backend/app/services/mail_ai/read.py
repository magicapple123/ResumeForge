# SPDX-License-Identifier: Apache-2.0
"""投投邮件只读查询：搜索、详情、会话列表。

全部查询都经 :mod:`mail_ai.scope` 收窄，且**只读**：

- 不写 is_read / is_starred / 任何邮件行；用户没点开邮件，助手读完也不能变成已读；
- 不返回附件内容、缓存路径、校验和、凭据；附件只给文件名/类型/大小/来源/状态；
- 正文按 MAX_MESSAGE_BODY_CHARS 截断并如实报"原 N 字"，避免模型以为邮件只有这么点；
- 外部删除的墓碑邮件不出现（与邮件列表视图同一口径）。

汇总类只读查询在 :mod:`mail_ai.summary`。
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import func, or_
from sqlalchemy.orm import Query, Session

from ...models.job import Job
from ...models.mail_content import MailAttachment, MailMessage, MailThread
from ...models.tracker import ApplicationTrack, status_label
from .scope import (
    DISABLED_REASON,
    MailReadDenied,
    get_assistant_scope,
    message_readable,
    readable_message_filter,
    readable_thread_filter,
    scope_label,
)

#: 单封邮件正文回给模型的上限。再长也该让用户自己看，而不是把整封邮件灌进上下文。
MAX_MESSAGE_BODY_CHARS = 4_000
#: 搜索/列表默认与上限。
DEFAULT_LIMIT = 10
MAX_LIMIT = 50

_LIST_NOTE = "只读：读取不会改变邮件的已读/星标状态，也不会建提醒或推进求职进度。"


def _iso(value: datetime | None) -> str:
    return value.isoformat(timespec="seconds") if value is not None else ""


def _clamp_limit(value: object, default: int = DEFAULT_LIMIT) -> int:
    try:
        number = int(value or default)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        number = default
    return max(1, min(number, MAX_LIMIT))


def _require_scope(db: Session) -> dict:
    """范围未开启时抛 MailReadDenied（调用方转成结构化拒绝，不回空结果）。"""
    scope = get_assistant_scope(db)
    if not scope["enabled"]:
        raise MailReadDenied(DISABLED_REASON)
    return scope


def _like(query: Query, column, keyword: str) -> Query:
    if not keyword:
        return query
    return query.filter(column.ilike(f"%{keyword}%"))


def _address_list(raw: object) -> list[str]:
    """把 [{name,address}] / [str] 统一成去重地址串列表（小写）。"""
    addresses: list[str] = []
    if not isinstance(raw, list):
        return addresses
    for item in raw:
        if isinstance(item, dict):
            address = str(item.get("address") or "").strip().lower()
        else:
            address = str(item or "").strip().lower()
        if address and address not in addresses:
            addresses.append(address)
    return addresses


def _message_brief(db: Session, message: MailMessage, thread: MailThread | None = None) -> dict:
    if thread is None and message.thread_id is not None:
        thread = db.get(MailThread, message.thread_id)
    return {
        "id": int(message.id),
        "thread_id": message.thread_id,
        "account_id": int(message.account_id),
        "subject": message.subject,
        "from_name": message.from_name,
        "from_address": message.from_address,
        "received_at": _iso(message.received_at),
        "snippet": message.snippet,
        "is_read": bool(message.is_read),
        "is_sent": bool(message.is_sent),
        "has_attachment": bool(message.has_attachment),
        "job_related": bool(message.job_related),
        "category": (thread.category if thread is not None else "other"),
        "needs_reply": bool(thread.needs_reply) if thread is not None else False,
    }


def _thread_brief(db: Session, thread: MailThread) -> dict:
    return {
        "id": int(thread.id),
        "account_id": int(thread.account_id),
        "subject": thread.subject,
        "message_count": int(thread.message_count or 0),
        "unread_count": int(thread.unread_count or 0),
        "needs_reply": bool(thread.needs_reply),
        "starred": bool(thread.starred),
        "category": thread.category,
        "job_related": bool(thread.job_related),
        "last_message_at": _iso(thread.last_message_at),
        "linked_job_id": thread.linked_job_id,
        "linked_track_id": thread.linked_track_id,
        "participants": [
            str(item.get("address") or item.get("name") or "")
            for item in (thread.participants or [])
            if isinstance(item, dict)
        ][:5],
    }


def _attachment_brief(row: MailAttachment) -> dict:
    """只给元数据：绝不返回 content、cache_rel_path、checksum 或任何凭据形态的字段。"""
    return {
        "filename": row.filename,
        "content_type": row.content_type,
        "size_bytes": int(row.size_bytes or 0),
        "source": row.source,
        "status": row.status,
        "is_inline": bool(row.is_inline),
    }


def _linked_context(db: Session, thread: MailThread | None) -> dict:
    """关联岗位/进度的只读摘要（邮件求职上下文在只读工具里的最小投影）。"""
    if thread is None:
        return {}
    context: dict[str, Any] = {}
    if thread.linked_job_id is not None:
        job = db.get(Job, thread.linked_job_id)
        if job is not None:
            context["job"] = {
                "id": int(job.id),
                "title": job.title,
                "company": job.company,
                "location": job.location,
                "status": job.status,
            }
    if thread.linked_track_id is not None:
        track = db.get(ApplicationTrack, thread.linked_track_id)
        if track is not None and track.deleted_at is None:
            context["track"] = {
                "id": int(track.id),
                "company": track.company,
                "title": track.title,
                "status": track.status,
                "status_label": status_label(track.status),
                "stage_note": track.stage_note,
                "next_action": track.next_action,
                "next_action_date": track.next_action_date,
            }
    return context


def search_messages(
    db: Session,
    *,
    query: str = "",
    limit: object = DEFAULT_LIMIT,
    account_id: int | None = None,
    thread_id: int | None = None,
    unread_only: bool = False,
) -> dict:
    """按关键词搜索授权范围内的邮件（主题/摘要/发件人/正文），按收到时间倒序。"""
    scope = _require_scope(db)
    scoped = readable_message_filter(db, db.query(MailMessage))
    if scoped is None:  # 防御性：_require_scope 已挡过，但不信任调用顺序
        raise MailReadDenied(DISABLED_REASON)
    if query:
        pattern = f"%{query}%"
        scoped = scoped.filter(
            or_(
                MailMessage.subject.ilike(pattern),
                MailMessage.snippet.ilike(pattern),
                MailMessage.from_address.ilike(pattern),
                MailMessage.from_name.ilike(pattern),
                MailMessage.body_text.ilike(pattern),
            )
        )
    if account_id:
        scoped = scoped.filter(MailMessage.account_id == int(account_id))
    if thread_id:
        scoped = scoped.filter(MailMessage.thread_id == int(thread_id))
    if unread_only:
        scoped = scoped.filter(MailMessage.is_read.is_(False))
    total = scoped.with_entities(func.count(MailMessage.id)).scalar() or 0
    rows = scoped.order_by(MailMessage.received_at.desc(), MailMessage.id.desc()).limit(
        _clamp_limit(limit)
    )
    items = [_message_brief(db, row) for row in rows]
    payload: dict[str, Any] = {
        "总数": int(total),
        "返回": len(items),
        "范围": scope_label(scope),
        "邮件": items,
        "说明": (
            _LIST_NOTE
            if items
            else "授权范围内没有匹配的邮件（不是「没有邮件」，可能是范围收窄了）。"
        ),
    }
    return payload


def get_message(db: Session, message_id: int) -> dict:
    """读一封邮件的正文与元数据（不返回附件内容/凭据；不改变已读状态）。"""
    _require_scope(db)
    message = db.get(MailMessage, int(message_id))
    if message is None or message.dataset_key != _current_dataset_key():
        return {
            "found": False,
            "code": "not_found",
            "message_id": int(message_id),
            "reason": "邮件不存在或已从服务器删除",
        }
    readable, reason = message_readable(db, message)
    if not readable:
        # 越权调用不泄露主题/正文/发件人，只给"不在范围"的结构化原因。
        return {
            "found": False,
            "code": "out_of_scope",
            "message_id": int(message_id),
            "reason": reason,
        }
    thread = db.get(MailThread, message.thread_id) if message.thread_id else None
    payload: dict[str, Any] = {
        "found": True,
        "id": int(message.id),
        "thread_id": message.thread_id,
        "account_id": int(message.account_id),
        "subject": message.subject,
        "from_name": message.from_name,
        "from_address": message.from_address,
        "to": _address_list(message.to_list),
        "cc": _address_list(message.cc_list),
        "received_at": _iso(message.received_at),
        "sent_at": _iso(message.sent_at),
        "is_read": bool(message.is_read),
        "is_sent": bool(message.is_sent),
        "is_draft": bool(message.is_draft),
        "has_attachment": bool(message.has_attachment),
        "job_related": bool(message.job_related),
        "snippet": message.snippet,
    }
    raw_body = message.body_text or ""
    payload["body_text"] = raw_body[:MAX_MESSAGE_BODY_CHARS]
    payload["body_chars"] = len(raw_body)
    payload["body_truncated"] = len(raw_body) > MAX_MESSAGE_BODY_CHARS
    if payload["body_truncated"]:
        payload["说明"] = (
            f"正文共 {len(raw_body)} 字，这里给出前 {MAX_MESSAGE_BODY_CHARS} 字；"
            "不要据此认为邮件只有这么多内容。"
        )
    if thread is not None:
        payload["thread"] = _thread_brief(db, thread)
        payload["category"] = thread.category
        payload["needs_reply"] = bool(thread.needs_reply)
    attachments = (
        db.query(MailAttachment)
        .filter(MailAttachment.message_id == message.id)
        .order_by(MailAttachment.id.asc())
        .all()
    )
    payload["attachments"] = [_attachment_brief(row) for row in attachments]
    # 附件内容一律不返回；这句话让模型知道"有附件但没看内容"，不臆测文件里写了什么。
    if attachments:
        payload["attachments_note"] = "附件内容未读取；只有文件名/大小/类型等元数据。"
    context = _linked_context(db, thread)
    if context:
        payload["求职上下文"] = context
    return payload


def list_threads(
    db: Session,
    *,
    query: str = "",
    limit: object = DEFAULT_LIMIT,
    needs_reply_only: bool = False,
) -> dict:
    """列出授权范围内的邮件会话（按最近一封时间倒序），可按主题关键词过滤。"""
    scope = _require_scope(db)
    scoped = readable_thread_filter(db, db.query(MailThread))
    if scoped is None:
        raise MailReadDenied(DISABLED_REASON)
    if query:
        scoped = _like(scoped, MailThread.subject, query)
    if needs_reply_only:
        scoped = scoped.filter(MailThread.needs_reply.is_(True))
    total = scoped.with_entities(func.count(MailThread.id)).scalar() or 0
    rows = scoped.order_by(MailThread.last_message_at.desc(), MailThread.id.desc()).limit(
        _clamp_limit(limit)
    )
    items = [_thread_brief(db, row) for row in rows]
    payload: dict[str, Any] = {
        "总数": int(total),
        "返回": len(items),
        "范围": scope_label(scope),
        "会话": items,
        "说明": _LIST_NOTE if items else "授权范围内没有匹配的会话。",
    }
    return payload


def _current_dataset_key() -> str:
    from ...runtime import dataset_scope  # 函数级导入：与其它邮件服务同口径

    return dataset_scope.current_dataset_id()


__all__ = [
    "DEFAULT_LIMIT",
    "MAX_LIMIT",
    "MAX_MESSAGE_BODY_CHARS",
    "get_message",
    "list_threads",
    "search_messages",
]
