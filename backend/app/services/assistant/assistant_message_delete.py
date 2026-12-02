# SPDX-License-Identifier: Apache-2.0
"""助手消息删除：软删除进回收站，并清理摘要锚点与记忆来源（#12）。

从 ``assistant_conversations.py`` 拆出来，只为守住该模块 500 行预算；调用方
（``api/assistant.py`` 的两条删除路由）通过 ``assistant_conversations`` 的再导出调用，
路径不变。

删除语义（用户已拍板）：

1. **软删除**：``deleted_at`` 置时间戳，行留在库里，回收站可看、可恢复、可彻底删除；
2. **所有入口读不到**：读取侧由 ``models/assistant.py`` 的 ``do_orm_execute`` 统一过滤，
   这里只负责把行标成已删；
3. **生成中禁止删除**：``status='pending'`` 直接 409（前端另有 disabled 守卫）；
4. **同步清理派生数据**：压缩摘要覆盖到被删消息 → 整段摘要作废（``clear_compaction``）；
   记忆的来源消息被删 → ``source_message_id`` 显式置 NULL（保留会话线索，设置页据此
   显示「来源消息已删除」，与手填记忆的"两者都空"可区分）。

引用关系沿用原逻辑：``quoted_message_id`` 没有外键，先把它置空，避免界面出现指向
不存在消息的引用块；引用消息的 ``context.quoted`` 快照保留，正文里的引用内容仍可读。
"""

from __future__ import annotations

import logging

from fastapi import HTTPException
from sqlalchemy.orm import Session

from ...models.assistant import ChatMessage
from ...models.assistant_memory import AssistantMemory
from ...models.profile import utcnow
from ...runtime.log_fields import safe_log_text
from ...schemas.assistant import ConversationSurface
from . import assistant_conversations as _conversations
from .assistant_compaction_store import clear_compaction, load_compaction

logger = logging.getLogger(__name__)


def _clear_covered_compaction(db: Session, conversation_id: int, deleted_ids: list[int]) -> bool:
    """摘要覆盖到被删消息就整段作废。

    摘要按 ``covered_until_message_id`` 把更早的轮次压成一段文本；被删消息只要落在
    覆盖区间内（``id <= 锚点``），摘要里就可能还留着它的内容——那正是用户删除时最不想
    看到的事（"删了还能被助手复述"）。整段清掉比"改摘要"稳：改摘要要调模型，还可能把
    删除意图泄漏给下一次请求。锚点消息自己就是被删对象时同样清掉。
    """
    state = load_compaction(db, conversation_id)
    anchor = state.get("covered_until_message_id")
    if not isinstance(anchor, int):
        return False
    if min(deleted_ids) > anchor:
        return False
    clear_compaction(db, conversation_id)
    return True


def _detach_memory_sources(db: Session, deleted_ids: list[int]) -> int:
    """把指向被删消息的记忆来源置空；会话语义保留（设置页显示「来源消息已删除」）。"""
    result = (
        db.query(AssistantMemory)
        .filter(AssistantMemory.source_message_id.in_(deleted_ids))
        .update({AssistantMemory.source_message_id: None}, synchronize_session=False)
    )
    return int(result or 0)


def delete_messages(
    db: Session,
    conversation_id: int,
    message_ids: list[int],
    surface: ConversationSurface = "page",
) -> int:
    """把会话里的若干条消息移入回收站，返回实际处理的条数。

    生成中的消息拒绝删除（409）：那条消息还在被流式写入，删掉之后收尾回写会把内容
    重新写到一个"已删除"的行上，用户看到的是"删了又回来了"。
    """
    conversation = _conversations.conversation_or_404(db, conversation_id, surface)
    rows = (
        db.query(ChatMessage)
        .filter(
            ChatMessage.conversation_id == conversation_id,
            ChatMessage.id.in_(message_ids),
        )
        .all()
    )
    if not rows:
        return 0
    if any(row.status == "pending" for row in rows):
        raise HTTPException(status_code=409, detail="消息正在生成，请等生成结束后再删除")
    ids = [row.id for row in rows]
    db.query(ChatMessage).filter(ChatMessage.quoted_message_id.in_(ids)).update(
        {ChatMessage.quoted_message_id: None}, synchronize_session=False
    )
    now = utcnow()
    for row in rows:
        # 幂等：已在回收站里的行不再刷新删除时间（否则重复点删除会让它不断上浮）。
        if row.deleted_at is None:
            row.deleted_at = now
    _clear_covered_compaction(db, conversation_id, ids)
    detached = _detach_memory_sources(db, ids)
    conversation.updated_at = now
    db.commit()
    logger.info(
        "已删除消息 conversation_id=%s count=%s memory_sources=%s",
        safe_log_text(conversation_id),
        len(rows),
        detached,
    )
    return len(rows)


__all__ = ["delete_messages"]
