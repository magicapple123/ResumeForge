# SPDX-License-Identifier: Apache-2.0
"""Q-10 面试域任务 handler（#12 轮次 / #13 复盘改答 / #15 深挖 / #27 题目分析 / #28 转写）。

模块归属：本文件**只**放面试相关 kind。与 ``ai_task_handlers_q10.py`` 同一约定——
导入即注册，每个 handler 只编排任务生命周期，业务函数全部复用 ``services/interview``。

## 为什么「一整轮」是一个任务

改造前一轮问答是**客户端驱动的 SSE**：SSE 连接就是这一轮的生命线，用户切页 / 关掉
页面，这一轮就没了（用户消息已落库、面试官那句回应永远不生成）。任务化之后这一轮
活在服务端：``ctx.drive`` 里的模型调用与界面无关，跑完把面试官回应写进会话的消息表
（``InterviewMessage``，复用既有落库函数，不新造表），结果经 ``result_ref`` 回到前端。

## 取消

「停止本轮」变成任务取消：``ctx.check_canceled()`` 在阶段边界拦、``ctx.drive`` 打断挂起
的模型调用。取消后本 handler 只做一件收尾——把那条候选人回答标成 ``interrupted``
（``mark_answer_interrupted``，**不删用户消息**，用户可以重答），然后交回执行器写终态。
标状态在 ``raise`` 之前 commit，所以执行器收尾时的 rollback 不会把它抹掉。
"""

from __future__ import annotations

import asyncio
import json
import logging
from typing import Any

from sqlalchemy.orm import Session

from ..models.ai_task import (
    AI_TASK_KIND_INTERVIEW_QUESTION_ANALYSIS,
    AI_TASK_KIND_INTERVIEW_REVISE,
    AI_TASK_KIND_INTERVIEW_TURN,
)
from ..models.interview import (
    INTERVIEW_STATUS_ACTIVE,
    INTERVIEW_STATUS_FINISHED,
    InterviewMessage,
    InterviewSession,
)
from ..models.job import Job
from ..schemas.interview import InterviewAnalysisOut
from ..services.interview.interview import (
    add_message,
    answered_rounds,
    build_interview_messages,
    mark_answer_interrupted,
    mark_finished,
    parse_turn,
)
from ..services.interview.interview_context import _claims_json, resume_record_or_none
from ..services.interview.interview_questions import analyze_question
from ..services.interview.interview_read import session_detail
from ..services.interview.voice_turns import (
    AnswerNotReviseable,
    append_interruption_notice,
    record_answer_for_turn,
    response_after,
    revise_answer_for_turn,
    turn_completed,
)
from ..services.llm import create_provider
from ..services.llm.base import BaseLLMProvider, LLMError
from ..services.profile.profile_relevance import build_job_prompt_text
from ..services.resume import document_io
from ..services.resume.document_view import document_text
from ..services.settings_service import get_llm_config
from .ai_task_registry import (
    AiTaskCanceled,
    AiTaskHandlerError,
    handler_payload_field,
    register_ai_task_handler,
)

logger = logging.getLogger(__name__)

#: 与 ``api/interview_shared.MAX_JOB_CONTEXT_FOR_INTERVIEW`` 同值：面试官读的 JD 上限。
MAX_JOB_CONTEXT_FOR_INTERVIEW = 6_000


def _text(value: Any) -> str:
    return str(value or "").strip()


def _int_field(payload: dict[str, Any], key: str) -> int | None:
    """取正整数 id；缺字段或脏值一律 ``None``（handler 再报可读原因）。"""
    raw = handler_payload_field(payload, key)
    try:
        value = int(raw)
    except (TypeError, ValueError):
        return None
    return value if value > 0 else None


def _provider_or_error(ctx: Any) -> BaseLLMProvider:
    """每轮面试都要调模型：没配就是可预期的失败，不是内部错误。"""
    config = get_llm_config(ctx.session)
    if not (config.base_url.strip() and config.model.strip()):
        raise AiTaskHandlerError("尚未配置大模型 API")
    return create_provider(config)


def _session_or_error(db: Session, session_id: int) -> InterviewSession:
    session = db.get(InterviewSession, session_id)
    if session is None:
        raise AiTaskHandlerError("面试会话不存在或已被删除")
    return session


def _resume_text(db: Session, session: InterviewSession) -> str:
    """候选人材料：导入文件优先，其次才回落到关联的简历记录（与接口层同口径）。"""
    material = (session.resume_material_text or "").strip()
    if material:
        return material
    if session.resume_id is None:
        return ""
    record = resume_record_or_none(db, session.resume_id)
    if record is None:
        return ""
    try:
        return document_text(document_io.document_for_record(db, record)[0])
    except Exception:  # noqa: BLE001 - 简历形状异常不该让整轮面试失败
        logger.warning("序列化关联简历失败 session=%s", session.id, exc_info=True)
        return ""


def _job_text(db: Session, session: InterviewSession) -> str:
    material = (session.job_material_text or "").strip()
    if material:
        return material
    if session.job_id is None:
        return ""
    job = db.get(Job, session.job_id)
    if job is None:
        return ""
    return build_job_prompt_text(job, MAX_JOB_CONTEXT_FOR_INTERVIEW)


def _mark_interrupted(db: Session, answer_id: int) -> None:
    """取消 / 失败路径的收口：标记「这一轮没答完」，立刻提交。

    自己吞掉写库异常：收尾失败只该降级成"看起来没标出来"，不能把取消变成 500。
    """
    # 异常路径进来时事务可能已被打断：先回滚再读，否则 `get` 会抛 PendingRollbackError。
    try:
        db.rollback()
    except Exception:  # noqa: BLE001 - 回滚失败只影响这次收尾
        logger.warning("面试中断标记前回滚失败 message=%s", answer_id, exc_info=True)
    answer = db.get(InterviewMessage, answer_id)
    if answer is None or not mark_answer_interrupted(answer):
        return
    try:
        db.commit()
        logger.info("面试一轮被中断 message=%s（用户回答保留，可重答）", answer_id)
    except Exception:  # noqa: BLE001 - 取消路径不能再抛
        logger.warning("标记面试中断状态失败 message=%s", answer_id, exc_info=True)
        db.rollback()


def _turn_result(
    session: InterviewSession, *, feedback: str, finished: bool, needs_report: bool
) -> dict[str, Any]:
    """任务结果与 ``InterviewAnswerResult`` 同形：前端收尾逻辑一条都不用改。"""
    detail = session_detail(session)
    return {
        "session": json.loads(detail.model_dump_json()),
        "feedback": feedback,
        "finished": finished,
        "needs_report": needs_report,
    }


def _finished_flags(session: InterviewSession) -> tuple[bool, bool]:
    """``(finished, needs_report)``：收尾与出报告是两件事（需求 4）。"""
    finished = session.status == INTERVIEW_STATUS_FINISHED
    return finished, finished and not (session.report or {})


def _close_with_remark(ctx: Any, provider: BaseLLMProvider, session: InterviewSession) -> str:
    """让面试官回应最后一答再收盘（失败不阻断：模型挂了也要让面试结束）。"""
    box: dict[str, Any] = {}
    try:

        async def run() -> None:
            box["reply"] = await _closing_remark(provider, session)

        ctx.drive(run())
    except LLMError as exc:
        logger.warning("面试收尾回应生成失败 session=%s：%s", session.id, exc)
        return ""
    return _text(box.get("reply"))


async def _closing_remark(provider: BaseLLMProvider, session: InterviewSession) -> str:
    """包装成协程：``ctx.drive`` 只吃协程对象，且取消要能打进来。"""
    from ..services.interview.interview import close_with_closing_remark

    return await close_with_closing_remark(provider, session)


def _close_and_persist(db: Session, session: InterviewSession, reply: str) -> None:
    """收盘：可选地先落一条收尾回应，再把状态置 finished 并提交。"""
    if reply:
        add_message(session, role="interviewer", content=reply, context={"closing": True})
    mark_finished(session)
    db.commit()
    db.refresh(session)


def _generate_turn(
    ctx: Any, provider: BaseLLMProvider, session: InterviewSession, index: int
) -> tuple[str, str, bool]:
    """模型生成这一轮的「点评 + 下一题」（可被 ``ctx.drive`` 跨线程取消）。"""
    db = ctx.session
    messages = build_interview_messages(
        session,
        index=index,
        resume_text=_resume_text(db, session),
        job_text=_job_text(db, session),
    )
    # 26E：上一轮被打断时补一句「只说到 X」，与流式链路同一份提示词。
    messages = append_interruption_notice(messages, session)
    box: dict[str, Any] = {}

    async def run() -> None:
        box["raw"] = await provider.chat(messages, thinking=False)

    try:
        ctx.drive(run())
    except LLMError as exc:
        # 回答已经落库，用户不会白写；只是这一轮的追问失败（界面给「重新回答」入口）。
        raise AiTaskHandlerError("面试助手暂时无法完成本轮") from exc
    raw = _text(box.get("raw"))
    if not raw:
        raise AiTaskHandlerError("模型没有返回这一轮的回应")
    return parse_turn(raw)


def _run_turn(ctx: Any, session: InterviewSession, index: int) -> None:
    """一轮的编排：轮数用尽 → 收尾；否则生成下一问并落库。结果交回 ``result_ref``。"""
    db = ctx.session
    provider = _provider_or_error(ctx)

    if index >= session.rounds:
        # 最后一答**答完了**（不是中断）：让面试官接一句再收盘，报告留给决策卡。
        ctx.set_progress(40, "正在生成收尾回应")
        reply = _close_with_remark(ctx, provider, session)
        ctx.check_canceled()
        _close_and_persist(db, session, reply)
        ctx.set_progress(100, "这一轮已收尾")
        ctx.set_result(_turn_result(session, feedback="", finished=True, needs_report=True))
        return

    ctx.set_progress(40, "正在生成下一题")
    question, feedback, done = _generate_turn(ctx, provider, session, index)
    ctx.check_canceled()

    # 自动档下限：`rounds_min` 之前忽略 done（提示词是建议不是约束），与接口层同一条兜底。
    early_close = session.rounds_min is not None and answered_rounds(session) < session.rounds_min
    context: dict[str, Any] = {"index": index, "rounds": session.rounds, "feedback": feedback}
    if done and not early_close:
        context["closing"] = True
    add_message(session, role="interviewer", content=question, context=context)
    db.commit()
    db.refresh(session)

    if done and early_close:
        logger.info(
            "面试官试图在第 %s 轮提前收尾（最早 %s 轮），已忽略 session=%s",
            answered_rounds(session),
            session.rounds_min,
            session.id,
        )
        done = False

    if done:
        ctx.set_progress(70, "正在生成收尾回应")
        reply = _close_with_remark(ctx, provider, session)
        ctx.check_canceled()
        _close_and_persist(db, session, reply)
        ctx.set_progress(100, "这一轮已收尾")
        ctx.set_result(_turn_result(session, feedback=feedback, finished=True, needs_report=True))
        return

    ctx.set_progress(100, "这一轮已完成")
    ctx.set_result(_turn_result(session, feedback=feedback, finished=False, needs_report=False))


# ===== #12 模拟面试的一轮问答 =====


def handle_interview_turn(ctx: Any) -> None:
    """把「提交一轮回答 → 面试官接话」整体放进服务端任务。

    payload: ``{"session_id": int, "content": str, "client_turn_id": str | None}``。
    结果：与 ``InterviewAnswerResult`` 同形（session / feedback / finished / needs_report），
    面试官那句回应**已经写进会话消息表**，切页回来读会话就能看到完整一轮。
    """
    payload = ctx.payload
    session_id = _int_field(payload, "session_id")
    if session_id is None:
        raise AiTaskHandlerError("缺少面试会话标识")
    content = _text(handler_payload_field(payload, "content"))
    if not content:
        raise AiTaskHandlerError("缺少这一轮的回答")
    client_turn_id = _text(handler_payload_field(payload, "client_turn_id")) or None

    db = ctx.session
    session = _session_or_error(db, session_id)
    if session.status != INTERVIEW_STATUS_ACTIVE:
        raise AiTaskHandlerError("这场面试已经结束")

    ctx.set_progress(5, "正在记录这一轮回答")
    answer_id: int | None = None
    try:
        answer = record_answer_for_turn(session, content, client_turn_id)
        db.commit()
        db.refresh(session)
        answer_id = int(answer.id)

        # 幂等回放：同一轮重复提交（这一轮早就答完）→ 直接交回已有的那条回应。
        if client_turn_id and turn_completed(session, answer):
            response = response_after(session, answer)
            context = (response.context or {}) if response is not None else {}
            finished, needs_report = _finished_flags(session)
            ctx.set_progress(100, "这一轮早已完成")
            ctx.set_result(
                _turn_result(
                    session,
                    feedback=str(context.get("feedback") or ""),
                    finished=finished,
                    needs_report=needs_report,
                )
            )
            return

        ctx.check_canceled()
        _run_turn(ctx, session, answered_rounds(session))
    except (AiTaskCanceled, asyncio.CancelledError, LLMError, AiTaskHandlerError):
        # 取消（含跨线程 CancelledError）与可预期失败都要把「没答完」落盘，再原样上抛：
        # 用户切页 / 点停止之后仍能看到这一轮可以重答。
        #
        # **只在回答真的写进去了之后才标**（`answer_id` 非空）：落库之前就失败时去标
        # "最后一条用户消息"，会把上一轮**已经答完**的回答改写掉。
        if answer_id is not None:
            _mark_interrupted(db, answer_id)
        raise


# ===== #13 面试复盘的「修改回答」=====


def handle_interview_revise(ctx: Any) -> None:
    """改掉刚提交的那条回答并重新生成这一轮（结果与 #12 同形）。

    payload: ``{"session_id": int, "message_id": int, "content": str}``。
    """
    payload = ctx.payload
    session_id = _int_field(payload, "session_id")
    message_id = _int_field(payload, "message_id")
    content = _text(handler_payload_field(payload, "content"))
    if session_id is None or message_id is None:
        raise AiTaskHandlerError("缺少面试会话或回答标识")
    if not content:
        raise AiTaskHandlerError("缺少修改后的回答")

    db = ctx.session
    session = _session_or_error(db, session_id)
    if session.status != INTERVIEW_STATUS_ACTIVE:
        raise AiTaskHandlerError("这场面试已经结束")

    ctx.set_progress(5, "正在保存修改后的回答")
    revised = False
    try:
        try:
            _answer, stale = revise_answer_for_turn(session, message_id, content)
        except AnswerNotReviseable as exc:
            raise AiTaskHandlerError(str(exc)) from exc
        # 作废这一轮旧的面试官回应：不删的话重新生成会写出第二条，同一轮出现两个问题。
        for item in stale:
            db.delete(item)
        db.commit()
        db.refresh(session)
        revised = True
        ctx.check_canceled()
        _run_turn(ctx, session, answered_rounds(session))
    except (AiTaskCanceled, asyncio.CancelledError, LLMError, AiTaskHandlerError):
        # 只有真的改过这一轮才标 interrupted：校验失败（不是最后一条）时不能动已有状态。
        if revised:
            _mark_interrupted(db, message_id)
        raise


# ===== #27 面试题目分析 =====


def _analysis_context(db: Session, payload: dict[str, Any]) -> str:
    """拼答题思路分析的上下文（岗位 JD + 简历正文 + 事实台账 + 用户补充）。

    与 ``api/interview_question_routes._prepare_analysis`` 同一口径、同样的标题，
    提示词不用为任务链路准备第二套。
    """
    parts: list[str] = []
    job_id = _int_field(payload, "job_id")
    if job_id is not None:
        job = db.get(Job, job_id)
        if job is not None:
            parts.append(
                f"## 目标岗位\n{build_job_prompt_text(job, MAX_JOB_CONTEXT_FOR_INTERVIEW)}"
            )
    resume_id = _int_field(payload, "resume_id")
    if resume_id is not None:
        record = resume_record_or_none(db, resume_id)
        if record is None:
            raise AiTaskHandlerError("简历记录不存在或已被删除")
        parts.append(
            "## 候选人简历\n" + document_text(document_io.document_for_record(db, record)[0])
        )
    elif _text(handler_payload_field(payload, "resume_text")):
        parts.append("## 候选人简历\n" + _text(handler_payload_field(payload, "resume_text")))
    claims_json = _claims_json(db)
    if claims_json:
        parts.append(f"## 事实台账\n{claims_json}")
    extra = _text(handler_payload_field(payload, "context"))
    if extra:
        parts.append(f"## 用户补充\n{extra}")
    return "\n\n".join(parts)


def handle_interview_question_analysis(ctx: Any) -> None:
    """分析一道真实问题的答题思路；结果随 ``result_ref`` 回填复盘面板的分析区。

    payload: ``{"question": str, "job_id"?: int, "resume_id"?: int, "resume_text"?: str,
    "context"?: str}``。结果：``{"analysis": InterviewAnalysisOut}``。
    """
    payload = ctx.payload
    question = _text(handler_payload_field(payload, "question"))
    if not question:
        raise AiTaskHandlerError("缺少要分析的面试问题")

    ctx.set_progress(15, "正在读取岗位与简历上下文")
    context = _analysis_context(ctx.session, payload)
    provider = _provider_or_error(ctx)

    ctx.check_canceled()
    ctx.set_progress(40, "正在分析答题思路")
    box: dict[str, Any] = {}
    try:

        async def run() -> None:
            box["out"] = await analyze_question(provider, question=question, context=context)

        ctx.drive(run())
    except LLMError as exc:
        raise AiTaskHandlerError(f"分析答题思路失败：{exc}") from exc

    analysis = box.get("out")
    if analysis is None:
        raise AiTaskHandlerError("模型没有返回答题思路")
    ctx.set_progress(100, "答题思路已生成")
    ctx.set_result({"analysis": _analysis_payload(analysis)})


def _analysis_payload(analysis: InterviewAnalysisOut) -> dict[str, Any]:
    """``InterviewAnalysisOut`` → 纯 JSON（``sendBeacon`` 与 sink 都能直接吃）。"""
    return json.loads(analysis.model_dump_json())


# ===== 注册（导入即生效，见 ai_task_registry._ensure_handlers_loaded） =====

register_ai_task_handler(AI_TASK_KIND_INTERVIEW_TURN, handle_interview_turn)
register_ai_task_handler(AI_TASK_KIND_INTERVIEW_REVISE, handle_interview_revise)
register_ai_task_handler(
    AI_TASK_KIND_INTERVIEW_QUESTION_ANALYSIS, handle_interview_question_analysis
)

__all__ = [
    "handle_interview_question_analysis",
    "handle_interview_revise",
    "handle_interview_turn",
]

# Q-10 #15/#28：深挖与转写的 handler 放在独立的兄弟模块（500 行预算），导入即注册。
from . import ai_task_handlers_drill, ai_task_handlers_transcribe  # noqa: E402,F401
