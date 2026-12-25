# SPDX-License-Identifier: Apache-2.0
"""岗位匹配分析域的助手工具契约（ISSUE-018）：get_job_match / analyze_job_match。

- ``get_job_match``（只读）：读某岗位最近一次已保存的匹配结论，只回五类定性结论、
  硬门槛、准入与建议；不回参考分/百分比，也不转述模型编造的数字评分。
- ``analyze_job_match``（可撤销写，必走提案）：对指定岗位（+可选简历）生成匹配分析并
  落库；未配模型时走本地规则结论。

模型调用是异步的，而 ActionSpec 的 ``run`` 必须是同步函数（契约层硬约束，见
``spec.py``）。这里与 ``services/mail_ai/llm.run_coroutine_sync`` 同一套口径：检测到
当前事件循环时把协程丢进独立线程的一次性循环跑完；DB 会话不跨线程，落库走
``persist_match_in_new_session`` 自己开的独立会话。
"""

from __future__ import annotations

import asyncio
import concurrent.futures
from collections.abc import Coroutine
from typing import TYPE_CHECKING, Any, TypeVar

from pydantic import BaseModel, ConfigDict, Field

from ....models.job import Job
from ....schemas.job_match import JobMatchOut, JobMatchResult
from ...apply._match import latest_match, persist_match_in_new_session
from ...job.job_match import analyze_match_with_retry, job_payload, local_match_result
from ...job.job_match_context import match_source_texts, profile_is_empty
from ...job.job_match_sources import match_source_snapshot
from ...llm import create_provider
from ...llm.base import LLMError
from ...llm_settings import get_llm_config
from ..spec import ActionError, ActionOutcome, ActionSpec, HttpRoute, permission_enum

if TYPE_CHECKING:
    from sqlalchemy.orm import Session

    from ...assistant_tools.authorization import WritePreview

_T = TypeVar("_T")


class GetJobMatchInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    job_id: int = Field(ge=1, description="岗位 id（先用 list_jobs 查）")


class AnalyzeJobMatchInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    job_id: int = Field(ge=1, description="岗位 id（先用 list_jobs 查）")
    resume_id: int | None = Field(default=None, ge=1, description="可选，指定简历 id")
    force: bool = Field(default=False, description="可选，为真时忽略已有结论强制重算")


def _run_coroutine_sync(coro: Coroutine[Any, Any, _T]) -> _T:
    """在同步调用点跑完一个协程（口径同 mail_ai.llm.run_coroutine_sync）。"""
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return asyncio.run(coro)
    with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
        return pool.submit(asyncio.run, coro).result()


def _qualitative_outcome(result: JobMatchResult, *, summary: str, changed: bool) -> ActionOutcome:
    """只回定性结论：剥离参考分等派生字段（schema 本身无 score 列，这里只取结论段）。"""
    return ActionOutcome(
        summary=summary,
        text=result.model_dump_json(),
        changed=changed,
        data=result.model_dump(),
    )


def _job_or_not_found(db: Session, job_id: int) -> Job:
    """岗位存在且未软删才可用（回收站岗位不得读分析/生成分析，且不触发 provider）。"""
    job = db.get(Job, job_id)
    if job is None or job.deleted_at is not None:
        raise ActionError("not_found", "岗位不存在、已被删除或位于回收站")
    return job


def _run_get_job_match(db: Session, payload: GetJobMatchInput) -> ActionOutcome:
    from datetime import UTC, datetime

    job = _job_or_not_found(db, payload.job_id)
    row = latest_match(db, payload.job_id)
    if row is None:
        # 与真实 GET /match-analysis 的「未分析空壳」同形，且过 http.response_model（JobMatchOut）。
        now = datetime.now(UTC)
        empty_out = JobMatchOut(
            id=0,
            job_id=job.id,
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
        return ActionOutcome(
            summary="该岗位还没有匹配分析",
            text="尚未生成匹配分析，可让助手对该岗位运行 analyze_job_match。",
            changed=False,
            data=empty_out.model_dump(mode="json"),
        )
    result = JobMatchResult.model_validate(row.result)
    # data 对齐 JobMatchOut 包装形状（供 HttpRoute response_model 校验）；text 只放定性结论给模型。
    out = JobMatchOut.model_validate(row).model_dump(mode="json")
    return ActionOutcome(
        summary=f"已读到岗位「{row.job_title}」的匹配结论",
        text=result.model_dump_json(),
        changed=False,
        data=out,
    )


def _run_analyze_job_match(db: Session, payload: AnalyzeJobMatchInput) -> ActionOutcome:
    job = _job_or_not_found(db, payload.job_id)
    try:
        profile, profile_text, resume_text = match_source_texts(
            db, job, resume_id=payload.resume_id
        )
    except ValueError as exc:
        raise ActionError("invalid_request", str(exc)) from exc
    if profile_is_empty(profile) and not resume_text.strip():
        raise ActionError("invalid_request", "个人资料为空，无法做匹配分析")

    source = match_source_snapshot(db, job, payload.resume_id, personal_text=profile_text)
    config = get_llm_config(db)
    configured = bool(config.base_url.strip() and config.model.strip())
    job_input = job_payload(job)

    if not configured:
        result = local_match_result(job_input)
        model_name = ""
    else:
        provider = create_provider(config)
        try:
            result = _run_coroutine_sync(
                analyze_match_with_retry(provider, job_input, profile_text, resume_text)
            )
        except LLMError as exc:
            raise ActionError("unavailable", f"生成匹配分析失败：{exc}") from exc
        except Exception as exc:  # noqa: BLE001 - 外部模型异常统一收敛为可读错误
            raise ActionError("unavailable", "生成匹配分析失败，请稍后重试") from exc
        model_name = config.model

    result = result.model_copy(update={"source": source})
    persist_match_in_new_session(payload.job_id, result, model=model_name)
    return _qualitative_outcome(
        result,
        summary=f"已保存岗位「{job.title}」的匹配分析",
        changed=True,
    )


def _preview_analyze_job_match(db: Session, payload: AnalyzeJobMatchInput) -> WritePreview:
    from ...assistant_tools.authorization import FieldChange, WritePreview

    job = _job_or_not_found(db, payload.job_id)
    target = job.title
    changes = [
        FieldChange(field="岗位", before=None, after=target),
    ]
    if payload.resume_id is not None:
        changes.append(FieldChange(field="简历", before=None, after=f"#{payload.resume_id}"))
    return WritePreview(
        target=target,
        scope="生成并保存一份岗位匹配分析（不改动简历与资料）",
        changes=changes,
    )


_ACTIONS: dict[str, ActionSpec] | None = None


def match_tools_actions() -> dict[str, ActionSpec]:
    global _ACTIONS
    if _ACTIONS is not None:
        return _ACTIONS
    Permission = permission_enum()
    if _ACTIONS is not None:
        return _ACTIONS

    get_job_match = ActionSpec(
        name="get_job_match",
        description=(
            "读取某岗位最近一次已保存的匹配分析（硬性门槛、核心能力、加分项的定性结论、"
            "准入判断与建议要点）。用户问「这个岗位和我匹不匹配」「之前的匹配分析怎么说」时用它。"
            "匹配度只有五类定性结论，没有分数或百分比；回答里不要编数字评分。"
        ),
        input_model=GetJobMatchInput,
        permission=Permission.READ_ONLY,
        run=_run_get_job_match,
        service_entry="apply._match.latest_match",
        http=HttpRoute(
            "GET",
            "/api/jobs/{job_id}/match-analysis",
            JobMatchOut,
            tags=("job-match",),
        ),
    )
    analyze_job_match = ActionSpec(
        name="analyze_job_match",
        description=(
            "对指定岗位（可指定简历）生成一份匹配分析并保存到本地：逐条核对硬性门槛与"
            "核心能力，给出准入判断与优化建议。结果只回五类定性结论，不出分数。"
            "需要调用模型，可能耗时数秒；未配置模型时退化为本地规则结论。"
        ),
        input_model=AnalyzeJobMatchInput,
        permission=Permission.REVERSIBLE_WRITE,
        run=_run_analyze_job_match,
        preview=_preview_analyze_job_match,
        service_entry="apply._match.persist_match_in_new_session",
        http=HttpRoute(
            "POST",
            "/api/jobs/{job_id}/match-analysis",
            JobMatchResult,
            tags=("job-match",),
            # 真实路由的 force / resume_id 是 Query 参数（POST 无 body）：路由契约必须一致，
            # 否则 as_route 会把 URL 上的 ?force=true 静默忽略（W18 P1-2）。
            query_parameters=("force", "resume_id"),
        ),
    )
    _ACTIONS = {
        get_job_match.name: get_job_match,
        analyze_job_match.name: analyze_job_match,
    }
    return _ACTIONS


def actions() -> dict[str, ActionSpec]:
    return match_tools_actions()


__all__ = ["AnalyzeJobMatchInput", "GetJobMatchInput", "actions", "match_tools_actions"]
