# SPDX-License-Identifier: Apache-2.0
"""投投邮件汇总（只读）：待回复、面试/测评时间节点、岗位联动建议。

三条硬边界（任务书 2.8）：

1. **只读**：不写 tracker、不建提醒、不改邮件已读/星标；需要写入时由用户在界面上
   确认（进度与提醒仍走现有的「预览 → 勾选 → 确认写入」）。
2. **只建议**：岗位联动建议只说"哪个会话可能对应哪个进度/岗位"，不自动关联；
   时间节点只说"这封邮件里提到了什么时候"，不直接变成日历。
3. **只看授权范围**：与搜索/详情共用 :mod:`mail_ai.scope` 的范围收窄；范围关闭时
   抛 :class:`MailReadDenied`，不回空结果（"没有待回复"与"没授权"不能混为一谈）。
"""

from __future__ import annotations

import re
from typing import Any

from sqlalchemy.orm import Session

from ...models.mail_content import MailMessage, MailThread
from ...models.tracker import ApplicationTrack, status_label
from .read import _clamp_limit, _iso, _require_scope
from .scope import (
    readable_message_filter,
    readable_thread_filter,
    scope_label,
)

#: 汇总类最多列几条（与默认参数一致）。
MAX_SUMMARY_ITEMS = 10

_TIME_RE = re.compile(
    r"(?P<date>\d{4}\s*[-/年]\s*\d{1,2}\s*[-/月]\s*\d{1,2}\s*日?)"
    r"(?:\s*(?P<time>\d{1,2}\s*[:：]\s*\d{2}))?"
)
_MONTH_DAY_RE = re.compile(
    r"(?P<date>\d{1,2}\s*月\s*\d{1,2}\s*日)"
    r"(?:\s*(?P<time>\d{1,2}\s*[:：]\s*\d{2}))?"
)
#: 关键词 -> 时间节点类型（判定顺序即优先级）。
_ACTION_KINDS: tuple[tuple[str, str], ...] = (
    ("面试", "interview"),
    ("测评", "assessment"),
    ("笔试", "assessment"),
    ("体检", "health_check"),
    ("签约", "offer"),
)

_READ_ONLY_NOTE = (
    "只读汇总：读取不会改变已读状态；助手不会自动发信、改进度或创建提醒，"
    "需要写操作时请在界面上确认。"
)


def _extract_time_node(text: str) -> tuple[str, str] | None:
    """从一段文字里找"某个动作 + 最近的一个日期/时间"；找不到返回 None。"""
    if not text:
        return None
    for keyword, kind in _ACTION_KINDS:
        if keyword not in text:
            continue
        match = _TIME_RE.search(text) or _MONTH_DAY_RE.search(text)
        if match is None:
            continue
        date_text = re.sub(r"\s+", "", match.group("date"))
        raw_time = match.group("time")
        time_text = re.sub(r"\s+", "", raw_time) if raw_time else ""
        combined = f"{date_text} {time_text}".strip() if time_text else date_text
        return kind, combined
    return None


def _pending_replies(db: Session, limit: int) -> list[dict]:
    scoped = readable_thread_filter(
        db, db.query(MailThread).filter(MailThread.needs_reply.is_(True))
    )
    if scoped is None:
        return []
    rows = scoped.order_by(MailThread.last_inbound_at.desc(), MailThread.id.desc()).limit(limit)
    pending: list[dict] = []
    for thread in rows:
        latest = (
            db.query(MailMessage)
            .filter(
                MailMessage.thread_id == thread.id,
                MailMessage.is_sent.is_(False),
                MailMessage.remote_deleted_at.is_(None),
            )
            .order_by(MailMessage.received_at.desc(), MailMessage.id.desc())
            .first()
        )
        item: dict[str, Any] = {
            "thread_id": int(thread.id),
            "subject": thread.subject,
            "category": thread.category,
            "last_inbound_at": _iso(thread.last_inbound_at),
            "建议": "可以回复这封邮件；先让用户确认是否需要处理。",
        }
        if latest is not None:
            item["latest_message_id"] = int(latest.id)
            item["from_address"] = latest.from_address
            item["snippet"] = latest.snippet
        pending.append(item)
    return pending


def _time_nodes(db: Session, limit: int) -> list[dict]:
    scoped = readable_message_filter(
        db,
        db.query(MailMessage).filter(
            MailMessage.is_sent.is_(False),
            MailMessage.remote_deleted_at.is_(None),
        ),
    )
    if scoped is None:
        return []
    rows = scoped.order_by(MailMessage.received_at.desc(), MailMessage.id.desc()).limit(200)
    nodes: list[dict] = []
    seen_threads: set[int] = set()
    for message in rows:
        text = " ".join(
            part for part in (message.subject, message.snippet, message.body_text) if part
        )
        found = _extract_time_node(text)
        if found is None:
            continue
        kind, at_text = found
        key = int(message.thread_id or message.id)
        if key in seen_threads:
            continue
        seen_threads.add(key)
        nodes.append(
            {
                "kind": kind,
                "at_text": at_text,
                "thread_id": message.thread_id,
                "message_id": int(message.id),
                "subject": message.subject,
                "evidence": text[:160],
                "建议": "如需提醒，请在邮件详情里确认后创建（助手不自动建提醒）。",
            }
        )
        if len(nodes) >= limit:
            break
    return nodes


def _job_suggestions(db: Session, limit: int) -> list[dict]:
    """会话主题/参与人里出现用户已登记公司名 → 建议关联该岗位/进度（只读建议）。"""
    scoped = readable_thread_filter(
        db,
        db.query(MailThread).filter(
            MailThread.linked_job_id.is_(None),
            MailThread.linked_track_id.is_(None),
        ),
    )
    if scoped is None:
        return []
    threads = scoped.order_by(MailThread.last_message_at.desc()).limit(100).all()
    if not threads:
        return []
    tracks = (
        db.query(ApplicationTrack)
        .filter(ApplicationTrack.deleted_at.is_(None))
        .order_by(ApplicationTrack.updated_at.desc())
        .limit(200)
        .all()
    )
    if not tracks:
        return []
    suggestions: list[dict] = []
    for thread in threads:
        haystack = " ".join(
            [thread.subject or "", " ".join(str(item) for item in (thread.participants or []))]
        ).casefold()
        for track in tracks:
            company = (track.company or "").strip()
            if not company or company.casefold() not in haystack:
                continue
            suggestions.append(
                {
                    "thread_id": int(thread.id),
                    "subject": thread.subject,
                    "suggested_track_id": int(track.id),
                    "suggested_job_id": track.job_id,
                    "company": company,
                    "title": track.title,
                    "status": track.status,
                    "status_label": status_label(track.status),
                    "reason": "会话主题或参与人里出现了该公司的名称",
                    "建议": "请用户在邮件详情里手动关联岗位/进度（助手仅建议，不自动写入）。",
                }
            )
            break
        if len(suggestions) >= limit:
            break
    return suggestions


def summarize_actions(db: Session, *, limit: object = MAX_SUMMARY_ITEMS) -> dict:
    """汇总待回复、面试/测评时间节点、岗位联动建议（全部只读，不写业务数据）。"""
    scope = _require_scope(db)
    cap = _clamp_limit(limit, default=MAX_SUMMARY_ITEMS)
    pending = _pending_replies(db, cap)
    nodes = _time_nodes(db, cap)
    suggestions = _job_suggestions(db, cap)
    return {
        "范围": scope_label(scope),
        "待回复": pending,
        "时间节点": nodes,
        "岗位联动建议": suggestions,
        "统计": {
            "待回复": len(pending),
            "时间节点": len(nodes),
            "岗位联动建议": len(suggestions),
        },
        "说明": _READ_ONLY_NOTE,
    }


__all__ = [
    "MAX_SUMMARY_ITEMS",
    "summarize_actions",
]
