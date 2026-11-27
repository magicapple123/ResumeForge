# SPDX-License-Identifier: Apache-2.0
"""#27 流水线（resume_pipeline）：JD 拆解 → 改写 → 事实核查 → ATS 检查 → 审批 → 落库。

为什么不做"多 agent 自由协商"：改简历是强依赖、共享同一上下文的任务，交接点越多可靠性
按乘法衰减；真正有收益的是**阶段分工 + 确定性交接**，自由编排在紧耦合任务上更差。
会诊（panel_review）是另一种形态，见 `assistant_task_handler_panel.py`。

写前闸门：`rewrite` / `fact_check` / `ats_check` **只算不写**，到 `approval` 步骤返回
`pause="approval"` 与逐条 diff；runner 停住等用户确认，`apply` 才落库。
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any

from sqlalchemy.orm import Session

from ..models.agent_task import AgentTask, AgentTaskStep
from ..models.job import Job
from . import assistant_task_handler_common as common
from .assistant_task_handler_common import (
    MAX_REWRITE_CHARS,
    StepResult,
    require_live_resume,
    run_async,
    stage_of,
    task_params,
)
from .assistant_task_handler_resume import _read_value, _targets, _write_value
from .assistant_tools import document_support
from .resume import document_io

logger = logging.getLogger(__name__)

#: 流水线一次最多处理几条：条数 × 单条调用 = 可预期的成本与时长。
MAX_PIPELINE_ITEMS = 6
#: 预览里每条 before/after 的摘要上限（正文以业务表为准，任务行只存摘要）。
PREVIEW_CLIP = 160

_STOPWORDS = frozenset(
    [
        "and",
        "the",
        "for",
        "with",
        "you",
        "your",
        "are",
        "our",
        "this",
        "that",
        "from",
        "will",
        "have",
        "has",
        "not",
        "但",
        "的",
        "了",
        "和",
        "与",
        "在",
        "有",
        "是",
        "对",
        "等",
        "及",
        "或",
        "我们",
        "你",
        "我",
    ]
)
_PLACEHOLDER = re.compile(r"(XX|xx|待补充|TODO|TBD|【|\[待)", re.IGNORECASE)


def _clip(text: str, limit: int = PREVIEW_CLIP) -> str:
    clean = " ".join(str(text or "").split())
    return clean if len(clean) <= limit else clean[: limit - 1] + "…"


def _keywords(text: str, limit: int = 15) -> list[str]:
    """确定性关键词：按非字母数字/汉字切分，去停用词，按频次取前 N（不调模型）。"""
    tokens = [tok.lower() for tok in re.split(r"[^0-9A-Za-z\u4e00-\u9fff+#.]+", text or "")]
    counts: dict[str, int] = {}
    for token in tokens:
        token = token.strip(".")
        if len(token) < 2 or token in _STOPWORDS:
            continue
        counts[token] = counts.get(token, 0) + 1
    ranked = sorted(counts.items(), key=lambda pair: (-pair[1], pair[0]))
    return [word for word, _count in ranked[:limit]]


def _json_payload(raw: str) -> Any:
    """剥掉模型常见的 ```json 围栏后再解析；解析失败抛 ValueError（调用方转可读失败）。"""
    text = str(raw or "").strip()
    if text.startswith("```"):
        text = re.sub(r"^```[a-zA-Z]*\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    try:
        return json.loads(text)
    except json.JSONDecodeError as exc:
        raise ValueError(f"模型返回的不是 JSON（{exc.msg}）") from None


def document_text(document: dict) -> str:
    """把 v2 文档压成"给模型看的纯文本"（只取可见文本，顺序即板块顺序）。"""
    lines: list[str] = []
    for section in document.get("sections") or []:
        if not isinstance(section, dict) or section.get("hidden"):
            continue
        title = str(section.get("title") or "").strip()
        if title:
            lines.append(f"# {title}")
        for entry in section.get("entries") or []:
            if not isinstance(entry, dict) or entry.get("hidden"):
                continue
            for item in entry.get("items") or []:
                if not isinstance(item, dict) or item.get("hidden"):
                    continue
                value = _read_value(item)
                if value.strip():
                    lines.append(value.strip())
    return "\n".join(lines)


def _job_of(db: Session, params: dict[str, Any]) -> Job | None:
    raw = params.get("job_id")
    if not raw:
        return None
    try:
        job_id = int(raw)
    except (TypeError, ValueError):
        raise ValueError("任务参数 job_id 非法") from None
    job = db.get(Job, job_id)
    if job is None or job.deleted_at is not None:
        raise ValueError(f"岗位 {job_id} 不存在或已被删除")
    return job


def _pipeline_targets(db: Session, params: dict[str, Any]) -> tuple[Any, dict, list[dict]]:
    record = require_live_resume(db, params)
    document, _report = document_io.document_for_record(db, record)
    items = _targets(document, str(params.get("section") or "").strip())[:MAX_PIPELINE_ITEMS]
    if not items:
        raise ValueError("这份简历没有可改写的文本条目")
    return record, document, items


def _ensure_rewrites(db: Session, task: AgentTask) -> tuple[Any, dict, list[dict], dict[str, str]]:
    """拿到"原文 → 改写稿"的映射：优先用本进程缓存，重启后拒绝而不是悄悄重算。

    重建需要再花模型调用；审批的价值在于"用户看过的那份"，所以宁可让任务失败重来，
    也不把另一份没审过的改写写进简历。缓存带 revision：生成后简历被别人改过也拒绝。
    """
    params = task_params(task)
    record, document, items = _pipeline_targets(db, params)
    cached: dict[str, Any] = stage_of(int(task.id)).get("pipeline") or {}
    if cached.get("revision") != int(record.revision or 0) or not cached.get("rewrites"):
        raise ValueError(
            "审批上下文已失效（简历在生成预览后被修改或服务重启过），请重新开始这个任务"
        )
    rewrites = {str(key): str(value) for key, value in cached["rewrites"].items()}
    return record, document, items, rewrites


async def _rewrite_one(provider: Any, instruction: str, text: str) -> str:
    messages = [
        {
            "role": "system",
            "content": (
                "你是简历改写助手。按用户要求改写这段简历内容，只输出改写后的正文；"
                "不要解释、不要加标题、不要编造原文没有的事实。"
            ),
        },
        {"role": "user", "content": f"改写要求：{instruction}\n\n原文：\n{text}"},
    ]
    return str(await provider.chat(messages, thinking=False) or "").strip()[:MAX_REWRITE_CHARS]


async def _fact_check(provider: Any, pairs: list[dict[str, str]]) -> dict[str, Any]:
    """逐条核对改写稿是否引入原文没有的事实；要求模型只报问题条目。"""
    messages = [
        {
            "role": "system",
            "content": (
                "你是事实核查员。逐条比较原文与改写稿，只找**实质性编造**：改写稿新增了"
                "原文没有的数字、公司/学校名、时间、职责范围、成果规模或技术栈。"
                "同义替换、语序调整、连接词与语气变化（如「支持」→「兼容」）**不算编造**，"
                "不要因为这些报问题。只输出 JSON："
                '{"unsupported":[{"id":"条目 id","reason":"哪句话没有依据"}]}；'
                '全部有依据时输出 {"unsupported":[]}。不要评价文风。'
            ),
        },
        {"role": "user", "content": json.dumps(pairs, ensure_ascii=False)},
    ]
    return _json_payload(await provider.chat(messages, thinking=False))


def analyze_jd_step(db: Session, task: AgentTask, _step: AgentTaskStep) -> StepResult:
    params = task_params(task)
    record, document, items = _pipeline_targets(db, params)
    job = _job_of(db, params)
    keywords = _keywords(f"{job.description}\n{job.requirements}" if job else "")
    stage_of(int(task.id))["pipeline"] = {
        "revision": int(record.revision or 0),
        "items": [str(item.get("id") or "") for item in items],
    }
    return StepResult(
        True,
        {
            "resume_id": int(record.id),
            "revision": int(record.revision or 0),
            "job_id": int(job.id) if job else None,
            "keywords": keywords[:10],
            "targets": len(items),
        },
    )


def rewrite_step(db: Session, task: AgentTask, _step: AgentTaskStep) -> StepResult:
    params = task_params(task)
    instruction = str(params.get("instruction") or "").strip()
    if not instruction:
        return StepResult(False, error="任务参数缺少改写要求 instruction")
    provider = common.provider_for_task(db)
    if provider is None:
        return StepResult(False, error="尚未配置大模型，无法执行改写流水线")
    record, _document, items = _pipeline_targets(db, params)
    rewrites: dict[str, str] = {}
    failed = 0
    for item in items:
        item_id = str(item.get("id") or "")
        original = _read_value(item)
        try:
            next_text = run_async(_rewrite_one(provider, instruction, original[:MAX_REWRITE_CHARS]))
        except Exception as exc:  # noqa: BLE001 - 单条失败不拖垮整条流水线
            failed += 1
            logger.warning("流水线改写单条失败 item=%s：%s", item_id, exc)
            continue
        if next_text and next_text != original:
            rewrites[item_id] = next_text
    stage_of(int(task.id))["pipeline"] = {
        "revision": int(record.revision or 0),
        "originals": {str(item.get("id") or ""): _read_value(item) for item in items},
        "rewrites": rewrites,
    }
    if not rewrites:
        return StepResult(False, error=f"{len(items)} 条内容全部改写失败或有改写无变化，未生成预览")
    return StepResult(
        True,
        {
            "resume_id": int(record.id),
            "revision": int(record.revision or 0),
            "targets": len(items),
            "rewritten": len(rewrites),
            "failed": failed,
        },
    )


def fact_check_step(db: Session, task: AgentTask, _step: AgentTaskStep) -> StepResult:
    _record, _document, _items, rewrites = _ensure_rewrites(db, task)
    provider = common.provider_for_task(db)
    if provider is None:
        return StepResult(False, error="尚未配置大模型，无法做事实核查（这一步不能跳过）")
    originals: dict[str, str] = stage_of(int(task.id)).get("pipeline", {}).get("originals", {})
    pairs = [
        {"id": item_id, "before": originals.get(item_id, ""), "after": text}
        for item_id, text in rewrites.items()
        if originals.get(item_id)
    ]
    if not pairs:
        return StepResult(False, error="事实核查缺少原文对照，不能继续")
    try:
        report = run_async(_fact_check(provider, pairs))
    except ValueError as exc:
        return StepResult(False, error=f"事实核查未通过：{exc}")
    unsupported = report.get("unsupported") if isinstance(report, dict) else None
    if not isinstance(unsupported, list):
        return StepResult(False, error="事实核查返回结构不对，已停止（不把无法确认的改写放进预览）")
    if unsupported:
        names = "、".join(str(raw.get("id") or "未知条目") for raw in unsupported[:8])
        detail = next(
            (str(raw.get("reason") or "") for raw in unsupported if raw.get("reason")), ""
        )
        return StepResult(
            False,
            error=f"事实核查未通过：{names} 可能编造了原文没有的事实。{detail}"[:500],
        )
    return StepResult(True, {"checked": len(pairs), "unsupported": 0})


def ats_check_step(db: Session, task: AgentTask, _step: AgentTaskStep) -> StepResult:
    params = task_params(task)
    _record, _document, _items, rewrites = _ensure_rewrites(db, task)
    originals: dict[str, str] = stage_of(int(task.id)).get("pipeline", {}).get("originals", {})
    job = _job_of(db, params)
    keywords = _keywords(f"{job.description}\n{job.requirements}" if job else "")
    joined = "\n".join(rewrites.values())
    warnings: list[str] = []
    for item_id, text in rewrites.items():
        if len(text.strip()) < 8:
            warnings.append(f"{item_id}：改写后只剩 {len(text.strip())} 字，可能丢内容")
        if _PLACEHOLDER.search(text):
            warnings.append(f"{item_id}：含占位符（XX/待补充），不能直接写入")
        if any(ch.isdigit() for ch in originals.get(item_id, "")) and not any(
            ch.isdigit() for ch in text
        ):
            warnings.append(f"{item_id}：原文的数字在改写后消失，请核对是否丢信息")
    covered = [word for word in keywords if word in joined.lower()]
    coverage = round(len(covered) / len(keywords), 2) if keywords else 0.0
    if keywords and coverage < 0.3:
        warnings.append(f"JD 关键词覆盖率只有 {int(coverage * 100)}%，建议补充具体技能/项目")
    return StepResult(
        True,
        {
            "warnings": warnings,
            "keyword_coverage": coverage,
            "keywords": keywords[:10],
            "items": len(rewrites),
        },
    )


def approval_step(db: Session, task: AgentTask, _step: AgentTaskStep) -> StepResult:
    """写前闸门：只产出逐条 diff 并停住，**不碰简历**。"""
    record, _document, _items, rewrites = _ensure_rewrites(db, task)
    originals: dict[str, str] = stage_of(int(task.id)).get("pipeline", {}).get("originals", {})
    preview_items = [
        {
            "item_id": item_id,
            "before": _clip(originals.get(item_id, "")),
            "after": _clip(text),
        }
        for item_id, text in rewrites.items()
    ]
    preview = {
        "resume_id": int(record.id),
        "revision": int(record.revision or 0),
        "count": len(preview_items),
        "items": preview_items,
        "note": "确认后才会写入简历；放弃任务不会改动这份简历。",
    }
    return StepResult(
        True,
        {
            "resume_id": int(record.id),
            "revision": int(record.revision or 0),
            "count": len(preview_items),
        },
        pause="approval",
        preview=preview,
    )


def apply_step(db: Session, task: AgentTask, _step: AgentTaskStep) -> StepResult:
    record, document, items, rewrites = _ensure_rewrites(db, task)
    applied = 0
    for item in items:
        item_id = str(item.get("id") or "")
        next_text = rewrites.get(item_id)
        if not next_text:
            continue
        if _read_value(item) != next_text:
            _write_value(item, next_text)
            applied += 1
    if applied == 0:
        return StepResult(True, {"applied": 0, "note": "内容与预览一致，无新增写入"})
    revision, version = document_support.persist_document(
        db,
        record,
        document,
        change_summary="助手流水线改写（确认后写入）",
    )
    stage_of(int(task.id))["pipeline"] = {}
    return StepResult(
        True,
        {
            "resume_id": int(record.id),
            "revision": int(revision),
            "version_id": int(version.id) if version is not None else None,
            "applied": applied,
        },
    )


def greeting_step(db: Session, task: AgentTask, _step: AgentTaskStep) -> StepResult:
    """可选尾步：按岗位 JD 生成一段招呼语，只给建议、不写投递台。"""
    params = task_params(task)
    job = _job_of(db, params)
    record = require_live_resume(db, params)
    if job is None:
        return StepResult(True, {"skipped": True, "note": "未指定岗位，跳过招呼语"})
    provider = common.provider_for_task(db)
    if provider is None:
        return StepResult(True, {"skipped": True, "note": "尚未配置大模型，跳过招呼语"})
    document, _report = document_io.document_for_record(db, record)
    digest = _clip(document_text(document), 1_200)
    messages = [
        {"role": "system", "content": "写一段 120 字以内的求职招呼语，只输出正文，不要解释。"},
        {
            "role": "user",
            "content": (
                f"岗位：{job.title}｜{job.company}\n"
                f"JD：{_clip(job.description, 800)}\n简历摘要：{digest}"
            ),
        },
    ]
    try:
        greeting = run_async(provider.chat(messages, thinking=False))
    except Exception as exc:  # noqa: BLE001 - 尾步失败不该让已写入的简历变失败
        logger.warning("招呼语生成失败：%s", exc)
        return StepResult(True, {"skipped": True, "note": "招呼语生成失败，可稍后重试"})
    return StepResult(True, {"greeting": _clip(str(greeting or "").strip(), 300)})


RESUME_PIPELINE_HANDLERS = {
    ("resume_pipeline", "analyze_jd"): analyze_jd_step,
    ("resume_pipeline", "rewrite"): rewrite_step,
    ("resume_pipeline", "fact_check"): fact_check_step,
    ("resume_pipeline", "ats_check"): ats_check_step,
    ("resume_pipeline", "approval"): approval_step,
    ("resume_pipeline", "apply"): apply_step,
    ("resume_pipeline", "greeting"): greeting_step,
}

__all__ = ["MAX_PIPELINE_ITEMS", "RESUME_PIPELINE_HANDLERS"]
