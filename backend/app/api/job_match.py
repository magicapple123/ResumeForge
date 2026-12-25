# SPDX-License-Identifier: Apache-2.0
"""岗位匹配度分析接口（prefix ``/api/jobs``）。

薄路由：只做校验、调 service、返回 schema。匹配分析第一次把 JD 与**用户已确认的资料/
简历**对齐，所以它和「岗位需求解读」不同——这里会读取个人资料与简历。

未配置大模型时走**本地降级**并给出中文警告（不阻断流程）；资料为空时应先补资料再分析。
"""

import logging
from dataclasses import dataclass
from typing import Any, cast

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ..database import get_db
from ..models.job import Job
from ..models.job_match_batch import JobMatchBatch
from ..models.profile import utcnow
from ..runtime.blocking import run_sync
from ..runtime.log_redact import log_exception_redacted
from ..schemas.job_comparison import JobComparisonResult
from ..schemas.job_match import JobMatchOut, JobMatchResult
from ..schemas.job_match_background import JobMatchBackgroundTask
from ..schemas.job_match_batch import (
    JobMatchBatchOut,
    JobMatchBatchRequest,
)
from ..schemas.job_match_text import TextLevelMatchOut, TextLevelMatchRequest
from ..services.actions import add_action_route
from ..services.actions.catalog import registered_action
from ..services.apply import apply_service
from ..services.job.job_comparison import MAX_COMPARISON_JOBS
from ..services.job.job_comparison_store import load_comparison
from ..services.job.job_match import (
    analyze_match_with_retry,
    finalize_match_result,
    job_payload,
    local_match_result,
)
from ..services.job.job_match_background import (
    JobMatchBackgroundRunnerError,
    create_job_match_background_task,
    get_job_match_background_runner,
    get_job_match_background_task,
    list_active_job_match_background_tasks,
)
from ..services.job.job_match_batch import (
    build_batch_inputs,
    list_batch_summaries,
    persist_batch_in_new_session,
    run_batch_comparison,
    run_batch_match,
)
from ..services.job.job_match_context import match_source_texts, profile_is_empty
from ..services.job.job_match_external import analyze_text_level
from ..services.job.job_match_sources import match_source_snapshot, source_matches
from ..services.job.job_prescreen import read_hr_active_days
from ..services.job.job_queries import jobs_by_ids
from ..services.llm import create_provider
from ..services.llm.base import LLMError
from ..services.match_scoring import score_match_result
from ..services.settings_service import get_llm_config

router = APIRouter(prefix="/api/jobs", tags=["job-match"])
logger = logging.getLogger(__name__)


def _validate_mode(job_ids: list[int], mode: str) -> None:
    """横向对比的规模约束：少于 2 个没有"对比"可言，多于上限会把上下文挤爆。"""
    if mode != "compare":
        return
    if len(job_ids) < 2:
        raise HTTPException(status_code=400, detail="横向对比至少选择 2 个岗位")
    if len(job_ids) > MAX_COMPARISON_JOBS:
        # 后端 detail 只写原因，「请缩小选择范围」这类动作指引由前端 errorGuidance 给。
        raise HTTPException(
            status_code=400,
            detail=f"横向对比一次最多 {MAX_COMPARISON_JOBS} 个岗位",
        )


def _batch_out(row: JobMatchBatch, comparison: JobComparisonResult | None) -> JobMatchBatchOut:
    """批次行 + 对比结论（存在 ``app_setting`` 的独立键里）合成响应。"""
    out = JobMatchBatchOut.model_validate(row)
    return out.model_copy(
        update={"mode": "compare" if comparison is not None else "match", "comparison": comparison}
    )


@dataclass(frozen=True)
class _BatchPrep:
    """批量匹配的冻结输入：输入项与模型配置都是纯数据，跨 await 不带任何 ORM 对象。"""

    inputs: list[Any]
    config: Any
    hr_active_days: int


def _prepare_match_batch(
    db: Session, job_ids: list[int], *, force: bool, resume_id: int | None
) -> _BatchPrep:
    """批量匹配的同步准备段：查岗位、准备资料投影与岗位输入、取模型配置，然后归还连接。

    整段都在请求会话上（``jobs_by_ids`` / ``build_batch_inputs`` / ``get_llm_config`` /
    ``close``），所以放进同一个 worker 一次做完：随后是逐个岗位的模型调用，可能持续
    几分钟，会话留在事件循环线程上会让同进程的其它请求排在这条 SQLite 连接后面。
    """
    jobs, missing = jobs_by_ids(db, job_ids)
    if missing:
        raise HTTPException(
            status_code=404, detail=f"以下岗位不存在或已被删除：{'、'.join(map(str, missing))}"
        )
    try:
        inputs = build_batch_inputs(db, jobs, force=force, resume_id=resume_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    try:
        return _BatchPrep(
            inputs=inputs,
            config=get_llm_config(db),
            hr_active_days=read_hr_active_days(db),
        )
    finally:
        # 模型调用期间不占用请求数据库连接。
        db.close()


@dataclass(frozen=True)
class _MatchPrep:
    """单岗匹配的冻结输入。

    ``cached`` 非空表示"已有一份对当前来源仍然成立的结论"，这次不必再调模型，此时
    其余字段不参与（``job_input`` 为 ``None``）。
    """

    cached: JobMatchResult | None
    job_input: dict[str, Any] | None
    profile_text: str
    resume_text: str
    source: Any
    config: Any
    configured: bool


def _prepare_match_analysis(
    db: Session, job_id: int, *, force: bool, resume_id: int | None
) -> _MatchPrep:
    """单岗匹配的同步准备段：读岗位与资料投影、算来源指纹、取模型配置，然后归还连接。

    资料投影（``match_source_texts`` / ``match_source_snapshot``）与"最近一次结论是否
    仍然成立"的判断都要读库；这些必须在模型调用**之前**读完并把结果物化成纯数据，
    否则 await 期间既占着连接，也会让来源指纹与实际喂给模型的文本来自两个时刻。
    """
    job = db.get(Job, job_id)
    if job is None or job.deleted_at is not None:
        raise HTTPException(status_code=404, detail="岗位不存在或已被删除")

    try:
        try:
            profile, profile_text, resume_text = match_source_texts(db, job, resume_id=resume_id)
            source = match_source_snapshot(db, job, resume_id, personal_text=profile_text)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if not force:
            existing = apply_service.latest_match(db, job_id)
            if existing is not None and source_matches(existing.result, source):
                # 结论与当前来源一致，直接复用：不必再烧一次 token。
                return _MatchPrep(
                    cached=JobMatchResult.model_validate(existing.result),
                    job_input=None,
                    profile_text=profile_text,
                    resume_text=resume_text,
                    source=source,
                    config=None,
                    configured=False,
                )
        if profile_is_empty(profile) and not resume_text.strip():
            raise HTTPException(status_code=400, detail="个人资料为空，无法做匹配分析")
        config = get_llm_config(db)
        return _MatchPrep(
            cached=None,
            job_input=job_payload(job),
            profile_text=profile_text,
            resume_text=resume_text,
            source=source,
            config=config,
            configured=bool(config.base_url.strip() and config.model.strip()),
        )
    finally:
        db.close()


@router.post("/match-batches", response_model=JobMatchBatchOut)
async def create_match_batch(
    payload: JobMatchBatchRequest,
    db: Session = Depends(get_db),
):
    """对用户选中的岗位批量分析，并按参考分保存一份可回看的快照。"""
    job_ids = list(dict.fromkeys(payload.job_ids))
    _validate_mode(job_ids, payload.mode)
    prep = await run_sync(
        _prepare_match_batch,
        db,
        job_ids,
        force=payload.force,
        resume_id=payload.resume_id,
    )
    run = await run_batch_match(prep.inputs, prep.config, hr_active_days=prep.hr_active_days)
    comparison = (
        await run_batch_comparison(prep.inputs, run, prep.config)
        if payload.mode == "compare"
        else None
    )
    try:
        row = persist_batch_in_new_session(run, comparison=comparison)
    except Exception as exc:  # noqa: BLE001 - 记录失败要返回可理解的错误，不泄露堆栈
        logger.exception("保存批量岗位匹配记录失败")
        raise HTTPException(status_code=500, detail="保存批量匹配记录失败") from exc
    return _batch_out(row, comparison)


@router.post("/match-batch-tasks", response_model=JobMatchBackgroundTask)
def create_match_batch_task(
    payload: JobMatchBatchRequest,
    db: Session = Depends(get_db),
):
    """创建后台批量分析任务；任务结果完成后仍写入同一份历史快照。"""
    job_ids = list(dict.fromkeys(payload.job_ids))
    _validate_mode(job_ids, payload.mode)
    jobs, missing = jobs_by_ids(db, job_ids)
    if missing:
        raise HTTPException(
            status_code=404, detail=f"以下岗位不存在或已被删除：{'、'.join(map(str, missing))}"
        )
    try:
        # 在创建任务前先做资料准入校验，避免用户关闭弹窗后才发现资料为空。
        build_batch_inputs(db, jobs, force=payload.force, resume_id=payload.resume_id)
        task = create_job_match_background_task(
            db, job_ids, force=payload.force, mode=payload.mode, resume_id=payload.resume_id
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    try:
        get_job_match_background_runner().start(task.task_id)
    except JobMatchBackgroundRunnerError as exc:
        # 任务记录已经写入，启动失败也必须留下明确终态，不能制造幽灵 pending。
        get_job_match_background_runner().fail_task(task.task_id, str(exc))
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return task


@router.get("/match-batch-tasks", response_model=list[JobMatchBackgroundTask])
def get_active_match_batch_tasks(db: Session = Depends(get_db)):
    return list_active_job_match_background_tasks(db)


@router.get("/match-batch-tasks/{task_id}", response_model=JobMatchBackgroundTask)
def get_match_batch_task(task_id: str, db: Session = Depends(get_db)):
    task = get_job_match_background_task(db, task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="后台岗位匹配任务不存在")
    return task


@router.post("/match-batch-tasks/{task_id}/cancel", response_model=JobMatchBackgroundTask)
def cancel_match_batch_task(task_id: str, db: Session = Depends(get_db)):
    task = get_job_match_background_task(db, task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="后台岗位匹配任务不存在")
    if task.status not in ("pending", "running"):
        return task
    try:
        get_job_match_background_runner().cancel(task_id)
    except JobMatchBackgroundRunnerError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    refreshed = get_job_match_background_task(db, task_id)
    return refreshed or task


add_action_route(router, registered_action("list_match_analyses"), route_path="/match-batches")


def get_match_batch_history(
    limit: int = Query(default=30, ge=1, le=100),
    db: Session = Depends(get_db),
):
    """历史批量匹配记录摘要（最近的在前）。

    薄壳：查询与摘要投影都在 ``services.job.job_match_batch.list_batch_summaries``
    （助手动作 ``list_match_analyses`` 调同一个函数）。
    """
    return list_batch_summaries(db, limit=limit)


@router.get("/match-batches/{batch_id}", response_model=JobMatchBatchOut)
def get_match_batch(batch_id: int, db: Session = Depends(get_db)):
    row = db.get(JobMatchBatch, batch_id)
    if row is None:
        raise HTTPException(status_code=404, detail="批量匹配记录不存在")
    return _batch_out(row, load_comparison(db, batch_id))


@router.post("/{job_id}/match-analysis-text-level", response_model=TextLevelMatchOut)
def create_text_level_match(
    job_id: int,
    payload: TextLevelMatchRequest,
    db: Session = Depends(get_db),
):
    """用一份**外部简历的正文**对 JD 做文本级比对（T34）。

    薄路由：查岗位 + 调 ``services.job.job_match_external.analyze_text_level``。
    与 ``/{job_id}/match-analysis`` 是**两个口径**，刻意不共用端点、不共用表：

    - 本端点只读 ``external_resume.text``，不读我的资料、不读内部简历、不调模型；
    - 结果不落库（可直接重算），因此不会覆盖或污染结构化匹配的历史结论；
    - 三类"用不了"的情况（简历没了 / 没有正文 / 岗位没有 JD）一律 400 + 可照做的中文原因，
      不返回一个看起来像"匹配度 0"的空结果。
    """
    job = db.get(Job, job_id)
    if job is None or job.deleted_at is not None:
        raise HTTPException(status_code=404, detail="岗位不存在或已被删除")
    try:
        return analyze_text_level(db, job, payload.external_resume_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/{job_id}/match-analysis", response_model=JobMatchResult)
async def create_match_analysis(
    job_id: int,
    force: bool = Query(default=False, description="为真时忽略已有结论，强制重算"),
    resume_id: int | None = Query(default=None, gt=0),
    db: Session = Depends(get_db),
):
    prep = await run_sync(
        _prepare_match_analysis,
        db,
        job_id,
        force=force,
        resume_id=resume_id,
    )
    if prep.cached is not None:
        return prep.cached

    # ``job_input`` 只在 cached 分支是 None（那一条上面已经 return），这里用 cast 把
    # "已收窄"表达给类型检查器；不改成 ``or {}``，否则真出问题时会静默匹配空岗位。
    job_input = cast(dict[str, Any], prep.job_input)
    if not prep.configured:
        result = local_match_result(job_input)
        model_name = ""
    else:
        provider = create_provider(prep.config)
        try:
            # 与批量匹配共用"可重试失败再试一次"的收口：模型这一次证据跑偏时
            # 服务端自动重试一次，别让用户看到"请重试"后还得自己再点一遍。
            result = await analyze_match_with_retry(
                provider, job_input, prep.profile_text, prep.resume_text
            )
        except LLMError as exc:
            logger.warning("岗位匹配分析失败：%s", exc)
            raise HTTPException(status_code=502, detail=f"生成匹配分析失败：{exc}") from exc
        except Exception as exc:  # noqa: BLE001 - 外部模型异常统一转为可理解的错误
            log_exception_redacted(logger, "岗位匹配分析发生内部错误")
            raise HTTPException(status_code=502, detail="生成匹配分析失败") from exc
        model_name = prep.config.model

    result = result.model_copy(update={"source": prep.source})
    apply_service.persist_match_in_new_session(job_id, result, model=model_name)
    return result


@router.get("/{job_id}/match-analysis", response_model=JobMatchOut)
def get_match_analysis(
    job_id: int, resume_id: int | None = Query(default=None, gt=0), db: Session = Depends(get_db)
):
    job = db.get(Job, job_id)
    if job is None or job.deleted_at is not None:
        raise HTTPException(status_code=404, detail="岗位不存在或已被删除")
    row = apply_service.latest_match(db, job_id)
    if row is None:
        # 尚未分析：返回一个空结果，前端据此显示「未分析」。
        now = utcnow()
        return JobMatchOut(
            id=0,
            job_id=job_id,
            job_title=job.title,
            company=job.company,
            result=JobMatchResult(),
            hard_gate="unknown",
            requires_confirm=False,
            model="",
            created_at=now,
            updated_at=now,
            reference_score=None,
        )
    out = JobMatchOut.model_validate(row)
    # 参考分是派生值：只读、仅展示、不落库。每次现算，且用 admission_of 重推结论后再算，
    # 与准入逻辑完全解耦（参考分不参与、也不改变五类结论与准入闸门）。
    result = finalize_match_result(JobMatchResult.model_validate(row.result))
    try:
        _profile, profile_text, resume_text = match_source_texts(db, job, resume_id=resume_id)
        source = match_source_snapshot(db, job, resume_id, personal_text=profile_text)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    out.stale = not source_matches(row.result, source)
    if out.stale:
        return out
    out.reference_score = score_match_result(
        result,
        job_payload(job),
        profile_text,
        resume_text,
    )
    return out


@router.delete("/{job_id}/match-analysis", status_code=204)
def delete_match_analysis(job_id: int, db: Session = Depends(get_db)):
    job = db.get(Job, job_id)
    if job is None or job.deleted_at is not None:
        raise HTTPException(status_code=404, detail="岗位不存在或已被删除")
    apply_service.delete_match(db, job_id)
    return None


__all__ = ["router"]
