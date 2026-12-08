# SPDX-License-Identifier: Apache-2.0
"""会话归并：把一封邮件放进正确的 `mail_thread`，并重算会话聚合字段。

优先关系（契约第 3 节）：

1. `In-Reply-To` / `References` 指向本账户已存在的邮件 → 直接并入它的会话；
2. 无关系时用 `subject_key` + **参与人重叠**兜底（只去 Re/Fwd 前缀不够：
   同一句"面试邀请"可能来自不同公司，参与人重叠是必要的第二道闸）；
3. 都没有 → 新建会话。

聚合字段（最近方向、最后收发时间、待回复、未读数、星标）都由这里的
:func:`refresh_thread` 统一从消息重算——同步、发送、标志回写三条路径共用，
避免各写一份导致"已回复但 needs_reply 还是 true"。
"""

from __future__ import annotations

from collections.abc import Iterable

from sqlalchemy import func
from sqlalchemy.orm import Session

from ...models.mail_content import (
    MAIL_DIRECTION_INBOUND,
    MAIL_DIRECTION_OUTBOUND,
    MailMessage,
    MailThread,
)
from .common import dataset_key, subject_key


def address_of(item) -> str:
    """接受 RemoteAddress / ParsedAddress / dict，返回小写地址。"""
    if isinstance(item, dict):
        return str(item.get("address") or "").strip().casefold()
    return str(getattr(item, "address", "") or "").strip().casefold()


def _address_rows(message: MailMessage) -> list[dict]:
    """一封邮件的参与人行：[{name, address}]（地址小写去重，保持出现顺序）。"""
    rows: list[dict] = []
    seen: set[str] = set()
    candidates = [
        {"name": message.from_name or "", "address": message.from_address or ""},
        *(message.to_list or []),
        *(message.cc_list or []),
    ]
    for item in candidates:
        if isinstance(item, dict):
            name = str(item.get("name") or "").strip()
            address = str(item.get("address") or "").strip().casefold()
        else:
            name = ""
            address = str(item or "").strip().casefold()
        if not address or "@" not in address or address in seen:
            continue
        seen.add(address)
        rows.append({"name": name[:200], "address": address})
    return rows


def message_participants(message: MailMessage) -> list[str]:
    """一封邮件的参与人地址（小写）。会话匹配与转发表单都用它。"""
    return [row["address"] for row in _address_rows(message)]


def _stored_addresses(stored: list | None) -> set[str]:
    """兼容两种历史形态：地址字符串列表 / {name,address} 字典列表。"""
    values: set[str] = set()
    for item in stored or []:
        if isinstance(item, dict):
            text = str(item.get("address") or "").strip().casefold()
        else:
            text = str(item or "").strip().casefold()
        if text:
            values.add(text)
    return values


def assign_thread(db: Session, message: MailMessage) -> MailThread:
    """给一封（已落库的）邮件找/建会话并写回 thread_id；随后刷新聚合。"""
    thread = _find_related_thread(db, message)
    if thread is None:
        thread = _find_subject_thread(db, message)
    if thread is None:
        thread = MailThread(
            dataset_key=message.dataset_key or dataset_key(),
            account_id=message.account_id,
            subject_key=subject_key(message.subject),
            subject=(message.subject or "")[:500],
            participants=_address_rows(message),
        )
        db.add(thread)
        db.flush()
    message.thread_id = thread.id
    db.flush()
    refresh_thread(db, thread)
    return thread


def _find_related_thread(db: Session, message: MailMessage) -> MailThread | None:
    keys = [message.in_reply_to, *(message.references or [])]
    keys = [str(key or "").strip().casefold() for key in keys if str(key or "").strip()]
    if not keys:
        return None
    lowered = func.lower(MailMessage.message_id)
    related = (
        db.query(MailMessage.thread_id)
        .filter(
            MailMessage.account_id == message.account_id,
            MailMessage.thread_id.isnot(None),
            lowered.in_(keys),
        )
        .order_by(MailMessage.id.asc())
        .all()
    )
    # 只查了 thread_id 一列，row[0] 的类型是 int | None；用 isinstance 收窄，
    # 让"跳过没有会话的行"这件事在类型层面也说清楚（显式循环而不是推导式：
    # pyright 不会把推导式过滤条件里的收窄带到元素表达式上）。
    thread_ids: list[int] = []
    for row in related:
        thread_id = row[0]
        if isinstance(thread_id, int):
            thread_ids.append(thread_id)
    if not thread_ids:
        return None
    return db.get(MailThread, thread_ids[0])


def _find_subject_thread(db: Session, message: MailMessage) -> MailThread | None:
    key = subject_key(message.subject)
    if not key:
        return None
    candidates = (
        db.query(MailThread)
        .filter(
            MailThread.account_id == message.account_id,
            MailThread.subject_key == key,
        )
        .order_by(MailThread.last_message_at.desc().nullslast(), MailThread.id.desc())
        .limit(20)
        .all()
    )
    if not candidates:
        return None
    participants = set(message_participants(message))
    for candidate in candidates:
        stored = _stored_addresses(candidate.participants)
        if participants & stored:
            return candidate
    # 参与人都为空（老数据/本地草稿）时才接受"同主题唯一候选"，有参与人就必须重叠。
    if len(candidates) == 1 and not participants:
        return candidates[0]
    return None


def refresh_thread(db: Session, thread: MailThread) -> None:
    """按线程内全部消息重算聚合字段（墓碑不参与计数，但仍占对话历史）。"""
    messages = (
        db.query(MailMessage)
        .filter(MailMessage.thread_id == thread.id)
        .order_by(MailMessage.received_at.asc(), MailMessage.id.asc())
        .all()
    )
    visible = [item for item in messages if item.remote_deleted_at is None]
    thread.message_count = len(visible)
    thread.unread_count = sum(1 for item in visible if not item.is_read and not item.is_draft)
    thread.has_attachment = any(item.has_attachment for item in visible)
    outbound = [item for item in messages if item.is_sent or item.origin == "local"]
    inbound = [item for item in messages if not (item.is_sent or item.origin == "local")]
    thread.has_outbound = bool(outbound)
    thread.last_inbound_at = max((item.received_at for item in inbound), default=None)
    thread.last_outbound_at = max((item.received_at for item in outbound), default=None)
    timestamps = [item.received_at for item in messages if item.received_at is not None]
    thread.first_message_at = min(timestamps) if timestamps else None
    thread.last_message_at = max(timestamps) if timestamps else None
    last = visible[-1] if visible else (messages[-1] if messages else None)
    if last is not None:
        thread.last_direction = (
            MAIL_DIRECTION_OUTBOUND
            if (last.is_sent or last.origin == "local")
            else MAIL_DIRECTION_INBOUND
        )
        if last.subject:
            thread.subject = last.subject[:500]
        thread.subject_key = subject_key(thread.subject)
    thread.needs_reply = _needs_reply(thread)
    thread.starred = any(item.is_starred for item in visible)
    participants: list[dict] = []
    seen_addresses: set[str] = set()
    for item in messages:
        for row in _address_rows(item):
            if row["address"] in seen_addresses:
                continue
            seen_addresses.add(row["address"])
            participants.append(row)
    thread.participants = participants[:100]
    db.flush()


def _needs_reply(thread: MailThread) -> bool:
    if thread.last_inbound_at is None:
        return False
    if thread.last_outbound_at is None:
        return True
    return thread.last_inbound_at > thread.last_outbound_at


def refresh_threads(db: Session, thread_ids: Iterable[int]) -> None:
    """批量重算（去重；同步一批邮件处理完后统一调用）。"""
    for thread_id in dict.fromkeys(int(item) for item in thread_ids if item):
        thread = db.get(MailThread, thread_id)
        if thread is not None:
            refresh_thread(db, thread)


__all__ = [
    "address_of",
    "assign_thread",
    "message_participants",
    "refresh_thread",
    "refresh_threads",
]
