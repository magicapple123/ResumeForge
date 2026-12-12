# SPDX-License-Identifier: Apache-2.0
"""Q-10 #15：按事实台账深挖（``AI_TASK_KIND_DRILL_ANSWER``）的任务 handler。

为什么单开一个文件：``ai_task_handlers_interview.py`` 已贴着 500 行预算
（``test_file_size_budget`` 是硬闸门）。本模块由它 **导入即注册**，对执行器与 API 层
完全等价（``ai_task_registry`` 只按 kind 查表，不关心 handler 住在哪个文件）。

为什么这一轮要任务化：深挖一轮背后是**两次模型调用**（先判定、再出下一题或复盘），
整段十几秒。上一版是纯 POST：用户切页 / 关掉页面，请求被 abort，这一答的判定虽然已经
写库，但"下一题"永远不生成——会话卡在"生成中"，只能提前结束。任务化之后整条链路活在
服务端，跑完把 ``result_ref`` 交回，切页回来照样接上。

**追问循环本来就在服务端**：一次 ``POST /drill/{id}/answer`` 内部完成「判定 → 这道题
要不要继续追问 → 继续问就把契约写回原题 / 问完就开下一题 / 全部问完就出复盘」，前端
只发一次请求、收一个结果。所以任务化**不需要**把任何循环从前端搬过来，只需把这一段
编排原样搬进 handler，并在每个模型调用之前 ``ctx.check_canceled()``。
"""

from __future__ import annotations

import json
import logging
from typing import Any

from ..models.ai_task import AI_TASK_KIND_DRILL_ANSWER
from ..models.drill import FEEDBACK_IMMEDIATE
from ..services.drill import ai_task_units as units
from ..services.drill import parse_review, parse_verdict
from ..services.llm.base import BaseLLMProvider, LLMError
from .ai_task_registry import AiTaskHandlerError, handler_payload_field, register_ai_task_handler

logger = logging.getLogger(__name__)


def _text(value: Any) -> str:
    return str(value or "").strip()


def _int_field(payload: dict[str, Any], key: str) -> int | None:
    raw = handler_payload_field(payload, key)
    try:
        value = int(raw)
    except (TypeError, ValueError):
        return None
    return value if value > 0 else None


def _chat(ctx: Any, provider: BaseLLMProvider, messages: list[dict[str, Any]]) -> str:
    """驱动一次模型调用（``ctx.drive``：取消能跨线程打断挂起的 socket read）。"""
    box: dict[str, Any] = {}

    async def run() -> None:
        box["raw"] = await provider.chat(messages, thinking=False)

    ctx.drive(run())
    raw = _text(box.get("raw"))
    if not raw:
        raise LLMError("模型没有返回内容")
    return raw


def _persist_review(ctx: Any, provider: BaseLLMProvider, session_id: int, prompt: Any) -> Any:
    """出复盘并落库：模型/解析失败退回 worker 里预先算好的本地汇总（已有判定都在）。"""
    try:
        review = parse_review(_chat(ctx, provider, prompt.messages))
    except LLMError as exc:
        logger.warning("深挖复盘生成失败，改用本地汇总 session=%s：%s", session_id, exc)
        review = prompt.fallback
    except Exception:  # noqa: BLE001 - 外部模型异常不能把整场深挖变成失败
        logger.exception("深挖复盘生成发生内部错误 session=%s", session_id)
        review = prompt.fallback
    return units.persist_review(session_id, review)


def handle_drill_answer(ctx: Any) -> None:
    """回答当前这一问：按已锁定的契约判定，然后要么追问，要么问下一题，要么出复盘。

    payload: ``{"session_id": int, "answer": str}``（与 ``DrillAnswerRequest`` 同名）。
    结果与 ``DrillAnswerResult`` 同形：status / evidence_found / missing / contradictions /
    feedback / finished / session。
    """
    payload = ctx.payload
    session_id = _int_field(payload, "session_id")
    if session_id is None:
        raise AiTaskHandlerError("缺少深挖会话标识")
    answer = _text(handler_payload_field(payload, "answer"))
    if not answer:
        raise AiTaskHandlerError("请先写下你的回答")

    ctx.set_progress(5, "正在读取评分契约")
    prep = units.prepare_answer(ctx.session, session_id)
    judge = units.load_judge_prompt(session_id, prep.contract_id, answer)
    ctx.check_canceled()

    ctx.set_progress(25, "正在按契约判定这一答")
    verdict = parse_verdict(
        _chat(ctx, prep.provider, judge.messages),
        previous_status=judge.previous_status,
    )
    ctx.check_canceled()

    ctx.set_progress(55, "正在写回判定")
    step = units.apply_answer(session_id, prep.contract_id, verdict, answer)
    finished = step.finished
    note = ""

    if isinstance(step.outcome, units.NextPlan):
        # 这一点是 #15 的关键：下一题也在这条任务里生成，用户切页不会断在"契约空窗"。
        ctx.check_canceled()
        ctx.set_progress(75, "正在生成下一题")
        try:
            session_out = units.open_next_contract(
                session_id,
                step.outcome.claim_id,
                _chat(ctx, prep.provider, step.outcome.messages),
            )
        except LLMError as exc:
            note = str(exc) or "模型没有返回有效的契约"
            logger.warning("生成下一题的契约失败，提前收尾 session=%s：%s", session_id, exc)
        except AiTaskHandlerError:
            raise
        except Exception:  # noqa: BLE001 - 同上：开不出下一题就收尾，不把这场作废
            note = "内部错误"
            logger.exception("生成下一题的契约发生内部错误 session=%s", session_id)
        if note:
            # 下一题开不出来：已有的判定都在，收尾出复盘（与接口层同一条降级）。
            ctx.check_canceled()
            ctx.set_progress(85, "正在生成复盘")
            outcome = units.close_after_plan_error(session_id)
            session_out = (
                _persist_review(ctx, prep.provider, session_id, outcome)
                if isinstance(outcome, units.ReviewPrompt)
                else outcome
            )
            finished = True
    elif isinstance(step.outcome, units.ReviewPrompt):
        ctx.check_canceled()
        ctx.set_progress(85, "正在生成复盘")
        session_out = _persist_review(ctx, prep.provider, session_id, step.outcome)
        finished = True
    else:
        session_out = step.outcome

    feedback = verdict.feedback if prep.feedback_policy == FEEDBACK_IMMEDIATE else ""
    if note:
        reason = f"（下一题生成失败，已提前收尾：{note}）"
        feedback = f"{feedback} {reason}".strip() if feedback else reason

    ctx.set_progress(100, "这一轮已完成")
    ctx.set_result(
        {
            "status": verdict.status,
            "evidence_found": list(verdict.evidence_found),
            "missing": list(verdict.missing),
            "contradictions": list(verdict.contradictions),
            "feedback": feedback,
            "finished": finished,
            "session": json.loads(session_out.model_dump_json()),
        }
    )


register_ai_task_handler(AI_TASK_KIND_DRILL_ANSWER, handle_drill_answer)

__all__ = ["handle_drill_answer"]
