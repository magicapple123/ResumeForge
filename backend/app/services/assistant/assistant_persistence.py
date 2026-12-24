# SPDX-License-Identifier: Apache-2.0
"""助手消息持久化助手（从 ``api/assistant_stream.py`` / ``api/assistant_persistence.py`` 下沉）。

职责单一：消息上下文写回、收尾落库、浏览器断开兜底。流编排（模型轮次、工具循环、
事件下发）留在 ``api/assistant_stream.py`` 的薄壳之后、实现在 ``assistant_stream_events``；
两处共享的会话工厂约定（RF-03：``factory`` 缺省回退全局 SessionLocal）也定义在这里。
"""

from __future__ import annotations

import logging
from typing import Any, cast

from sqlalchemy import update
from sqlalchemy.engine import CursorResult
from sqlalchemy.orm import Session, sessionmaker

from ...database import SessionLocal
from ...models.assistant import ChatConversation, ChatMessage
from ...models.profile import utcnow
from ...schemas.assistant import ChatMessageOut, ConversationSurface
from .assistant_sse import format_sse as format_sse

logger = logging.getLogger(__name__)
INTERRUPTED_MESSAGE_REASON = "应用重启导致回复中断"

# 历史消息的字符预算：条数上限（20 条）挡不住"每条都很长"的无界增长——
# 20 条 5 千字回答就是 10 万字上下文，单轮 prompt 会被历史吃掉大半。
# 超出预算时从最旧的消息开始丢（保留最近对话），且至少保留最后一条，
# 因为用户刚问的问题必须伴随最近一轮上下文才有意义。
# ISSUE-017 实测扩容（2026-12-25）：历史保留条数与字符上限上调一档；
# 快照层是历史进入模型前的第一道（也是主）预算闸。
MAX_HISTORY_MESSAGES = 30
MAX_HISTORY_CHARS = 20_000


def history_snapshot(
    db: Session, conversation_id: int, *, before_id: int | None = None
) -> list[dict[str, Any]]:
    """取最近一段已完成历史；``before_id`` 只取更旧的消息（"重新生成"用）。

    重新生成不插入新的用户消息，而是拿原用户消息再答一次——那条消息本身不能
    进历史（否则问题会出现两遍），所以调用方传 ``before_id=原用户消息 id``。
    被取代的旧回答（status=superseded）自动被 ``status == "complete"`` 挡掉，
    模型历史里不会出现两版答案。
    """
    query = db.query(ChatMessage).filter(
        ChatMessage.conversation_id == conversation_id,
        ChatMessage.status == "complete",
    )
    if before_id is not None:
        query = query.filter(ChatMessage.id < before_id)
    rows = query.order_by(ChatMessage.id.desc()).limit(MAX_HISTORY_MESSAGES).all()
    history = [
        {
            "id": row.id,
            "role": row.role,
            "content": row.content,
            "attachments": row.attachments or [],
            # T24：消息级技能提示词随行带走——它必须在**这条消息自己**的正文之前重新
            # 出现，否则追问的第二轮起技能就"失效"了（用户并不知道还要再勾一次）。
            "skill_prompt": (
                str(row.context.get("skill_prompt") or "") if isinstance(row.context, dict) else ""
            ),
        }
        for row in reversed(rows)
        if row.role in {"user", "assistant"}
    ]
    selected: list[dict[str, Any]] = []
    used_chars = 0
    for message in reversed(history):
        content_chars = len(str(message.get("content") or "")) + len(
            str(message.get("skill_prompt") or "")
        )
        if selected and used_chars + content_chars > MAX_HISTORY_CHARS:
            break  # 额度用尽：更旧的消息不再带；最近一条无论如何保留
        selected.append(message)
        used_chars += content_chars
    selected.reverse()
    return selected


def latest_assistant_message(db: Session, conversation_id: int) -> ChatMessage | None:
    """该对话最近一条**助手消息**（上下文用量面板读它落库的 context.context_usage）。

    为什么放服务层：最新助手消息的取数口径（role + id 倒序）是上下文用量与重生成
    共用的消息读取收口，放在路由里会把"哪条算最新"的语义复制到多个入口。
    """
    return (
        db.query(ChatMessage)
        .filter(ChatMessage.conversation_id == conversation_id, ChatMessage.role == "assistant")
        .order_by(ChatMessage.id.desc())
        .first()
    )


def elapsed_ms_since(start: Any) -> int | None:
    """从 ``start`` 到现在的毫秒数（#33）；``start`` 不是时间就是 ``None``。

    单独提出来是为了让"负时长按 0 收口"这条规则只写一次：调用方（收尾落库）只关心
    "有没有这个数"，不该重复一遍时钟回拨的兜底。
    """
    if start is None:
        return None
    try:
        delta = utcnow() - start
    except TypeError:
        # 手工造的脏数据（字符串 / 带时区）：算不出来就当没有，不让收尾失败。
        return None
    return max(0, int(delta.total_seconds() * 1000))


def update_message_context(
    message_id: int, context: dict[str, Any], *, factory: Any = None
) -> None:
    """整体替换一条消息的 context；``factory`` 缺省用全局会话（非流式调用方）。

    已软删（进回收站）的消息直接跳过：收尾/回写发生在流结束后，用户可能刚把这条
    消息删掉；写回去会让"删了又回来"。
    """
    with (factory or SessionLocal)() as db:
        message = db.get(ChatMessage, message_id)
        if message is None or message.deleted_at is not None:
            return
        message.context = context
        db.commit()


def finish_assistant_message(
    message_id: int,
    *,
    content: str,
    status: str,
    error: str = "",
    factory: Any = None,
    usage: dict[str, Any] | None = None,
) -> ChatMessageOut | None:
    """收尾落库。``usage`` 是本次回答的用量总口径（RF-14 §2.2-5，可选）：写进
    ``ChatMessage.context``（JSON 列，零迁移）。``context`` 是整体替换语义，
    所以这里**就地合并**到已存的 context 上再写回，绝不冲掉思考/工具记录。

    同时补两个"这一轮花了多少"的字段（#33）：``duration_ms`` 与 ``tool_calls_count``。
    两者都在**这里**算而不是让前端计时：
    - ``duration_ms`` 从消息创建时间到本次收尾，刷新页面后读历史消息仍然正确；
    - ``tool_calls_count`` 取 ``context.tool_calls`` 的长度，与界面回看的记录同源，
      不需要新增列，也不会与真实调用条数漂移。

    三个字段都是可选写入：``usage`` 缺省（老调用方）时只是不更新用量，不影响时长与计数。
    """
    with (factory or SessionLocal)() as db:
        message = db.get(ChatMessage, message_id)
        if message is None:
            return None
        # 已软删：用户删了这条消息，收尾不得把它（连同正文/状态）写回去。
        if message.deleted_at is not None:
            return None
        message.content = content
        message.status = status
        message.error = error
        context = dict(message.context or {})
        if usage is not None:
            context["usage"] = usage
        # 时间戳是无时区的 UTC（见 `models.profile.utcnow`），相减不会踩时区的坑；
        # 极端情况下（时钟回拨 / 手工造的旧数据）算成负数就按 0 收口，不写负时长。
        duration_ms = elapsed_ms_since(message.created_at)
        if duration_ms is not None:
            context["duration_ms"] = duration_ms
        tool_calls = context.get("tool_calls")
        context["tool_calls_count"] = len(tool_calls) if isinstance(tool_calls, list) else 0
        message.context = context
        conversation = db.get(ChatConversation, message.conversation_id)
        if conversation is not None:
            conversation.updated_at = utcnow()
        db.commit()
        db.refresh(message)
        return ChatMessageOut.model_validate(message)


def cancel_pending_assistant_message(message_id: int, content: str, *, factory: Any = None) -> None:
    """Persist an interrupted stream without overwriting an existing terminal state."""
    with (factory or SessionLocal)() as db:
        message = db.get(ChatMessage, message_id)
        if message is None or message.status != "pending" or message.deleted_at is not None:
            return
        message.content = content
        message.status = "cancelled"
        message.error = "回复已中断"
        conversation = db.get(ChatConversation, message.conversation_id)
        if conversation is not None:
            conversation.updated_at = utcnow()
        db.commit()


def cancel_pending_assistant_message_with_bind(
    bind: Any, message_id: int, content: str = ""
) -> None:
    """绑定指定 engine 取消遗留 pending 消息（供路由在不持有请求 Session 时使用）。"""
    factory = sessionmaker(bind=bind, autoflush=False, expire_on_commit=False)
    cancel_pending_assistant_message(message_id, content, factory=factory)


def interrupt_orphaned_assistant_messages(db: Session) -> int:
    """启动恢复：把进程重启前遗留 ``status='pending'`` 的助手消息标成 ``interrupted``。

    服务端后台 run 只活在单进程内存中；进程重启后这些消息永远不会再被推进，必须如实标成
    ``interrupted``，避免前端误以为仍在生成中（同时保留已落库的部分思考/工具状态）。
    """
    statement = (
        update(ChatMessage)
        .where(
            ChatMessage.role == "assistant",
            ChatMessage.status == "pending",
        )
        .values(status="interrupted", error=INTERRUPTED_MESSAGE_REASON)
        .execution_options(synchronize_session=False)
    )
    # 条件写必须读 rowcount；显式收窄成 DML 的运行时真实类型（同
    # agent_task_core.py 的条件写）。
    result = cast("CursorResult[Any]", db.execute(statement))
    db.commit()
    recovered = int(result.rowcount or 0)
    if recovered:
        logger.warning("清理了 %s 条中断的助手消息", recovered)
    return recovered


def load_assistant_message_scope(
    db: Session,
    message_id: int,
    *,
    surface: ConversationSurface,
    conversation_id: int | None = None,
) -> tuple[ChatMessage, ChatConversation] | None:
    """校验助手消息归属的会话、surface 与未软删状态；不匹配返回 None。"""
    message = db.get(ChatMessage, message_id)
    if message is None or message.role != "assistant" or message.deleted_at is not None:
        return None
    if conversation_id is not None and message.conversation_id != conversation_id:
        return None
    conversation = db.get(ChatConversation, message.conversation_id)
    if (
        conversation is None
        or conversation.deleted_at is not None
        or conversation.surface != surface
    ):
        return None
    return message, conversation


__all__ = [
    "INTERRUPTED_MESSAGE_REASON",
    "MAX_HISTORY_CHARS",
    "MAX_HISTORY_MESSAGES",
    "cancel_pending_assistant_message",
    "cancel_pending_assistant_message_with_bind",
    "elapsed_ms_since",
    "finish_assistant_message",
    "format_sse",
    "history_snapshot",
    "interrupt_orphaned_assistant_messages",
    "latest_assistant_message",
    "load_assistant_message_scope",
    "update_message_context",
]
