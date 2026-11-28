# SPDX-License-Identifier: Apache-2.0
"""#29 两个新模板的有界规划器：`company_research`（公司调研）与 `interview_review`（面试复盘）。

与 #27 的流水线/会诊规划器同一套风格：模型只能从模板目录里选 kind、填参数，**步骤计划
由代码定**（不能自造 agent 图）；成本在规划期就算清楚写进 ``TaskPlan.model_calls``，
提案卡上批准前就能看见"这一次要花几次模型调用"。

这两个模板的条数在规划期**无法**从库里核对（调研没有条数，复盘的问题数要等第一步解析），
所以 ``item_count`` 如实写成"3 个视角 / 1 份记录"，不编一个看起来很准的数字。
"""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from ..assistant_task_templates import (
    MAX_INTERVIEW_NOTES_CHARS,
    MAX_RESEARCH_COMPANY_CHARS,
    MAX_RESEARCH_FOCUS_CHARS,
)
from ._shared import int_argument
from .task_planner_base import MAX_TASK_MODEL_CALLS, TaskPlan, require_live_jobs, text_argument

#: 公司调研的模型调用次数：三路取证 + 一次合并（固定，不随参数变化）。
RESEARCH_MODEL_CALLS = 4
#: 面试复盘的模型调用次数：解析 + 逐题评估 + 弱项 + 练习（每题只评一次，不按题数线性膨胀）。
INTERVIEW_MODEL_CALLS = 4
#: 面试记录下限（与 handler 的 MIN_NOTES_CHARS 同一口径：不到这个长度复盘不出东西）。
MIN_INTERVIEW_NOTES_CHARS = 40


def _check_budget(kind: str, model_calls: int) -> None:
    """超出单任务成本上限就在规划期拒绝（不批准一个跑不完的任务）。"""
    if model_calls > MAX_TASK_MODEL_CALLS:
        raise ValueError(
            f"{kind} 预计 {model_calls} 次模型调用，超过单任务上限 {MAX_TASK_MODEL_CALLS}"
        )


def plan_company_research(db: Session, params: dict[str, Any]) -> TaskPlan:
    """公司调研：三路取证（经营 / 招聘 / 口碑）→ 合并成带引用简报并存入知识库。"""
    company = text_argument(
        params,
        "company",
        "company_research 需要提供公司名（可以是用户说的简称，但要能查到这家公司）",
        max_chars=MAX_RESEARCH_COMPANY_CHARS,
    )
    focus = str(params.get("focus") or "").strip()[:MAX_RESEARCH_FOCUS_CHARS]
    job_id = params.get("job_id")
    if job_id:
        require_live_jobs(db, [int(job_id)])
    _check_budget("company_research", RESEARCH_MODEL_CALLS)
    return TaskPlan(
        kind="company_research",
        label="公司调研",
        item_count=3,
        items_label="3 个调研视角",
        steps=(
            ("三路并行取证：经营 / 招聘 / 口碑（互不可见）", "fan_out"),
            ("合并成带编号引用的简报并存入知识库", "merge"),
        ),
        title=f"调研《{company}》并写一份带引用的简报",
        goal=focus or "这家公司值不值得投，以及面试时该问什么",
        model_calls=RESEARCH_MODEL_CALLS,
        est_chars=2_400,
    )


def plan_interview_review(db: Session, params: dict[str, Any]) -> TaskPlan:
    """面试复盘：记录解析 → 逐题评估 → 弱项 → 下一步练习（并保存复盘历史）。"""
    notes = text_argument(
        params,
        "notes",
        "interview_review 需要提供面试记录原文（被问了什么、你怎么答的）",
        max_chars=MAX_INTERVIEW_NOTES_CHARS,
    )
    if len(notes) < MIN_INTERVIEW_NOTES_CHARS:
        raise ValueError(
            f"面试记录太短（少于 {MIN_INTERVIEW_NOTES_CHARS} 字），"
            "先把被问到的问题和你的回答记下来再复盘"
        )
    job_id = params.get("job_id")
    if job_id:
        require_live_jobs(db, [int(job_id)])
    resume_id = params.get("resume_id")
    if resume_id:
        int_argument(params, "resume_id", "interview_review 的 resume_id 非法")
    _check_budget("interview_review", INTERVIEW_MODEL_CALLS)
    return TaskPlan(
        kind="interview_review",
        label="面试复盘",
        item_count=1,
        items_label="1 份面试记录（问题数在第 1 步解析）",
        steps=(
            ("解析面试记录，拆出带编号的问题清单", "parse_notes"),
            ("逐题评估：得分、亮点、缺失要素（每题引用你的原话）", "evaluate"),
            ("归纳弱项主题（每个主题指出对应的题号）", "weaknesses"),
            ("生成下一步练习计划，并把这次复盘存进复盘历史", "next_practice"),
        ),
        title="复盘这次面试：" + notes[:24] + ("…" if len(notes) > 24 else ""),
        goal="找出这次面试真正的短板，并给出下次能照着练的计划",
        model_calls=INTERVIEW_MODEL_CALLS,
        est_chars=1_800,
    )


__all__ = [
    "INTERVIEW_MODEL_CALLS",
    "MIN_INTERVIEW_NOTES_CHARS",
    "RESEARCH_MODEL_CALLS",
    "plan_company_research",
    "plan_interview_review",
]
