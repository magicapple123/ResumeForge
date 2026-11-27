# SPDX-License-Identifier: Apache-2.0
"""#27 并行会诊：HR / 面试官 / 猎头三路**互不可见**地评同一份简历，再合并分歧。

为什么是"会诊"而不是"多 agent 协商"：独立视角能提供单模型看不到的分歧（HR 看匹配、
面试官看深度、猎头看市场定位），而协商会让三路互相污染结论。三路各自一个 provider
实例——usage/budget 是实例字段，复用会串账；单路失败降级并标注缺失视角，两路以上
失败才判任务失败（空报告比失败更有害）。
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from sqlalchemy.orm import Session

from ..models.agent_task import AgentTask, AgentTaskStep
from . import assistant_task_handler_common as common
from .assistant_task_handler_common import (
    StepResult,
    require_live_resume,
    run_async,
    stage_of,
    task_params,
)
from .assistant_task_handler_pipeline import _clip, _json_payload, document_text
from .resume import document_io

logger = logging.getLogger(__name__)

#: 会诊三路的固定视角（顺序即展示顺序）。
PANEL_ROLES: tuple[tuple[str, str], ...] = (
    ("hr", "招聘方 HR"),
    ("interviewer", "技术面试官"),
    ("headhunter", "猎头顾问"),
)
#: 单路会诊的超时（秒）；三路并行，总时长仍受这一档约束。
PANEL_TIMEOUT_S = 60.0
#: 至少几路成功才算会诊有效：一路失败可以降级并标注，两路以上失败就不是会诊了。
PANEL_MIN_OK = 2


async def _panel_one(provider: Any, role_label: str, digest: str, focus: str) -> dict[str, Any]:
    messages = [
        {
            "role": "system",
            "content": (
                f"你是{role_label}，独立评审这份简历。不要参考其他视角，也不要改写原文。"
                "只输出 JSON："
                '{"score":0-100,"verdict":"一句话结论","strengths":["…"],"risks":["…"]}'
            ),
        },
        {"role": "user", "content": f"关注点：{focus or '整体竞争力'}\n\n简历：\n{digest}"},
    ]
    payload = _json_payload(await provider.chat(messages, thinking=False))
    if not isinstance(payload, dict):
        raise ValueError("会诊结果不是 JSON 对象")
    score = int(payload.get("score") or 0)
    return {
        "score": max(0, min(100, score)),
        "verdict": str(payload.get("verdict") or "")[:200],
        "strengths": [str(item)[:120] for item in (payload.get("strengths") or [])][:6],
        "risks": [str(item)[:120] for item in (payload.get("risks") or [])][:6],
    }


def fan_out_step(db: Session, task: AgentTask, _step: AgentTaskStep) -> StepResult:
    params = task_params(task)
    record = require_live_resume(db, params)
    document, _report = document_io.document_for_record(db, record)
    digest = _clip(document_text(document), 6_000)
    focus = str(params.get("focus") or "").strip()[:300]
    providers = [common.provider_for_task(db) for _role, _label in PANEL_ROLES]
    if any(provider is None for provider in providers):
        return StepResult(False, error="尚未配置大模型，无法做多视角会诊")
    results: dict[str, Any] = {}
    errors: dict[str, str] = {}
    for (role, label), provider in zip(PANEL_ROLES, providers, strict=True):
        try:
            outcome = run_async(
                asyncio.wait_for(_panel_one(provider, label, digest, focus), PANEL_TIMEOUT_S)
            )
            results[role] = outcome
        except Exception as exc:  # noqa: BLE001 - 单路失败降级，不拖垮另外两路
            logger.warning("会诊 %s 路失败：%s", role, exc)
            errors[role] = str(exc)[:120] or exc.__class__.__name__
    stage_of(int(task.id))["panel"] = {
        "results": results,
        "errors": errors,
        "digest_chars": len(digest),
    }
    if len(results) < PANEL_MIN_OK:
        return StepResult(
            False,
            error=(
                f"会诊失败：{len(PANEL_ROLES)} 路里只有 {len(results)} 路给出结论"
                f"（至少需要 {PANEL_MIN_OK} 路）"
            ),
        )
    missing = [role for role, _label in PANEL_ROLES if role not in results]
    return StepResult(
        True,
        {
            "roles": len(results),
            "missing": missing,
            "digest_chars": len(digest),
            "errors": errors,
        },
    )


def merge_step(db: Session, task: AgentTask, _step: AgentTaskStep) -> StepResult:
    stage = stage_of(int(task.id)).get("panel") or {}
    results: dict[str, Any] = stage.get("results") or {}
    if not results:
        return StepResult(False, error="会诊结果已丢失（服务可能重启过），请重新开始")
    labels = dict(PANEL_ROLES)
    scores = [int(item.get("score") or 0) for item in results.values()]
    average = round(sum(scores) / len(scores), 1)
    conflicts: list[dict[str, Any]] = []
    for left in results:
        for right in results:
            if left >= right:
                continue
            gap = abs(int(results[left]["score"]) - int(results[right]["score"]))
            if gap >= 20:
                conflicts.append(
                    {
                        "topic": (
                            f"{labels[left]} {results[left]['score']} 分 vs "
                            f"{labels[right]} {results[right]['score']} 分"
                        ),
                        "detail": "两个视角对该简历的总体评价相差 20 分以上，建议看双方的风险条目。",
                    }
                )
    missing = [labels[role] for role in labels if role not in results]
    return StepResult(
        True,
        {
            "summary": {"average_score": average, "roles": len(results), "scores": scores},
            "conflicts": conflicts,
            "missing_roles": missing,
            "errors": stage.get("errors") or {},
        },
    )


PANEL_HANDLERS = {
    ("panel_review", "fan_out"): fan_out_step,
    ("panel_review", "merge"): merge_step,
}

__all__ = ["PANEL_HANDLERS", "PANEL_MIN_OK", "PANEL_ROLES", "PANEL_TIMEOUT_S"]
