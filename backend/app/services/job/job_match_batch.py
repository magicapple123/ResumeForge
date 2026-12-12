# SPDX-License-Identifier: Apache-2.0
"""岗位广场批量适配度分析的编排与历史记录。"""

from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from pydantic import ValidationError
from sqlalchemy.orm import Session

from ...models.job import Job
from ...models.job_match_batch import JobMatchBatch
from ...models.job_seen import JobSeen
from ...schemas.job_comparison import JobComparisonResult
from ...schemas.job_match import JobMatchResult, JobMatchSource
from ...schemas.job_match_batch import (
    JobMatchBatchItem,
    JobMatchBatchSummary,
)
from ..apply import apply_service
from ..llm import create_provider
from ..llm.base import LLMError
from ..match_scoring import score_match_result
from ..profile.ai_profile import load_ai_profile
from .job_comparison import (
    analyze_comparison,
    build_digests,
    local_comparison,
    reorder_by_comparison,
)
from .job_comparison_store import load_comparisons, save_comparison
from .job_match import (
    MAX_MATCH_ATTEMPTS_PER_JOB,
    analyze_match_with_retry,
    finalize_match_result,
    job_payload,
    local_match_result,
)
from .job_match_context import job_resume_text, profile_is_empty, profile_text
from .job_match_sources import match_source_snapshot, source_matches
from .job_prescreen import DEFAULT_HR_ACTIVE_DAYS, passes_hr_prescreen

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class BatchMatchInput:
    job_id: int
    job_title: str
    company: str
    payload: dict[str, Any]
    profile_text: str
    resume_text: str
    existing_result: JobMatchResult | None
    existing_model: str
    source: JobMatchSource | None = None
    # HR 活跃信号（取自 job_seen 最新一条采样）：``hr_active_time`` 优先，退到 ``hr_active``。
    # 解析失败由预筛层放行，这里只带原始文本。
    hr_active_time: str = ""
    hr_active: str = ""


@dataclass(frozen=True)
class BatchMatchRun:
    items: list[JobMatchBatchItem]
    model: str


class BatchMatchCancelled(Exception):
    """后台批量分析在两个岗位之间收到取消信号时携带已完成结果。"""

    def __init__(self, items: list[JobMatchBatchItem], model: str) -> None:
        super().__init__("批量分析已取消")
        self.items = items
        self.model = model


def build_batch_inputs(
    db: Session, jobs: list[Job], *, force: bool, resume_id: int | None = None
) -> list[BatchMatchInput]:
    """在数据库连接仍可用时准备所有匹配输入，随后即可安全释放连接等待模型。

    资料口径与单岗匹配完全一致（当前组 + 去隐藏）：这里直接复用
    ``load_ai_profile`` / ``profile_text`` / ``job_resume_text``，不再自读一份。
    """
    profile = load_ai_profile(db)
    personal_text = profile_text(profile)
    inputs: list[BatchMatchInput] = []
    for job in jobs:
        resume_text = job_resume_text(db, job, resume_id)
        source = match_source_snapshot(db, job, resume_id, personal_text=personal_text)
        existing_result: JobMatchResult | None = None
        existing_model = ""
        if not force:
            existing = apply_service.latest_match(db, job.id)
            if existing is not None and source_matches(existing.result, source):
                try:
                    existing_result = JobMatchResult.model_validate(existing.result)
                    existing_model = existing.model or ""
                except ValidationError:
                    logger.warning("忽略无法解析的历史匹配结论 job_id=%s", job.id)
        latest_seen = (
            db.query(JobSeen)
            .filter(JobSeen.job_id == job.id)
            .order_by(JobSeen.seen_at.desc(), JobSeen.id.desc())
            .first()
        )
        inputs.append(
            BatchMatchInput(
                job_id=job.id,
                job_title=job.title,
                company=job.company,
                payload=job_payload(job),
                profile_text=personal_text,
                resume_text=resume_text,
                existing_result=existing_result,
                existing_model=existing_model,
                source=source,
                hr_active_time=latest_seen.hr_active_time or "" if latest_seen else "",
                hr_active=latest_seen.hr_active or "" if latest_seen else "",
            )
        )
    if profile_is_empty(profile) and not any(item.resume_text.strip() for item in inputs):
        raise ValueError("个人资料为空，无法做匹配分析")
    return inputs


def _configured(config: Any) -> bool:
    return bool(
        str(getattr(config, "base_url", "")).strip() and str(getattr(config, "model", "")).strip()
    )


def _failed(item: BatchMatchInput, error: str) -> JobMatchBatchItem:
    return JobMatchBatchItem(
        job_id=item.job_id,
        job_title=item.job_title,
        company=item.company,
        status="failed",
        error=error,
    )


def is_retryable_failure(error: BaseException) -> bool:
    """这次失败值不值得**在同一次批内**再试一次。

    只认 ``LLMError.retryable``：它被标在"模型这次的产出不合格"那几处
    （JSON 解析不出来、引用的 JD 原文在 JD 里找不到、证据在资料里核对不上）。
    用户碰到的形态是"批量里某一条一直红着，但同一个岗位单独跑一次就过了"——
    那正是模型这一次生成跑偏了，再要一次通常就好。

    刻意**不**把传输层错误也算进来：429 / 5xx / retry-after 已经由 provider 自己重试过
    一轮，这里再叠一层只会把同一笔钱花三次；而"模型名写错""余额不足"这类硬错误重试
    永远是同一个结果。
    """
    return bool(getattr(error, "retryable", False))


async def _analyze_with_retry(
    provider: Any,
    item: BatchMatchInput,
    should_cancel: Callable[[], bool] | None,
) -> tuple[JobMatchResult | None, str]:
    """单个岗位的匹配（含一次可重试失败重试）：返回（结论, 失败原因）。

    重试策略的唯一实现在 job_match.analyze_match_with_retry（单岗端点与批量共用）：
    只重试可重试失败、每次尝试都吃 provider 请求预算、取消信号优先。
    """
    try:
        result = await analyze_match_with_retry(
            provider,
            item.payload,
            item.profile_text,
            item.resume_text,
            max_attempts=MAX_MATCH_ATTEMPTS_PER_JOB,
            should_cancel=should_cancel,
        )
        return result, ""
    except LLMError as exc:
        return None, str(exc)
    except Exception:  # noqa: BLE001 - 单个岗位失败不影响其余岗位
        logger.exception("批量岗位匹配发生内部错误 job_id=%s", item.job_id)
        return None, "模型分析失败，请稍后重试"


async def run_batch_match(
    inputs: list[BatchMatchInput],
    config: Any,
    *,
    on_item_start: Callable[[BatchMatchInput], None] | None = None,
    on_item_complete: Callable[[JobMatchBatchItem], None] | None = None,
    should_cancel: Callable[[], bool] | None = None,
    hr_active_days: int = DEFAULT_HR_ACTIVE_DAYS,
) -> BatchMatchRun:
    """逐岗位分析并保留部分成功结果；单个模型失败不吞掉整批结果。"""
    configured = _configured(config)
    model_name = str(getattr(config, "model", "")) if configured else ""
    provider = None
    provider_error = ""
    if configured:
        try:
            provider = create_provider(config)
        except Exception:  # noqa: BLE001 - 配置错误按每项失败返回，历史记录仍可查看
            provider_error = "模型配置无效，无法创建模型连接，请检查设置后重试"
            logger.exception("创建批量岗位匹配模型失败")

    items: list[JobMatchBatchItem] = []
    prescreen_dropped = 0
    for item in inputs:
        if should_cancel is not None and should_cancel():
            raise BatchMatchCancelled(sort_batch_items(items), model_name)
        # 「正在分析」必须是**当前**这一项：计数仍在完成后写（见 on_item_complete），
        # 这个回调只更新当前岗位，所以 1/3 → 2/3 的进度不会提前跳。
        if on_item_start is not None:
            on_item_start(item)
        if item.existing_result is not None:
            result = finalize_match_result(item.existing_result)
            source = "existing"
            model = item.existing_model
        elif not passes_hr_prescreen(item.hr_active_time, item.hr_active, hr_active_days):
            # HR 活跃度预筛闸门：长期未活跃的岗位不进模型深评（解析失败由谓词放行）。
            # 结果仍留在批次里，备注写清跳过原因，条数可解释、可回看。
            prescreen_dropped += 1
            result = local_match_result(item.payload).model_copy(
                update={
                    "notes": [f"HR 已超过 {hr_active_days} 天未活跃，已跳过 AI 分析（本地降级）"]
                }
            )
            source = "local"
            model = ""
        elif configured and provider is None:
            # 已配置模型时，创建 provider 失败不能静默降级成本地结果：那会让用户以为
            # 得到了 AI 分析，且历史记录无法区分两种结果。保留失败项，方便本批次回看。
            completed_item = _failed(item, provider_error)
            items.append(completed_item)
            if on_item_complete is not None:
                on_item_complete(completed_item)
            continue
        elif provider is None:
            result = local_match_result(item.payload)
            source = "local"
            model = ""
        else:
            result, error = await _analyze_with_retry(provider, item, should_cancel)
            if result is None:
                logger.warning("批量岗位匹配失败 job_id=%s error=%s", item.job_id, error)
                completed_item = _failed(item, error)
                items.append(completed_item)
                if on_item_complete is not None:
                    on_item_complete(completed_item)
                continue
            source = "new"
            model = str(getattr(config, "model", ""))

        result = result.model_copy(update={"source": item.source})
        reference_score = score_match_result(
            result, item.payload, item.profile_text, item.resume_text
        )
        completed_item = JobMatchBatchItem(
            job_id=item.job_id,
            job_title=item.job_title,
            company=item.company,
            status="completed",
            reference_score=reference_score,
            result=result,
            model=model,
            analysis_source=source,
        )
        items.append(completed_item)
        if on_item_complete is not None:
            on_item_complete(completed_item)
        # 模型调用**返回之后**再看一次取消：用户是在这次调用期间按的取消，结果已经
        # 拿到了就留着，但绝不能再发起下一个岗位的请求。
        if should_cancel is not None and should_cancel():
            raise BatchMatchCancelled(sort_batch_items(items), model_name)
    if prescreen_dropped:
        logger.info("HR 活跃度预筛跳过 %s 条岗位（阈值 %s 天）", prescreen_dropped, hr_active_days)
    return BatchMatchRun(
        items=sort_batch_items(items), model=str(getattr(config, "model", "")) if configured else ""
    )


def sort_batch_items(items: list[JobMatchBatchItem]) -> list[JobMatchBatchItem]:
    """按参考分降序排列，失败项放在末尾；同分保持原选择顺序。"""
    indexed = list(enumerate(items))
    indexed.sort(
        key=lambda pair: (
            0 if pair[1].status == "completed" else 1,
            -(pair[1].reference_score.score if pair[1].reference_score else -1),
            pair[0],
        )
    )
    rank = 0
    sorted_items: list[JobMatchBatchItem] = []
    for _index, item in indexed:
        if item.status == "completed":
            rank += 1
            sorted_items.append(item.model_copy(update={"rank": rank}))
        else:
            sorted_items.append(item)
    return sorted_items


def persist_batch(
    db: Session,
    run: BatchMatchRun,
    *,
    requested_count: int | None = None,
    comparison: JobComparisonResult | None = None,
) -> JobMatchBatch:
    """保存批次快照，并同步成功结论到每个岗位的最近一次匹配结果。

    ``comparison`` 非空表示这是一次横向对比：条目顺序改成对比名次，对比结论随批次
    一起保存（存储位置见 ``job_comparison_store``，不新增表列）。
    """
    items = (
        reorder_by_comparison(run.items, comparison)
        if comparison is not None and comparison.items
        else run.items
    )
    for item in items:
        if item.status != "completed" or item.result is None:
            continue
        job = db.get(Job, item.job_id)
        if job is not None:
            apply_service.persist_match(db, job, item.result, model=item.model)
    row = JobMatchBatch(
        requested_count=requested_count if requested_count is not None else len(items),
        completed_count=sum(item.status == "completed" for item in items),
        failed_count=sum(item.status == "failed" for item in items),
        items=[item.model_dump(mode="json") for item in items],
        model=run.model,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    if comparison is not None:
        save_comparison(db, row.id, comparison)
        db.commit()
    return row


def persist_batch_in_new_session(
    run: BatchMatchRun,
    *,
    requested_count: int | None = None,
    comparison: JobComparisonResult | None = None,
) -> JobMatchBatch:
    """在**独立会话**里落库一次批量匹配结果。

    路由会在模型调用期间关掉请求会话（不能占着连接池），调用回来时手里已经没有可用
    会话——"另开一个、保证关掉"是服务层职责，路由不该直接摸 ``SessionLocal``。
    语义与 ``persist_batch`` 完全一致：失败先回滚，再原样抛给调用方决定错误文案。
    """
    # 延迟导入：``app.database`` 会在导入期读配置，服务模块顶层引它没有必要。
    from ...database import SessionLocal

    session = SessionLocal()
    try:
        return persist_batch(session, run, requested_count=requested_count, comparison=comparison)
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def batch_summary(
    row: JobMatchBatch, comparison: JobComparisonResult | None = None
) -> JobMatchBatchSummary:
    """把完整批次压缩成历史列表使用的轻量摘要。"""
    top_score: int | None = None
    for item in row.items or []:
        score = (item.get("reference_score") or {}).get("score") if isinstance(item, dict) else None
        if isinstance(score, int):
            top_score = score if top_score is None else max(top_score, score)
    return JobMatchBatchSummary(
        id=row.id,
        requested_count=row.requested_count,
        completed_count=row.completed_count,
        failed_count=row.failed_count,
        top_score=top_score,
        model=row.model,
        mode="compare" if comparison is not None else "match",
        created_at=row.created_at,
    )


def list_batch_summaries(db: Session, *, limit: int = 30) -> list[JobMatchBatchSummary]:
    rows = (
        db.query(JobMatchBatch)
        .order_by(JobMatchBatch.created_at.desc(), JobMatchBatch.id.desc())
        .limit(limit)
        .all()
    )
    comparisons = load_comparisons(db, [row.id for row in rows])
    return [batch_summary(row, comparisons.get(row.id)) for row in rows]


def _comparison_available(config: Any) -> bool:
    return bool(
        str(getattr(config, "base_url", "") or "").strip()
        and str(getattr(config, "model", "") or "").strip()
    )


async def run_batch_comparison(
    inputs: list[BatchMatchInput],
    run: BatchMatchRun,
    config: Any,
    *,
    should_cancel: Callable[[], bool] | None = None,
) -> JobComparisonResult:
    """逐岗结论之后的横向对比（N+1 的第 N+1 次调用）。

    对比失败**不影响**逐岗结论：返回带 ``error`` 的空结果，前端照常展示逐岗卡片并给出
    "对比没生成"的说明。未配置模型时按参考分做本地降级，理由只复述已有缺口。
    """
    completed = [
        item for item in run.items if item.status == "completed" and item.result is not None
    ]
    if len(completed) < 2:
        return JobComparisonResult(error="可对比的岗位不足 2 个，无法横向排序")
    if not _comparison_available(config):
        return local_comparison(run.items)
    profile_text = inputs[0].profile_text if inputs else ""
    try:
        provider = create_provider(config)
        result = await analyze_comparison(
            provider,
            profile_text,
            build_digests(run.items),
            should_cancel=should_cancel,
        )
    except LLMError as exc:
        logger.warning("岗位横向对比失败：%s", exc)
        return JobComparisonResult(error=f"横向对比生成失败：{exc}")
    except Exception:  # noqa: BLE001 - 外部模型异常统一降级，不吞掉逐岗结果
        logger.exception("岗位横向对比发生内部错误")
        return JobComparisonResult(error="横向对比生成失败，请稍后重试")
    return result.model_copy(update={"model": str(getattr(config, "model", "") or "")})


__all__ = [
    "BatchMatchInput",
    "BatchMatchCancelled",
    "BatchMatchRun",
    "MAX_MATCH_ATTEMPTS_PER_JOB",
    "batch_summary",
    "build_batch_inputs",
    "is_retryable_failure",
    "list_batch_summaries",
    "persist_batch",
    "run_batch_comparison",
    "run_batch_match",
    "sort_batch_items",
]
