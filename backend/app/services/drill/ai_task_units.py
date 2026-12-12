# SPDX-License-Identifier: Apache-2.0
"""深挖任务（``AI_TASK_KIND_DRILL_ANSWER``）的同步工作单元。

与 ``api/drill_units.py`` 是**同一套单元的两个宿主**：那边给 HTTP 路由用（抛
``HTTPException``），这边给后台任务 handler 用（抛 ``AiTaskHandlerError``，让执行器把
原因原样写进 ``ai_task.error``）。业务函数全部复用 ``services.drill`` 的同名实现，
这里只做"读 → 放掉连接 → 拼消息 / 落库 → 再序列化"的编排，不重写任何判据。

为什么单独一份而不是 import ``api.drill_units``：服务层不得反向依赖接口层
（``test_import_direction`` 的 ``services-no-api`` 规则）。两份文件里的编排之所以能保持
一致，是因为它们调用的是同一组服务层原语，并且各有一段"三段式"注释指向同一份纪律。

## 取消

每个工作单元都是纯同步、短事务的；模型调用由 handler 用 ``ctx.drive`` 驱动，因此
"用户点了停止"可以打断挂起的 ``provider.chat``。阶段之间由 handler 调
``ctx.check_canceled()``。取消不会写任何业务表——除了 ``apply_answer`` 已经提交的那一轮
判定（那是用户已经答完的内容，保留下来才能重试）。
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from sqlalchemy.orm import Session

from ...models.claim import ClaimRecord
from ...models.drill import (
    DRILL_STATUS_ACTIVE,
    EVIDENCE_NOT_COVERED,
    DrillSession,
)
from ...schemas.drill import DrillSessionOut
from ..ai_task_registry import AiTaskHandlerError
from ..llm import create_provider
from ..session_scope import fresh_session
from ..settings_service import get_llm_config
from ..text_extraction import llm_is_configured
from . import (
    Verdict,
    apply_verdict,
    build_contract_messages,
    build_evaluate_messages,
    build_review_messages,
    current_question,
    finish_session,
    loaded_for_model,
    local_review,
    open_contract,
    parse_plan,
    pending_contract,
    select_claims,
)
from . import session_out as _session_out
from .session import SESSION_NOT_FOUND_DETAIL


@dataclass(frozen=True)
class AnswerPrep:
    """判定前置条件：待答契约 id、反馈口径、provider。"""

    contract_id: int
    feedback_policy: str
    provider: Any


@dataclass(frozen=True)
class JudgePrompt:
    """一次判定的全部输入：拼好的消息 + "这一答之前"的证据状态。"""

    messages: list[dict[str, Any]]
    previous_status: str


@dataclass(frozen=True)
class ReviewPrompt:
    """复盘输入：拼好的消息 + 同一份会话状态下的本地汇总（失败时降级用它）。"""

    messages: list[dict[str, Any]]
    fallback: dict[str, Any]


@dataclass(frozen=True)
class NextPlan:
    """要开的下一题：主张 id + 拼好的契约消息。"""

    claim_id: int
    messages: list[dict[str, Any]]


@dataclass(frozen=True)
class AnswerStep:
    """一轮落库之后的岔路（三选一）：可以返回了 / 先出下一题 / 先出复盘。"""

    outcome: DrillSessionOut | NextPlan | ReviewPrompt
    finished: bool


def _session_or_error(db: Session, session_id: int) -> DrillSession:
    record = db.get(DrillSession, session_id)
    if record is None:
        raise AiTaskHandlerError(SESSION_NOT_FOUND_DETAIL)
    return record


def prepare_answer(db: Session, session_id: int) -> AnswerPrep:
    """校验会话与待答契约、解析 provider，并结束这条会话上的读事务。"""
    session = _session_or_error(db, session_id)
    if session.status != DRILL_STATUS_ACTIVE:
        raise AiTaskHandlerError("这场深挖已经结束了")
    contract = pending_contract(session)
    if contract is None:
        raise AiTaskHandlerError("当前没有等待回答的问题")

    config = get_llm_config(db)
    if not llm_is_configured(config):
        raise AiTaskHandlerError("尚未配置大模型")

    prep = AnswerPrep(
        contract_id=int(contract.id),
        feedback_policy=session.feedback_policy,
        provider=create_provider(config),
    )
    # 不 close（这条会话归执行器）：只回滚掉读事务，模型调用期间不留读快照。
    db.rollback()
    return prep


def load_judge_prompt(session_id: int, contract_id: int, answer: str) -> JudgePrompt:
    """读出契约与问答记录、拼好判定消息，退出时关闭临时会话。"""
    with loaded_for_model(session_id) as reloaded:
        if reloaded is None:  # pragma: no cover - 并发删除
            raise AiTaskHandlerError(SESSION_NOT_FOUND_DETAIL)
        live_contract = (
            reloaded.contracts[-1]
            if reloaded.contracts and reloaded.contracts[-1].id == contract_id
            else None
        )
        if live_contract is None:  # pragma: no cover - 并发改动
            raise AiTaskHandlerError("这场深挖的进度已经变化")
        return JudgePrompt(
            messages=build_evaluate_messages(reloaded, live_contract, answer),
            previous_status=live_contract.status or EVIDENCE_NOT_COVERED,
        )


def _next_plan(db: Session, stored: DrillSession) -> NextPlan | None:
    """还没问够时挑下一条主张，并顺手把契约消息拼好。"""
    if stored.current_index >= stored.max_questions:
        return None
    claims = select_claims(db, stored.claim_ids, stored.max_questions)
    asked = {contract.claim_id for contract in stored.contracts}
    nxt = next((item for item in claims if item.id not in asked), None)
    if nxt is None:
        return None
    return NextPlan(
        claim_id=int(nxt.id),
        messages=build_contract_messages(nxt, job_title=stored.job_title, company=stored.company),
    )


def _review_prompt(stored: DrillSession) -> ReviewPrompt:
    return ReviewPrompt(
        messages=build_review_messages(stored),
        fallback=local_review(stored),
    )


def apply_answer(session_id: int, contract_id: int, verdict: Verdict, answer: str) -> AnswerStep:
    """把这一轮的判定写回并算清岔路；写事务在这里提交。"""
    with fresh_session() as db:
        stored = db.get(DrillSession, session_id)
        if stored is None:  # pragma: no cover - 并发删除
            raise AiTaskHandlerError(SESSION_NOT_FOUND_DETAIL)
        current = stored.contracts[-1] if stored.contracts else None
        if current is None or current.id != contract_id:
            raise AiTaskHandlerError("这场深挖的进度已经变化")
        apply_verdict(
            stored,
            current,
            verdict,
            question=current_question(stored, current),
            answer=answer,
        )
        db.commit()

        if not verdict.done:
            db.refresh(stored)
            return AnswerStep(outcome=_session_out(stored), finished=False)

        next_plan = _next_plan(db, stored)
        if next_plan is not None:
            return AnswerStep(outcome=next_plan, finished=False)
        if stored.status != DRILL_STATUS_ACTIVE:
            db.refresh(stored)
            return AnswerStep(outcome=_session_out(stored), finished=True)
        return AnswerStep(outcome=_review_prompt(stored), finished=True)


def open_next_contract(session_id: int, claim_id: int, raw_plan: str) -> DrillSessionOut:
    """解析模型给的契约并落库，返回刷新后的会话视图。"""
    plan = parse_plan(raw_plan)
    with fresh_session() as db:
        stored = db.get(DrillSession, session_id)
        claim = db.get(ClaimRecord, claim_id)
        if stored is None or claim is None:  # pragma: no cover - 并发删除
            raise AiTaskHandlerError(SESSION_NOT_FOUND_DETAIL)
        open_contract(stored, claim, plan)
        db.flush()
        db.commit()
        db.refresh(stored)
        return _session_out(stored)


def close_after_plan_error(session_id: int) -> DrillSessionOut | ReviewPrompt:
    """下一题开不出来：已有的判定都在，收尾出复盘，不把这一场作废。"""
    with fresh_session() as db:
        stored = _session_or_error(db, session_id)
        if stored.status != DRILL_STATUS_ACTIVE:
            return _session_out(stored)
        return _review_prompt(stored)


def load_review_prompt(session_id: int) -> ReviewPrompt:
    """另开一条会话读整场深挖，拼好复盘消息与本地汇总后关掉。"""
    with fresh_session() as db:
        return _review_prompt(_session_or_error(db, session_id))


def persist_review(session_id: int, review: dict[str, Any]) -> DrillSessionOut:
    """把复盘写回并序列化（会话关闭前构造响应）。"""
    with fresh_session() as db:
        stored = db.get(DrillSession, session_id)
        if stored is None:  # pragma: no cover - 并发删除
            raise AiTaskHandlerError(SESSION_NOT_FOUND_DETAIL)
        finish_session(stored, review)
        db.commit()
        db.refresh(stored)
        return _session_out(stored)


__all__ = [
    "AnswerPrep",
    "AnswerStep",
    "JudgePrompt",
    "NextPlan",
    "ReviewPrompt",
    "apply_answer",
    "close_after_plan_error",
    "load_judge_prompt",
    "load_review_prompt",
    "open_next_contract",
    "persist_review",
    "prepare_answer",
]
