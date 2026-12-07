# SPDX-License-Identifier: Apache-2.0
"""投投（求职助手）的邮件只读工具 handler：搜索、读单封、列会话、汇总待办。

注册由主 Agent 在 assistant_tools/_registry.py 里追加 ("mail", MAIL_TOOLS)，工具归属
scope 固定为 mail（data_scope.TOOL_SCOPE 由主 Agent 落盘）。本文件的边界：

- 只读：所有 handler 返回 changed=False，不写 is_read/is_starred，不建提醒、不推进度；
- 范围门禁：投投邮件范围未开启时**结构化拒绝**（changed=False + 可读原因），不回空结果；
- 越权不泄露：详情越权只回"不在范围"，不回主题/正文/发件人；
- 不返回附件内容与凭据（由 mail_ai.read 的统一序列化保证）。
"""

from __future__ import annotations

import json

from sqlalchemy.orm import Session

from ..mail_ai.read import get_message, list_threads, search_messages
from ..mail_ai.scope import DISABLED_REASON, MailReadDenied, scope_allows_mail
from ..mail_ai.summary import summarize_actions
from ._shared import int_argument
from ._types import ToolResult

_MAIL_LINK = "/mail"


def _optional_int(arguments: dict, key: str) -> int | None:
    """可选整数参数：模型给错类型就忽略（不是必填项，不该因此整次调用失败）。"""
    value = arguments.get(key)
    if value in (None, ""):
        return None
    try:
        number = int(value)
    except (TypeError, ValueError):
        return None
    return number if number > 0 else None


def _json(payload: dict) -> str:
    return json.dumps(payload, ensure_ascii=False)


def _denied(message: str = DISABLED_REASON) -> ToolResult:
    return ToolResult(
        text=_json({"error": message, "code": "mail_scope_disabled"}),
        summary="邮件读取未授权",
        changed=False,
    )


def _scope_denied(db: Session) -> ToolResult | None:
    if scope_allows_mail(db):
        return None
    return _denied()


def _tool_search_mail(db: Session, arguments: dict) -> ToolResult:
    """在授权范围内搜索本地邮件索引（主题/摘要/发件人/正文）。"""
    denied = _scope_denied(db)
    if denied is not None:
        return denied
    try:
        payload = search_messages(
            db,
            query=str(arguments.get("query") or "").strip(),
            limit=arguments.get("limit"),
            account_id=_optional_int(arguments, "account_id"),
            thread_id=_optional_int(arguments, "thread_id"),
            unread_only=bool(arguments.get("unread_only")),
        )
    except MailReadDenied as exc:
        return _denied(str(exc))
    return ToolResult(
        text=_json(payload),
        summary=f"搜索了授权范围内的邮件，返回 {payload['返回']} 封",
        link=_MAIL_LINK,
        changed=False,
    )


def _tool_get_mail_message(db: Session, arguments: dict) -> ToolResult:
    """读一封邮件的正文与元数据（附件只给元数据，不改变已读状态）。"""
    denied = _scope_denied(db)
    if denied is not None:
        return denied
    message_id = int_argument(
        arguments, "message_id", "需要提供邮件 id（可以先用 search_mail 或 list_mail_threads 查）"
    )
    try:
        payload = get_message(db, message_id)
    except MailReadDenied as exc:
        return _denied(str(exc))
    found = bool(payload.get("found"))
    if found:
        summary = f"读取了邮件「{payload.get('subject') or message_id}」"
    elif payload.get("code") == "out_of_scope":
        summary = "邮件不在投投的邮件读取范围内"
    else:
        summary = f"邮件 {message_id} 不存在或已删除"
    return ToolResult(
        text=_json(payload),
        summary=summary,
        link=_MAIL_LINK,
        changed=False,
    )


def _tool_list_mail_threads(db: Session, arguments: dict) -> ToolResult:
    """列出授权范围内的邮件会话（可按主题关键词与"待回复"过滤）。"""
    denied = _scope_denied(db)
    if denied is not None:
        return denied
    try:
        payload = list_threads(
            db,
            query=str(arguments.get("query") or "").strip(),
            limit=arguments.get("limit"),
            needs_reply_only=bool(arguments.get("needs_reply")),
        )
    except MailReadDenied as exc:
        return _denied(str(exc))
    return ToolResult(
        text=_json(payload),
        summary=f"查看了 {payload['返回']} 个邮件会话",
        link=_MAIL_LINK,
        changed=False,
    )


def _tool_summarize_mail_actions(db: Session, arguments: dict) -> ToolResult:
    """汇总待回复、面试/测评时间节点与岗位联动建议（只读，不写业务数据）。"""
    denied = _scope_denied(db)
    if denied is not None:
        return denied
    try:
        payload = summarize_actions(db, limit=arguments.get("limit"))
    except MailReadDenied as exc:
        return _denied(str(exc))
    stats = payload.get("统计", {})
    summary = (
        f"汇总邮件待办：待回复 {stats.get('待回复', 0)} 个、"
        f"时间节点 {stats.get('时间节点', 0)} 个、"
        f"岗位联动建议 {stats.get('岗位联动建议', 0)} 条"
    )
    return ToolResult(
        text=_json(payload),
        summary=summary,
        link=_MAIL_LINK,
        changed=False,
    )


__all__ = [
    "_tool_get_mail_message",
    "_tool_list_mail_threads",
    "_tool_search_mail",
    "_tool_summarize_mail_actions",
]
