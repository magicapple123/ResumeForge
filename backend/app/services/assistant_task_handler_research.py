# SPDX-License-Identifier: Apache-2.0
"""#29 公司调研模板（company_research）：多来源取证 → 合并成带编号引用的简报。

为什么是"多来源 + 强制引用"而不是一段自由总结：调研的失败模式从来不是写不出来，而是
**写得像真的**——模型会把"行业常识"当成这家的财务事实。所以两步都要求可核对：

- ``fan_out``：三路（经营 / 招聘 / 口碑）各自独立取证，**每条 claim 必须带 citation**；
  没有来源的条目直接丢掉并计数（不静默保留，也不因为一句话丢掉整路）。
- ``merge``：每个结论必须指向取证阶段收集到的来源编号。编号不存在、或一个编号都不带，
  这条结论就作废；一条都作废就整步失败——**空报告比失败更有害**。

一路取证失败可以降级（结果里标出缺失视角），三路都没有可引用结论才算失败。

产物落在**知识库**（``company_research_store.save_research_entry``）：同一家公司的条目
原地更新，不会越跑越多；简报正文自身带 ``[n]`` 编号与「参考来源」清单，用户点进去就能
核对每条结论的出处。
"""

from __future__ import annotations

import asyncio
import json
import logging
from typing import Any

from sqlalchemy.orm import Session

from ..models.agent_task import AgentTask, AgentTaskStep
from . import assistant_task_handler_common as common
from .assistant_task_handler_common import StepResult, run_async, stage_of, task_params
from .assistant_task_handler_pipeline import _clip, _job_of, _json_payload
from .assistant_task_templates import (
    MAX_RESEARCH_COMPANY_CHARS,
    MAX_RESEARCH_FOCUS_CHARS,
    contract_of,
    load_step_prompt,
    missing_fields,
)
from .job import company_research_store

logger = logging.getLogger(__name__)

#: 三路取证的固定视角（顺序即展示顺序）。三路互不可见：看到别人的结论就会互相污染。
RESEARCH_ANGLES: tuple[tuple[str, str, str], ...] = (
    ("business", "经营与产品", "主营业务、产品线、收入结构、最近 12 个月的融资/裁员/产品发布"),
    ("hiring", "招聘与岗位", "在招岗位、团队方向、从 JD 能读出来的真实工作重心"),
    ("reputation", "口碑与风险", "员工评价、公开争议、诉讼、监管处罚、口径不一致的公开说法"),
)
#: 单路取证的超时（秒）：三路串行，总时长仍受这一档约束。
RESEARCH_TIMEOUT_S = 60.0
#: 每路最多保留几条：条数 × 路数 = 可预期的上下文规模。
MAX_CLAIMS_PER_ANGLE = 6
#: 合并阶段最多几条结论、几个风险、几个未知项。
MAX_MERGE_POINTS = 10
MAX_MERGE_ITEMS = 4
#: 来源清单上限：编号太多模型就会乱指，也不再有人核对。
MAX_SOURCES = 24
#: 单条事实/来源的保存长度（任务行与知识库都不是日志）。
MAX_CLAIM_CHARS = 240
MAX_POINT_CHARS = 160
MAX_VERDICT_CHARS = 120
#: 岗位 JD 送模型的上限：调研看的是"这份工作真实重心"，不需要整篇 JD。
MAX_JD_CHARS = 1_200
_CONFIDENCE_LEVELS = frozenset({"confirmed", "inferred", "unknown"})


def _tight(text: Any, limit: int) -> str:
    """压空白 + 截断：模型爱加换行与全角空格，存库前统一。"""
    return " ".join(str(text or "").split())[:limit]


def _job_context(db: Session, params: dict[str, Any]) -> tuple[int | None, str]:
    """可选岗位：返回 (job_id, 给模型看的 JD 片段)；没指定岗位就是 (None, "")。"""
    job = _job_of(db, params)
    if job is None:
        return None, ""
    jd = _clip(f"{job.description}\n{job.requirements}", MAX_JD_CHARS)
    header = f"岗位：{job.title}｜{job.company}"
    return int(job.id), f"{header}\n{jd}"


def _angle_message(
    company: str, angle: str, label: str, angle_focus: str, focus: str, jd: str
) -> str:
    lines = [
        f"公司：{company}",
        f"你的视角：{label}（key={angle}）",
        f"这一路要查清：{angle_focus}",
    ]
    if focus:
        lines.append(f"用户特别关心：{focus}")
    if jd:
        lines.append("<JD>")
        lines.append(jd)
        lines.append("</JD>")
        lines.append('JD 里的信息算一条来源，citation 写 "JD"。')
    return "\n".join(lines)


def _ask(provider: Any, prompt: str, message: str) -> Any:
    """一次取证/合并调用：system 用模板提示词，user 只放本次数据。"""
    messages = [
        {"role": "system", "content": prompt},
        {"role": "user", "content": message},
    ]
    return provider.chat(messages, thinking=False)


def _normalize_claims(payload: Any, angle: str) -> tuple[list[dict[str, Any]], int]:
    """把一路返回的 claims 收成可入库的形状；返回 (保留, 丢弃数)。

    丢弃是**有意的**：没有 citation 的条目进不了合并阶段——让"没来源的判断"在入口
    就出局，比留到合并里靠模型自律可靠。
    """
    raw = payload.get("claims") if isinstance(payload, dict) else None
    if not isinstance(raw, list):
        return [], 0
    kept: list[dict[str, Any]] = []
    dropped = 0
    for item in raw[: MAX_CLAIMS_PER_ANGLE * 2]:
        if not isinstance(item, dict):
            dropped += 1
            continue
        statement = _tight(item.get("statement"), MAX_CLAIM_CHARS)
        citation = _tight(item.get("citation"), MAX_CLAIM_CHARS)
        if not statement or not citation:
            dropped += 1
            continue
        level = _tight(item.get("confidence"), 16)
        kept.append(
            {
                "angle": angle,
                "statement": statement,
                "citation": citation,
                "confidence": level if level in _CONFIDENCE_LEVELS else "confirmed",
            }
        )
        if len(kept) >= MAX_CLAIMS_PER_ANGLE:
            break
    return kept, dropped


def fan_out_step(db: Session, task: AgentTask, _step: AgentTaskStep) -> StepResult:
    """三路独立取证：每路一次调用，单路失败降级并记录，三路都没料才失败。"""
    params = task_params(task)
    company = _tight(params.get("company"), MAX_RESEARCH_COMPANY_CHARS)
    if not company:
        raise ValueError("任务参数缺少公司名 company，无法调研")
    focus = _tight(params.get("focus"), MAX_RESEARCH_FOCUS_CHARS)
    job_id, jd = _job_context(db, params)
    provider = common.provider_for_task(db)
    if provider is None:
        return StepResult(False, error="尚未配置大模型，无法做公司调研")
    contract = contract_of("company_research", "fan_out")
    prompt = load_step_prompt(contract.prompt)

    claims: list[dict[str, Any]] = []
    errors: dict[str, str] = {}
    dropped = 0
    for angle, label, angle_focus in RESEARCH_ANGLES:
        message = _angle_message(company, angle, label, angle_focus, focus, jd)
        try:
            payload = _json_payload(
                run_async(asyncio.wait_for(_ask(provider, prompt, message), RESEARCH_TIMEOUT_S))
            )
        except Exception as exc:  # noqa: BLE001 - 单路失败降级，不拖垮另外两路
            logger.warning("调研 %s 路失败 company=%s：%s", angle, company, exc)
            errors[angle] = str(exc)[:120] or exc.__class__.__name__
            continue
        absent = missing_fields(payload, contract.model_fields)
        if absent:
            errors[angle] = f"返回缺少字段 {'/'.join(absent)}"
            continue
        got, lost = _normalize_claims(payload, angle)
        dropped += lost
        claims.extend(got)
        if not got:
            errors[angle] = "这一路没有给出带来源的结论"

    stage_of(int(task.id))["research"] = {
        "company": company,
        "job_id": job_id,
        "jd": jd,
        "claims": claims,
        "errors": errors,
    }
    if not claims:
        return StepResult(
            False,
            error=(
                "三路调研都没有给出带来源的结论（没有出处的判断不进简报）。"
                "请补齐公司全名或换一个关注点后重试"
            ),
        )
    return StepResult(
        True,
        {
            "company": company,
            "angles": len(RESEARCH_ANGLES) - len(errors),
            "claims": len(claims),
            "dropped": dropped,
            "errors": errors,
        },
    )


def _source_table(
    claims: list[dict[str, Any]], jd: str
) -> tuple[list[dict[str, str]], dict[str, int]]:
    """把 claim 的 citation 去重成编号来源表（``[1]`` 起）；JD 固定占 1 号。"""
    sources: list[dict[str, str]] = []
    index: dict[str, int] = {}
    if jd:
        index["JD"] = 1
        sources.append({"ref": "JD", "label": "岗位 JD（用户库里登记的岗位描述）"})
    for claim in claims:
        ref = str(claim.get("citation") or "")
        if not ref or ref in index:
            continue
        if len(sources) >= MAX_SOURCES:
            break
        index[ref] = len(sources) + 1
        sources.append({"ref": ref, "label": ref})
    return sources, index


def _audit_points(
    payload: Any, source_count: int
) -> tuple[list[dict[str, Any]], list[str], list[str], int]:
    """核对合并结果：编号必须存在，一编号都不带的结论丢弃；返回 (结论, 风险, 未知, 丢弃数)。"""
    if not isinstance(payload, dict):
        return [], [], [], 0
    raw = payload.get("points")
    points: list[dict[str, Any]] = []
    dropped = 0
    for item in raw if isinstance(raw, list) else []:
        if len(points) >= MAX_MERGE_POINTS:
            break
        if not isinstance(item, dict):
            dropped += 1
            continue
        text = _tight(item.get("point"), MAX_POINT_CHARS)
        numbers: list[int] = []
        for value in item.get("citations") or []:
            try:
                number = int(value)
            except (TypeError, ValueError):
                continue
            if 1 <= number <= source_count and number not in numbers:
                numbers.append(number)
        if not text or not numbers:
            dropped += 1
            continue
        points.append({"point": text, "citations": numbers})
    risks = [_tight(item, MAX_POINT_CHARS) for item in (payload.get("risks") or [])]
    unknowns = [_tight(item, MAX_POINT_CHARS) for item in (payload.get("unknowns") or [])]
    return (
        points,
        [item for item in risks if item][:MAX_MERGE_ITEMS],
        [item for item in unknowns if item][:MAX_MERGE_ITEMS],
        dropped,
    )


def _build_markdown(
    verdict: str,
    points: list[dict[str, Any]],
    risks: list[str],
    unknowns: list[str],
    sources: list[dict[str, str]],
) -> str:
    """简报正文：首行是结论（知识库条目的 reason 取第一段），正文每句带 ``[n]``。"""
    lines: list[str] = [verdict, "", "## 调研结论"]
    for item in points:
        marks = "".join(f"[{number}]" for number in item["citations"])
        lines.append(f"- {item['point']} {marks}")
    if risks:
        lines += ["", "## 风险与提示"] + [f"- {item}" for item in risks]
    if unknowns:
        lines += ["", "## 没查到的"] + [f"- {item}" for item in unknowns]
    lines += ["", "## 参考来源"]
    lines += [f"{number}. {source['label']}" for number, source in enumerate(sources, start=1)]
    return "\n".join(lines)


def merge_step(db: Session, task: AgentTask, _step: AgentTaskStep) -> StepResult:
    """合并成带编号引用的简报并落进知识库；结论一条都引不出处就失败。"""
    stage: dict[str, Any] = stage_of(int(task.id)).get("research") or {}
    claims: list[dict[str, Any]] = list(stage.get("claims") or [])
    if not claims:
        return StepResult(False, error="调研结果已丢失（服务可能重启过），请重新开始这个任务")
    company = str(stage.get("company") or "")
    sources, index = _source_table(claims, str(stage.get("jd") or ""))
    provider = common.provider_for_task(db)
    if provider is None:
        return StepResult(False, error="尚未配置大模型，无法合并调研结论")
    contract = contract_of("company_research", "merge")
    prompt = load_step_prompt(contract.prompt)

    table = [
        {
            "source": index[str(claim["citation"])],
            "angle": claim["angle"],
            "statement": claim["statement"],
        }
        for claim in claims
        if str(claim.get("citation") or "") in index
    ]
    message = "\n".join(
        [
            f"公司：{company}",
            f"来源清单（共 {len(sources)} 条）：",
            json.dumps(
                [{"number": number, "ref": item["ref"]} for number, item in enumerate(sources, 1)],
                ensure_ascii=False,
            ),
            "待合并的事实条目（source 即引用编号）：",
            json.dumps(table, ensure_ascii=False),
        ]
    )
    try:
        payload = _json_payload(
            run_async(asyncio.wait_for(_ask(provider, prompt, message), RESEARCH_TIMEOUT_S))
        )
    except ValueError as exc:
        return StepResult(False, error=f"合并结果不是合法 JSON：{exc}")
    except Exception as exc:  # noqa: BLE001 - 超时/网络失败要给出可读失败
        logger.warning("调研合并失败 company=%s：%s", company, exc)
        return StepResult(False, error=f"合并调研结论失败：{str(exc)[:200]}")
    absent = missing_fields(payload, contract.model_fields)
    if absent:
        return StepResult(
            False, error=f"合并结果缺少字段 {'/'.join(absent)}，已停止（不存半份简报）"
        )

    points, risks, unknowns, dropped = _audit_points(payload, len(sources))
    if not points:
        return StepResult(
            False,
            error=(
                "合并后的结论一条都没能对上来源编号（没有出处的结论不进简报），请重试或换一个关注点"
            ),
        )
    verdict = _tight(payload.get("verdict"), MAX_VERDICT_CHARS) or points[0]["point"]
    markdown = _build_markdown(verdict, points, risks, unknowns, sources)
    entry = company_research_store.save_research_entry(
        db,
        {"company": company, "brief": {"status": "ok", "markdown": markdown}},
        job_id=stage.get("job_id") or None,
    )
    if entry is None:
        raise ValueError("调研简报没能存进知识库（公司名为空或正文为空），已放弃保存")
    return StepResult(
        True,
        {
            "company": company,
            "knowledge_id": int(entry.id),
            "sources": len(sources),
            "points": len(points),
            "dropped": dropped,
            "verdict": verdict,
        },
    )


COMPANY_RESEARCH_HANDLERS = {
    ("company_research", "fan_out"): fan_out_step,
    ("company_research", "merge"): merge_step,
}

__all__ = [
    "COMPANY_RESEARCH_HANDLERS",
    "MAX_CLAIMS_PER_ANGLE",
    "MAX_SOURCES",
    "RESEARCH_ANGLES",
    "RESEARCH_TIMEOUT_S",
    "fan_out_step",
    "merge_step",
]
