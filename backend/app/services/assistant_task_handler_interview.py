# SPDX-License-Identifier: Apache-2.0
"""#29 面试复盘模板（interview_review）：记录解析 → 逐题评估 → 弱项 → 下一步练习。

为什么把"复盘"拆成四步而不是一次问完：一次问完必然得到一个笼统的段落式总结（"整体
尚可，建议多练表达"），既不可核对也不可执行。四步各自有写死的输出契约：

1. ``parse_notes``：把用户的乱记录拆成带 id 的问题清单（后面三步都靠这个 id 引用）；
2. ``evaluate``：逐题打分，**每题必须逐字引用用户原话**（``quote``）——没有原话就没有
   依据，这类条目直接丢掉；一条都留不下就整步失败；
3. ``weaknesses``：把短板收敛成主题，每个主题必须指得出题号（``evidence``）；
4. ``next_practice``：把主题变成可验证的练习，并**保存这次复盘**
   （``interview_history.create_review``，与「复盘历史」同一个落点，可在回收站删）。

保存是加性写入（新建一条复盘历史、进回收站即可），不需要写前审批；它也不改简历，
所以这个模板全程不碰简历文档。
"""

from __future__ import annotations

import asyncio
import json
import logging
from typing import Any

from sqlalchemy.orm import Session

from ..models.agent_task import AgentTask, AgentTaskStep
from ..schemas.interview_history import InterviewReviewRecordCreate
from . import assistant_task_handler_common as common
from .assistant_task_handler_common import StepResult, run_async, stage_of, task_params
from .assistant_task_handler_pipeline import _job_of, _json_payload
from .assistant_task_templates import (
    MAX_INTERVIEW_NOTES_CHARS,
    MAX_INTERVIEW_TITLE_CHARS,
    contract_of,
    load_step_prompt,
    missing_fields,
)
from .interview import interview_history

logger = logging.getLogger(__name__)

#: 一次复盘最多几道题：题数 × 评估成本 = 可预期的时长；再多也不该塞进一个任务。
MAX_QUESTIONS = 12
#: 最多几个弱项主题、几条练习。
MAX_THEMES = 5
MAX_DRILLS = 5
#: 记录原文下限：少于这个字数通常只有"面了 A 公司"这种一句话，复盘不出东西。
MIN_NOTES_CHARS = 40
#: 单次调用超时（秒）。
STEP_TIMEOUT_S = 90.0
#: 各字段保存上限（任务行与复盘历史都不是日志）。
MAX_QUESTION_CHARS = 200
MAX_THEME_CHARS = 60
MAX_TEXT_CHARS = 200
MAX_QUOTE_CHARS = 160
MAX_EVIDENCE = 6
_QUESTION_KINDS = frozenset({"technical", "behavioral", "project", "closing", "other"})


def _tight(text: Any, limit: int) -> str:
    """压空白 + 截断：用户记录里换行很多，存库前统一。"""
    return " ".join(str(text or "").split())[:limit]


def _stage(task: AgentTask) -> dict[str, Any]:
    return stage_of(int(task.id)).setdefault("interview", {})


def _ask(provider: Any, prompt: str, message: str) -> Any:
    messages = [
        {"role": "system", "content": prompt},
        {"role": "user", "content": message},
    ]
    return provider.chat(messages, thinking=False)


def _payload_of(
    db: Session, task: AgentTask, step: str, message: str
) -> tuple[Any, StepResult | None]:
    """统一的一次调用：取 provider → 读提示词 → 调用 → 解析 JSON。

    返回 ``(payload, 失败结果)``：失败时 payload 为 None，调用方直接 ``return failure``，
    这样四处调用点的错误文案与超时处理只有一份。
    """
    provider = common.provider_for_task(db)
    if provider is None:
        return None, StepResult(False, error="尚未配置大模型，无法做面试复盘")
    contract = contract_of("interview_review", step)
    prompt = load_step_prompt(contract.prompt)
    try:
        payload = _json_payload(
            run_async(asyncio.wait_for(_ask(provider, prompt, message), STEP_TIMEOUT_S))
        )
    except ValueError as exc:
        return None, StepResult(False, error=f"第「{step}」步返回的不是合法 JSON：{exc}")
    except Exception as exc:  # noqa: BLE001 - 超时/网络失败要给可读失败，不让执行器崩
        logger.warning("面试复盘 %s 步调用失败 task_id=%s：%s", step, task.id, exc)
        return None, StepResult(False, error=f"第「{step}」步调用失败：{str(exc)[:200]}")
    absent = missing_fields(payload, contract.model_fields)
    if absent:
        return None, StepResult(
            False, error=f"第「{step}」步返回缺少字段 {'/'.join(absent)}，已停止"
        )
    return payload, None


def _normalize_questions(raw: Any) -> list[dict[str, str]]:
    """把模型给的问题清单收成 ``[{"id","text","kind"}]``：去重、补 id、丢掉空题。"""
    if not isinstance(raw, list):
        return []
    questions: list[dict[str, str]] = []
    seen: set[str] = set()
    for item in raw:
        if len(questions) >= MAX_QUESTIONS:
            break
        text = ""
        kind = "other"
        if isinstance(item, dict):
            text = _tight(item.get("text"), MAX_QUESTION_CHARS)
            kind = _tight(item.get("kind"), 16) or "other"
        elif isinstance(item, str):
            text = _tight(item, MAX_QUESTION_CHARS)
        if not text or text in seen:
            continue
        seen.add(text)
        questions.append(
            {
                "id": f"q{len(questions) + 1}",
                "text": text,
                "kind": kind if kind in _QUESTION_KINDS else "other",
            }
        )
    return questions


def parse_notes_step(db: Session, task: AgentTask, _step: AgentTaskStep) -> StepResult:
    """第一步：把用户贴进来的面试记录拆成带 id 的问题清单。"""
    params = task_params(task)
    notes = _tight(params.get("notes"), MAX_INTERVIEW_NOTES_CHARS)
    if len(notes) < MIN_NOTES_CHARS:
        raise ValueError(
            f"面试记录太短（少于 {MIN_NOTES_CHARS} 字），先把被问到的问题和你的回答记下来再复盘"
        )
    job = _job_of(db, params)
    header = f"面试岗位：{job.title}｜{job.company}" if job else "面试岗位：（用户没有指定）"
    message = "\n".join([header, "<NOTES>", notes, "</NOTES>"])
    payload, failure = _payload_of(db, task, "parse_notes", message)
    if failure is not None:
        return failure
    questions = _normalize_questions(payload.get("questions"))
    if not questions:
        return StepResult(
            False,
            error="从这份面试记录里解析不出任何问题（没有题目就没法逐题复盘），请补一句被问了什么",
        )
    role_title = _tight(payload.get("role_title"), MAX_INTERVIEW_TITLE_CHARS)
    _stage(task)["questions"] = questions
    _stage(task)["notes"] = notes
    _stage(task)["role_title"] = role_title
    return StepResult(True, {"questions": len(questions), "role_title": role_title})


def evaluate_step(db: Session, task: AgentTask, _step: AgentTaskStep) -> StepResult:
    """第二步：逐题评估；没有引用原话的评估丢掉，一条都留不下就失败。"""
    stage = _stage(task)
    questions: list[dict[str, str]] = list(stage.get("questions") or [])
    if not questions:
        return StepResult(False, error="问题清单已丢失（服务可能重启过），请重新开始这个任务")
    message = "\n".join(
        [
            "<QUESTIONS>",
            json.dumps(questions, ensure_ascii=False),
            "</QUESTIONS>",
            "<NOTES>",
            str(stage.get("notes") or ""),
            "</NOTES>",
        ]
    )
    payload, failure = _payload_of(db, task, "evaluate", message)
    if failure is not None:
        return failure
    known = {item["id"] for item in questions}
    evaluations: list[dict[str, Any]] = []
    dropped = 0
    raw = payload.get("evaluations")
    for item in raw if isinstance(raw, list) else []:
        if not isinstance(item, dict):
            dropped += 1
            continue
        question_id = _tight(item.get("question_id"), 16)
        quote = _tight(item.get("quote"), MAX_QUOTE_CHARS)
        if question_id not in known or not quote:
            dropped += 1
            continue
        raw_score = item.get("score")
        if raw_score is None:
            # 没给分数与"给了没法转的数"同归 dropped：旧路径里 int(None) 抛的
            # TypeError 也正是被下面那个 except 吞掉的分支，行为不变。
            dropped += 1
            continue
        try:
            score = int(raw_score)
        except (TypeError, ValueError):
            dropped += 1
            continue
        signals = [_tight(value, MAX_TEXT_CHARS) for value in (item.get("signals") or [])]
        missing = [_tight(value, MAX_TEXT_CHARS) for value in (item.get("missing") or [])]
        evaluations.append(
            {
                "question_id": question_id,
                "score": max(0, min(100, score)),
                "quote": quote,
                "signals": [value for value in signals if value][:3],
                "missing": [value for value in missing if value][:3],
            }
        )
    if not evaluations:
        return StepResult(
            False,
            error=(
                "逐题评估没有一条引用了面试记录里的原话（没有原话就没有依据），"
                "请把回答也记下来再复盘"
            ),
        )
    average = round(sum(item["score"] for item in evaluations) / len(evaluations), 1)
    stage["evaluations"] = evaluations
    return StepResult(True, {"evaluated": len(evaluations), "dropped": dropped, "average": average})


def weaknesses_step(db: Session, task: AgentTask, _step: AgentTaskStep) -> StepResult:
    """第三步：把短板收敛成主题；指不出题号的主题丢掉，一个都不剩就失败。"""
    stage = _stage(task)
    evaluations: list[dict[str, Any]] = list(stage.get("evaluations") or [])
    if not evaluations:
        return StepResult(False, error="逐题评估结果已丢失（服务可能重启过），请重新开始这个任务")
    questions = {item["id"]: item["text"] for item in stage.get("questions") or []}
    message = "\n".join(
        [
            "<EVALUATIONS>",
            json.dumps(
                [
                    {**item, "question": questions.get(item["question_id"], "")}
                    for item in evaluations
                ],
                ensure_ascii=False,
            ),
            "</EVALUATIONS>",
            "<NOTES>",
            str(stage.get("notes") or ""),
            "</NOTES>",
        ]
    )
    payload, failure = _payload_of(db, task, "weaknesses", message)
    if failure is not None:
        return failure
    known = set(questions)
    themes: list[dict[str, Any]] = []
    dropped = 0
    raw = payload.get("weaknesses")
    for item in raw if isinstance(raw, list) else []:
        if len(themes) >= MAX_THEMES:
            break
        if not isinstance(item, dict):
            dropped += 1
            continue
        theme = _tight(item.get("theme"), MAX_THEME_CHARS)
        evidence: list[str] = []
        for value in item.get("evidence") or []:
            question_id = _tight(value, 16)
            if question_id in known and question_id not in evidence:
                evidence.append(question_id)
        if not theme or not evidence:
            dropped += 1
            continue
        themes.append(
            {
                "theme": theme,
                "evidence": evidence[:MAX_EVIDENCE],
                "impact": _tight(item.get("impact"), MAX_TEXT_CHARS),
                "fix": _tight(item.get("fix"), MAX_TEXT_CHARS),
            }
        )
    if not themes:
        return StepResult(
            False,
            error="没有归纳出能指到具体题目的弱项（没有证据的结论不写进复盘），请补充回答细节后重试",
        )
    stage["themes"] = themes
    return StepResult(True, {"themes": len(themes), "dropped": dropped})


def _drills_of(payload: Any, themes: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], int]:
    """把练习计划收成可入库的形状：挂不上主题的练习丢掉（练了也治不到病）。"""
    known = {str(item["theme"]) for item in themes}
    drills: list[dict[str, Any]] = []
    dropped = 0
    raw = payload.get("drills") if isinstance(payload, dict) else None
    for item in raw if isinstance(raw, list) else []:
        if len(drills) >= MAX_DRILLS:
            break
        if not isinstance(item, dict):
            dropped += 1
            continue
        question = _tight(item.get("question"), MAX_QUESTION_CHARS)
        targets = [
            _tight(value, MAX_THEME_CHARS)
            for value in (item.get("targets") or [])
            if _tight(value, MAX_THEME_CHARS) in known
        ]
        if not question or not targets:
            dropped += 1
            continue
        drills.append(
            {
                "question": question,
                "targets": targets[:3],
                "drill": _tight(item.get("drill"), MAX_TEXT_CHARS),
                "success_criteria": _tight(item.get("success_criteria"), MAX_TEXT_CHARS),
            }
        )
    return drills, dropped


def next_practice_step(db: Session, task: AgentTask, _step: AgentTaskStep) -> StepResult:
    """第四步：生成练习计划并把这次复盘存进复盘历史（加性写入，可进回收站删除）。"""
    stage = _stage(task)
    themes: list[dict[str, Any]] = list(stage.get("themes") or [])
    questions: list[dict[str, str]] = list(stage.get("questions") or [])
    if not themes or not questions:
        return StepResult(False, error="弱项或问题清单已丢失（服务可能重启过），请重新开始这个任务")
    evaluations: list[dict[str, Any]] = list(stage.get("evaluations") or [])
    message = "\n".join(
        [
            "<WEAKNESSES>",
            json.dumps(themes, ensure_ascii=False),
            "</WEAKNESSES>",
            "<QUESTIONS>",
            json.dumps(questions, ensure_ascii=False),
            "</QUESTIONS>",
        ]
    )
    payload, failure = _payload_of(db, task, "next_practice", message)
    if failure is not None:
        return failure
    drills, dropped = _drills_of(payload, themes)
    if not drills:
        return StepResult(
            False, error="没有生成任何能挂在弱项上的练习（计划必须针对具体短板），请重试"
        )
    params = task_params(task)
    resume_id = _optional_id(params.get("resume_id"))
    job_id = _optional_id(params.get("job_id"))
    role_title = str(stage.get("role_title") or "")
    try:
        record = interview_history.create_review(
            db,
            InterviewReviewRecordCreate(
                job_id=job_id,
                # 有岗位就以岗位表为准（_job_snapshot 回填）；没有才用解析出来的岗位名兜底，
                # 否则历史列表里这一条会是空标题，用户找不到。
                job_title="" if job_id else role_title,
                resume_id=resume_id,
                questions=[item["text"] for item in questions],
                analysis={
                    "role_title": str(stage.get("role_title") or ""),
                    "framework": "记录解析 → 逐题评估 → 弱项归纳 → 下一步练习",
                    "evaluations": evaluations,
                    "weaknesses": themes,
                    "drills": drills,
                },
                suggestions=[
                    {
                        "priority": "高" if index < 2 else "中",
                        "section": "面试作答",
                        "issue": item["theme"],
                        "suggestion": item.get("fix") or "",
                        "evidence": "、".join(item["evidence"]),
                    }
                    for index, item in enumerate(themes)
                ],
                model="",
            ),
        )
    except ValueError as exc:
        return StepResult(False, error=f"复盘保存失败：{str(exc)[:300]}")
    return StepResult(
        True,
        {
            "record_id": int(record.id),
            "drills": len(drills),
            "questions": len(questions),
            "themes": len(themes),
            "dropped": dropped,
        },
    )


def _optional_id(raw: Any) -> int | None:
    """参数里的可选 id：0 / 空 / 脏值一律当"没指定"。"""
    try:
        value = int(raw or 0)
    except (TypeError, ValueError):
        return None
    return value if value > 0 else None


INTERVIEW_REVIEW_HANDLERS = {
    ("interview_review", "parse_notes"): parse_notes_step,
    ("interview_review", "evaluate"): evaluate_step,
    ("interview_review", "weaknesses"): weaknesses_step,
    ("interview_review", "next_practice"): next_practice_step,
}

__all__ = [
    "INTERVIEW_REVIEW_HANDLERS",
    "MAX_DRILLS",
    "MAX_QUESTIONS",
    "MAX_THEMES",
    "MIN_NOTES_CHARS",
    "evaluate_step",
    "next_practice_step",
    "parse_notes_step",
    "weaknesses_step",
]
