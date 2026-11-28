# SPDX-License-Identifier: Apache-2.0
"""#29 编排模板目录：`task_create` 的 kind 白名单**只有这一处来源**。

为什么收成一张表：kind 原先散在三处（工具声明的 ``enum``、工具描述里的长串提示词、
``task_tools._PLANNERS`` 的键）。加一个模板要改三处，漏一处就出现"模型选得到但建不出
来"或"建得出来但模型不知道"的裂缝。现在它是一份数据：

- ``TEMPLATES`` 是唯一来源：工具声明的 enum、工具描述文案都从它派生；
- 目录对模型**只暴露 kind + 一句话 + 预计模型调用次数**（外加参数形状，否则模型不
  知道 ``params`` 该填什么）。步骤计划仍归各自的 planner——目录里放步骤会诱导模型
  照着目录自造 agent 图，这不是我们要的能力；
- ``STEP_CONTRACTS`` 是**内部**契约：每一步模型必须返回哪些 JSON 字段、步骤产物
  （``output_ref``）必须命中哪组字段。它不写进工具描述——写死字段名是为了让"汇总步骤
  能解析"，不是给模型看的说明书；
- 提示词正文放在 ``app/prompts/tasks/``（子目录，不进 ``prompts/*.md`` 的完整性清单）；
  契约里的字段名与提示词里的字段名由守卫用例互相钉住，改一处漏一处会红。

方向约束：本模块只依赖标准库。任何 service import 都会让
``task_tools`` ↔ ``assistant_task_handler_*`` 绕成环。
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any

#: 一次任务能规划的条数上限（岗位导入与批量类任务共用，改这里就够）。
MAX_TASK_ITEMS = 200
#: 批量匹配 / 批量打招呼一次最多几个岗位（与 handler 侧 MAX_BATCH_JOBS 同一口径）。
MAX_JOB_BATCH = 50
#: 公司调研的参数上限：公司名是检索词，不是正文，不该很长。
MAX_RESEARCH_COMPANY_CHARS = 128
MAX_RESEARCH_FOCUS_CHARS = 200
#: 面试记录原文上限：复盘是"这一次面试"，不是把整本笔记塞进模型。
MAX_INTERVIEW_NOTES_CHARS = 6_000
#: 复盘标题（可选）上限。
MAX_INTERVIEW_TITLE_CHARS = 128

#: 模板提示词目录：放在 ``prompts/tasks/`` 而不是 ``prompts/`` 根下，
#: 因为这些是任务模板的内部指令，不是"随包发送的产品提示词"。
PROMPTS_DIR = Path(__file__).resolve().parent.parent / "prompts" / "tasks"


@dataclass(frozen=True)
class TaskTemplate:
    """模板目录项：模型能看到的全部信息（kind / 一句话 / 预计调用次数 / 参数形状）。"""

    kind: str
    #: 一句话：让模型判断"这个活该用哪个模板"。
    one_liner: str
    #: 参数形状（写进工具描述，否则模型不知道 params 该填什么）。
    params_hint: str
    #: 预计模型调用次数；``None`` = 随条数变化（批量模板按条数计，不在这里撒谎）。
    model_calls: int | None = None


TEMPLATES: tuple[TaskTemplate, ...] = (
    TaskTemplate(
        kind="resume_batch_edit",
        one_liner="批量改写某板块条目，留撤销点",
        params_hint="resume_id、instruction、section 必填",
    ),
    TaskTemplate(
        kind="resume_pipeline",
        one_liner="改简历默认：改写→核查→ATS→确认→写入",
        params_hint="resume_id、instruction，section/job_id/with_greeting 可选",
        model_calls=8,
    ),
    TaskTemplate(
        kind="panel_review",
        one_liner="HR/面试官/猎头三视角独立会诊再合并，只读",
        params_hint="resume_id、focus 可选",
        model_calls=3,
    ),
    TaskTemplate(
        kind="company_research",
        one_liner="多来源取证→带引用简报，存知识库",
        params_hint="company、job_id/focus 可选",
        model_calls=4,
    ),
    TaskTemplate(
        kind="interview_review",
        one_liner="解析记录→逐题评估→弱项→练习，存复盘历史",
        params_hint="notes（面试记录原文）、job_id/resume_id 可选",
        model_calls=4,
    ),
    TaskTemplate(
        kind="job_import",
        one_liner="从链接批量导入岗位，不投递",
        params_hint=f"url、limit 1–{MAX_TASK_ITEMS}",
    ),
    TaskTemplate(
        kind="match_batch",
        one_liner="批量匹配并给参考分，只读",
        params_hint=f"job_ids ≤{MAX_JOB_BATCH}",
    ),
    TaskTemplate(
        kind="greeting_batch",
        one_liner="批量生成打招呼语，不发送",
        params_hint=f"job_ids ≤{MAX_JOB_BATCH}、template 可选",
    ),
)

#: 白名单本体：工具声明的 enum 与 planner 注册表都必须与它逐项相等（守卫用例钉住）。
TEMPLATE_KINDS: tuple[str, ...] = tuple(item.kind for item in TEMPLATES)

_BY_KIND: dict[str, TaskTemplate] = {item.kind: item for item in TEMPLATES}


def template_for(kind: str | None) -> TaskTemplate | None:
    """按 kind 取目录项；未知 kind 返回 ``None``（调用方自己决定怎么报错）。"""
    return _BY_KIND.get(str(kind or "").strip())


def render_kind_hint() -> str:
    """把目录渲染成一句工具描述：kind（参数，成本）：一句话。

    措辞刻意写紧：这段进的是**每个回合都要发的**工具声明，字符数直接吃 prompt 预算
    （``tests/test_assistant_prompt_budget.py``）。信息不减：kind、参数形状、预计调用
    次数、一句话，四项都在；压缩的只有形容词。
    """
    lines: list[str] = []
    for item in TEMPLATES:
        cost = f"，{item.model_calls} 次" if item.model_calls else "，按条数"
        lines.append(f"{item.kind}（{item.params_hint}{cost}）：{item.one_liner}")
    return "可选类型与参数：" + "；".join(lines) + "。"


@dataclass(frozen=True)
class StepContract:
    """一步的输出契约（内部使用，不写进工具描述）。"""

    kind: str
    step: str
    #: 模型返回 JSON 必须带的字段名（空 = 这一步不调模型）。
    model_fields: tuple[str, ...] = ()
    #: ``output_ref`` 必须命中的字段组；命中任意一组即可（分支步骤有多种合法形态）。
    output_groups: tuple[tuple[str, ...], ...] = ()
    #: ``app/prompts/tasks/`` 下的提示词文件名；空 = 契约内联在 handler 里（#27 两个模板）。
    prompt: str = ""


STEP_CONTRACTS: tuple[StepContract, ...] = (
    # ---- resume_pipeline（#27 交付；契约内联在 handler，这里登记产物形状）----
    StepContract(
        kind="resume_pipeline",
        step="analyze_jd",
        output_groups=(("resume_id", "revision", "keywords", "targets"),),
    ),
    StepContract(
        kind="resume_pipeline",
        step="rewrite",
        output_groups=(("resume_id", "revision", "targets", "rewritten", "failed"),),
    ),
    StepContract(
        kind="resume_pipeline",
        step="fact_check",
        model_fields=("unsupported",),
        output_groups=(("checked", "unsupported"),),
    ),
    StepContract(
        kind="resume_pipeline",
        step="ats_check",
        output_groups=(("warnings", "keyword_coverage", "keywords", "items"),),
    ),
    StepContract(
        kind="resume_pipeline",
        step="approval",
        output_groups=(("resume_id", "revision", "count"),),
    ),
    StepContract(
        kind="resume_pipeline",
        step="apply",
        output_groups=(
            ("resume_id", "revision", "applied"),
            ("applied", "note"),
        ),
    ),
    StepContract(
        kind="resume_pipeline",
        step="greeting",
        output_groups=(("greeting",), ("skipped", "note")),
    ),
    # ---- panel_review（#27 交付）----
    StepContract(
        kind="panel_review",
        step="fan_out",
        model_fields=("score", "verdict", "strengths", "risks"),
        output_groups=(("roles", "missing", "digest_chars", "errors"),),
    ),
    StepContract(
        kind="panel_review",
        step="merge",
        output_groups=(("summary", "conflicts", "missing_roles", "errors"),),
    ),
    # ---- company_research（#29）----
    StepContract(
        kind="company_research",
        step="fan_out",
        model_fields=("angle", "claims"),
        output_groups=(("company", "angles", "claims", "dropped", "errors"),),
        prompt="company_research_fan_out.md",
    ),
    StepContract(
        kind="company_research",
        step="merge",
        model_fields=("verdict", "points"),
        output_groups=(("company", "knowledge_id", "sources", "points", "dropped", "verdict"),),
        prompt="company_research_merge.md",
    ),
    # ---- interview_review（#29）----
    StepContract(
        kind="interview_review",
        step="parse_notes",
        model_fields=("role_title", "questions"),
        output_groups=(("questions", "role_title"),),
        prompt="interview_review_parse.md",
    ),
    StepContract(
        kind="interview_review",
        step="evaluate",
        model_fields=("evaluations",),
        output_groups=(("evaluated", "dropped", "average"),),
        prompt="interview_review_evaluate.md",
    ),
    StepContract(
        kind="interview_review",
        step="weaknesses",
        model_fields=("weaknesses",),
        output_groups=(("themes", "dropped"),),
        prompt="interview_review_weaknesses.md",
    ),
    StepContract(
        kind="interview_review",
        step="next_practice",
        model_fields=("drills",),
        output_groups=(("record_id", "drills", "questions", "themes"),),
        prompt="interview_review_next_practice.md",
    ),
)

_CONTRACT_INDEX: dict[tuple[str, str], StepContract] = {
    (item.kind, item.step): item for item in STEP_CONTRACTS
}


def contract_of(kind: str, step: str) -> StepContract:
    """取一步的契约；没登记的步骤是开发期错误，显式抛 ``KeyError``（不静默放行）。"""
    return _CONTRACT_INDEX[(str(kind), str(step))]


def load_step_prompt(name: str) -> str:
    """读 ``prompts/tasks/`` 下的模板提示词（缺失时抛 FileNotFoundError，不返回空串）。"""
    if not name:
        raise ValueError("这一步没有配置提示词文件")
    return (PROMPTS_DIR / name).read_text(encoding="utf-8")


def missing_fields(payload: Any, fields: tuple[str, ...]) -> list[str]:
    """模型返回里缺哪些必填字段（``payload`` 不是对象时按"全缺"处理）。"""
    if not isinstance(payload, dict):
        return list(fields)
    return [name for name in fields if name not in payload]


def output_matches(contract: StepContract, output_ref: Any) -> bool:
    """``output_ref`` 是否命中契约里任意一组字段（分支步骤允许多种合法形态）。"""
    if not isinstance(output_ref, dict):
        return False
    if not contract.output_groups:
        return True
    return any(all(name in output_ref for name in group) for group in contract.output_groups)


__all__ = [
    "MAX_INTERVIEW_NOTES_CHARS",
    "MAX_INTERVIEW_TITLE_CHARS",
    "MAX_JOB_BATCH",
    "MAX_RESEARCH_COMPANY_CHARS",
    "MAX_RESEARCH_FOCUS_CHARS",
    "MAX_TASK_ITEMS",
    "PROMPTS_DIR",
    "STEP_CONTRACTS",
    "TEMPLATES",
    "TEMPLATE_KINDS",
    "StepContract",
    "TaskTemplate",
    "contract_of",
    "load_step_prompt",
    "missing_fields",
    "output_matches",
    "render_kind_hint",
    "template_for",
]
