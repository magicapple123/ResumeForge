# SPDX-License-Identifier: Apache-2.0
"""#27 的两个有界规划器：`resume_pipeline`（流水线）与 `panel_review`（并行会诊）。

有界是刻意的：模型只能从固定模板目录选 kind、填参数，不能自造 agent 图——改简历是
强依赖、共享同一上下文的任务，交接点越多可靠性按乘法衰减。成本（几次模型调用）在
规划期就算清楚，写进 `params.cost`，批准前给用户看见。
"""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from ._shared import int_argument
from .task_planner_base import (
    MAX_PIPELINE_TARGETS,
    MAX_TASK_MODEL_CALLS,
    TaskPlan,
    live_resume,
    require_live_jobs,
    text_argument,
    text_item_count,
)


def plan_resume_pipeline(db: Session, params: dict[str, Any]) -> TaskPlan:
    """流水线：JD 拆解 → 改写 → 事实核查 → ATS 检查 → 审批 → 落库（可选招呼语）。"""
    resume_id = int_argument(
        params, "resume_id", "resume_pipeline 需要提供 resume_id（可以先用 list_resumes 查）"
    )
    record = live_resume(db, resume_id)
    instruction = text_argument(
        params, "instruction", "resume_pipeline 需要提供改写要求", max_chars=500
    )
    section = str(params.get("section") or "").strip()
    count = text_item_count(db, record, section)
    if count == 0:
        raise ValueError("这份简历没有可改写的文本条目，不需要建任务")
    count = min(count, MAX_PIPELINE_TARGETS)
    job_id = params.get("job_id")
    if job_id:
        require_live_jobs(db, [int(job_id)])
    with_greeting = bool(params.get("with_greeting")) and bool(job_id)
    steps: list[tuple[str, str]] = [
        ("拆解岗位 JD，列出能力关键词（只读）", "analyze_jd"),
        (f"逐条改写 {count} 条内容（生成 diff，不写库）", "rewrite"),
        ("逐条事实核查：改写不得引入原文没有的事实", "fact_check"),
        ("ATS 检查：占位符、数字丢失与关键词覆盖", "ats_check"),
        ("等你确认逐条 diff（确认后才会写入）", "approval"),
        ("写入简历并留下撤销版本", "apply"),
    ]
    if with_greeting:
        steps.append(("按岗位生成一段招呼语（只给建议）", "greeting"))
    model_calls = count + 1 + (1 if with_greeting else 0)
    if model_calls > MAX_TASK_MODEL_CALLS:
        raise ValueError(
            f"这条流水线预计 {model_calls} 次模型调用，超过单任务上限 {MAX_TASK_MODEL_CALLS}"
        )
    return TaskPlan(
        kind="resume_pipeline",
        label="流水线改写",
        item_count=count,
        items_label=f"{count} 条文本",
        steps=tuple(steps),
        title=f"流水线改写《{record.title or resume_id}》的 {count} 条内容",
        goal=instruction,
        model_calls=model_calls,
        est_chars=count * 320,
    )


def plan_panel_review(db: Session, params: dict[str, Any]) -> TaskPlan:
    """并行会诊：HR / 面试官 / 猎头三路互不可见地评同一份简历，再合并分歧。"""
    resume_id = int_argument(
        params, "resume_id", "panel_review 需要提供 resume_id（可以先用 list_resumes 查）"
    )
    record = live_resume(db, resume_id)
    focus = str(params.get("focus") or "").strip()[:300]
    return TaskPlan(
        kind="panel_review",
        label="多视角会诊",
        item_count=3,
        items_label="3 个视角",
        steps=(
            ("三路独立评审：招聘方 / 面试官 / 猎头（互不可见）", "fan_out"),
            ("合并评分与分歧，标出缺失视角", "merge"),
        ),
        title=f"三视角会诊《{record.title or resume_id}》",
        goal=focus or "整体竞争力与风险",
        model_calls=3,
        est_chars=2_400,
    )


__all__ = ["plan_panel_review", "plan_resume_pipeline"]
