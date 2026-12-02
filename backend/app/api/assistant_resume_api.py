# SPDX-License-Identifier: Apache-2.0
"""「继续搜索」：因联网搜索额度用完而暂停的回答，接着往下答（#搜索额度）。

与「重新生成」（#13A）同一骨架——**不插入新的用户消息**，只建一条新的助手消息——
差别在于它必须**沿用已用次数**：

- 只允许最后一条、且 ``context.search_budget.paused`` 为真的助手回答；
- 额度从 ``used`` 起算：``limit = used + 全局设置值``（额度是"每条回答"的，不是会话的，
  但「继续」是同一件事的下半段，所以不归零）；
- 上一轮已执行过的查询清单注进消息，明确要求**不要重复**搜；
- 旧回答的 ``search_budget.paused`` 置 false 并写 ``resumed_by`` 指向新消息——重复点
  同一个「继续」会因此 409，而不是悄悄再花一次额度。

挂载方式与 ``assistant_regenerate_api`` 相同：本模块提供 ``register_resume_routes``，
由后者在自己的 ``register_*`` 里调用一次（``api/assistant.py`` 已贴 500 行预算）。
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from ..database import get_db
from ..models.assistant import ChatMessage
from ..models.profile import utcnow
from ..runtime.blocking import run_sync
from ..schemas.assistant import AssistantMessageCreate, ConversationSurface
from ..services.assistant.assistant_context import load_local_context
from ..services.assistant.assistant_conversations import (
    conversation_or_404,
    next_message_after,
    previous_user_message,
)
from ..services.assistant.assistant_persistence import history_snapshot
from ..services.assistant.assistant_run_registry import start_and_subscribe_run
from ..services.assistant.assistant_search_budget import SEARCH_BUDGET_KEY, resume_note
from ..services.assistant.assistant_stream_events import stream_message_events
from ..services.assistant.assistant_system_prompt import _system_prompt
from ..services.llm import create_provider
from ..services.llm.usage_tasks import (
    DEFAULT_AUDIT_BUDGET,
    DEFAULT_AUDIT_LANGUAGE,
    set_ambient_scope,
)
from ..services.model_context_windows import configured_model_window
from ..services.settings_service import get_llm_config, resolve_assistant_relaxed_mode
from ..services.ui_locale import get_ui_locale

logger = logging.getLogger(__name__)


class AssistantResumeRequest(BaseModel):
    """「继续」只需要"这一次怎么生成"的运行时参数；问题与额度都从原消息里取。"""

    model_config = ConfigDict(extra="forbid")

    reasoning_effort: str = ""
    compaction_threshold_tokens: int | None = Field(default=None, ge=1, le=2_000_000)
    relaxed_mode: bool | None = None
    allow_write: bool = False


def _resumable_message(db: Session, conversation_id: int, message_id: int) -> ChatMessage:
    """校验"这条回答确实因搜索额度暂停、且是最后一条"，返回它。"""
    target = db.get(ChatMessage, message_id)
    # db.get 绕过软删除过滤：回收站里的消息不能再被继续（否则会凭空长出一条新回答）。
    if target is None or target.deleted_at is not None or target.conversation_id != conversation_id:
        raise HTTPException(status_code=404, detail="消息不存在或不在当前会话")
    if target.role != "assistant" or target.kind == "proposal_result":
        raise HTTPException(status_code=422, detail="只能继续助手的回答")
    # 必须是时间线上最后一条对话消息：后面还有新提问时继续旧回答，会把新问题挤出上下文。
    if next_message_after(db, conversation_id, message_id) is not None:
        raise HTTPException(status_code=409, detail="只能继续最后一条回答")
    return target


def _paused_budget(target: ChatMessage) -> dict[str, Any]:
    """取出暂停时的额度快照；没暂停 / 已经继续过一律 409。"""
    context = target.context if isinstance(target.context, dict) else {}
    raw = context.get(SEARCH_BUDGET_KEY)
    if not isinstance(raw, dict) or not raw.get("paused"):
        raise HTTPException(status_code=409, detail="这条回答没有因搜索额度暂停，无需继续")
    return dict(raw)


@dataclass(frozen=True)
class _ResumePrep:
    """「继续」的准备结果（worker 产出）：事件循环只拿普通结构建 SSE。"""

    replay: AssistantMessageCreate
    attachments: list[dict[str, Any]]
    provider: Any
    history: list[dict[str, Any]]
    context_blocks: list[str]
    context_metadata: dict[str, Any]
    user_message_id: int
    new_message_id: int
    generated_title: str
    system_prompt: str
    audit_scope: dict[str, Any]


def _prepare_resume(
    db: Session,
    conversation_id: int,
    message_id: int,
    payload: AssistantResumeRequest,
    surface: ConversationSurface,
) -> _ResumePrep:
    """读齐继续所需的一切，并把"旧回答标记已继续 + 新消息 pending"落库。

    顺序与重新生成一致：先把所有可能失败的准备做完（provider、系统提示词、引用上下文），
    再动数据库——否则"旧回答已标 resumed、新消息没建出来"会留下一段点不开的历史。
    """
    conversation = conversation_or_404(db, conversation_id, surface)
    target = _resumable_message(db, conversation_id, message_id)
    budget = _paused_budget(target)
    user_message = previous_user_message(db, conversation_id, message_id)
    if user_message is None:
        raise HTTPException(status_code=409, detail="这条回答前没有对应的问题，无法继续")
    relaxed_mode = resolve_assistant_relaxed_mode(db, payload.relaxed_mode)
    language = get_ui_locale(db) or DEFAULT_AUDIT_LANGUAGE
    config = get_llm_config(db)
    if not config.base_url or not config.model:
        raise HTTPException(status_code=400, detail="尚未配置大模型 API")
    question_context = user_message.context if isinstance(user_message.context, dict) else {}
    # 「继续」是一次**新的助手回答**，问题正文不重发（它已经在历史里），只发衔接说明。
    replay = AssistantMessageCreate(
        content=resume_note(budget),
        job_id=question_context.get("job_id"),
        resume_id=question_context.get("resume_id"),
        # 原来那条问题开了联网，继续当然也要开——否则"继续"反而搜不了，等于什么都没做。
        web_search=True,
        allow_write=payload.allow_write,
        relaxed_mode=payload.relaxed_mode,
        reasoning_effort=payload.reasoning_effort,
        compaction_threshold_tokens=payload.compaction_threshold_tokens,
    )
    context_blocks, context_metadata = load_local_context(
        db,
        replay,
        relaxed=relaxed_mode,
        context_window=configured_model_window(config).tokens,
    )
    if question_context.get("skill_prompt"):
        context_metadata["skill_prompt"] = question_context["skill_prompt"]
        context_metadata["skills"] = list(question_context.get("skills") or [])
    # 把暂停快照交给编排层：``budget_from_metadata`` 据此从 used 起算、并知道 resumed_by。
    context_metadata[SEARCH_BUDGET_KEY] = {**budget, "paused": True, "resumed_by": message_id}
    history = history_snapshot(db, conversation_id, before_id=None)
    provider = create_provider(config.without_thinking())
    provider.request_overrides = {"reasoning_effort": payload.reasoning_effort}
    system_prompt = _system_prompt(
        db, relaxed=relaxed_mode, conversation_id=conversation_id, client_context=None
    )
    new_message = ChatMessage(
        conversation_id=conversation_id,
        role="assistant",
        status="pending",
        model=config.model,
    )
    db.add(new_message)
    db.flush()
    # 旧回答标记"已经被继续过"：重复点同一个「继续」会因此 409，不会二次花额度。
    resumed_context = dict(target.context or {})
    resumed_budget = dict(budget)
    resumed_budget["paused"] = False
    resumed_budget["resumed_by"] = int(new_message.id)
    resumed_context[SEARCH_BUDGET_KEY] = resumed_budget
    target.context = resumed_context
    conversation.updated_at = utcnow()
    db.commit()
    db.refresh(new_message)
    result = _ResumePrep(
        replay=replay,
        attachments=list(user_message.attachments or []),
        provider=provider,
        history=history,
        context_blocks=context_blocks,
        context_metadata=context_metadata,
        user_message_id=int(user_message.id),
        new_message_id=int(new_message.id),
        generated_title=conversation.title,
        system_prompt=system_prompt,
        audit_scope={
            "input_scope": "assistant_context",
            "masked": not relaxed_mode,
            "language": language,
            "budget": DEFAULT_AUDIT_BUDGET,
        },
    )
    db.close()
    return result


def register_resume_routes(router: APIRouter) -> None:
    """把「继续搜索」路由挂到已存在的 /api/assistant router 上。"""

    @router.post("/conversations/{conversation_id}/messages/{message_id}/resume")
    async def resume_message(
        conversation_id: int,
        message_id: int,
        payload: AssistantResumeRequest = Body(default=AssistantResumeRequest()),
        surface: ConversationSurface = Query(default="page"),
        db: Session = Depends(get_db),
    ):
        prep = await run_sync(_prepare_resume, db, conversation_id, message_id, payload, surface)
        # 审计 ContextVar 只能在事件循环上写（worker 线程里 set 不会传播到 SSE 生成器）。
        set_ambient_scope(**prep.audit_scope)
        logger.info(
            "助手继续搜索 conversation_id=%s paused_message_id=%s new_message_id=%s",
            conversation_id,
            message_id,
            prep.new_message_id,
        )
        stream = await start_and_subscribe_run(
            assistant_message_id=prep.new_message_id,
            conversation_id=conversation_id,
            surface=surface,
            conversation_title=prep.generated_title,
            event_stream_factory=lambda: stream_message_events(
                payload=prep.replay,
                attachments=prep.attachments,
                provider=prep.provider,
                history=prep.history,
                context_blocks=prep.context_blocks,
                context_metadata=prep.context_metadata,
                user_message_id=prep.user_message_id,
                assistant_message_id=prep.new_message_id,
                generated_title=prep.generated_title,
                system_prompt=prep.system_prompt,
                quoted=None,
                conversation_id=conversation_id,
            ),
        )
        return StreamingResponse(
            stream,
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )


__all__ = ["AssistantResumeRequest", "register_resume_routes"]
