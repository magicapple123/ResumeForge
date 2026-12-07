# SPDX-License-Identifier: Apache-2.0
"""简历 AI 编辑端点（域⑥）：岗位化修改建议与按指令修订。

从原 ``api/resumes.py`` 原样搬运。**patch 锚点契约**：测试通过
``monkeypatch.setattr("app.api.resumes.create_provider" / "…get_llm_config", …)`` 在**包
命名空间**替换这两个符号，因此本模块对它们的读取必须是调用期的 ``_api.<name>`` 属性
访问（``from app.api import resumes as _api``），**禁止** from-import 具名绑定。
"""

import asyncio
import logging
from dataclasses import dataclass
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.api import resumes as _api  # patch 锚点：调用期从包命名空间读取

from ...database import get_db
from ...models.job import Job
from ...models.resume import ResumeRecord
from ...runtime.blocking import run_sync
from ...schemas.job import JobOut
from ...schemas.resume import (
    ResumeOut,
    ResumeReviseRequest,
    ResumeSuggestionsOut,
)
from ...schemas.resume_append import (
    AppendProfileEntriesOut,
    AppendProfileEntriesRequest,
)
from ...services import trash
from ...services.llm import usage_ledger
from ...services.llm.base import LLMError
from ...services.model_context_windows import configured_model_window
from ...services.profile.ai_profile import load_ai_profile
from ...services.resume import document_io, fact_locks, suggestion_history
from ...services.resume.document_identity import sanitize_document_ids
from ...services.resume.document_revision import (
    REVISION_NOT_APPLIED_CODE,
    RevisionNotApplied,
)
from ...services.resume.document_save import (
    RevisionConflict,
    revision_conflict_response,
    save_ai_revision,
)
from ...services.resume.resume_profile_append import (
    AppendError,
    append_profile_entries,
)
from ...services.resume.resume_prompt_budget import derive_resume_prompt_chars
from ...services.resume.resume_revision import revise_resume
from ...services.resume.resume_suggestions import generate_suggestions, measure_resume_prompt_budget
from ._shared import _to_resume_out

logger = logging.getLogger(__name__)

router = APIRouter()


@dataclass(frozen=True)
class _SuggestionsPrep:
    """建议入口的冻结输入：简历正文、岗位快照、资料投影与调用器，全是纯数据。

    模型调用（10–60 秒）期间不持有请求 Session，也不把任何 ORM 行带过 await 边界。
    """

    job_id: int
    job_title: str
    company: str
    resume: dict
    job_out: JobOut
    profile: Any
    provider: Any
    # #20：按当前模型窗口推导的简历正文字符上限（保底 12_000 / 封顶 60_000）。
    char_limit: int


def _prepare_suggestions(
    db: Session,
    resume_id: int,
    *,
    load_llm_config,
    create_provider,
) -> _SuggestionsPrep:
    """建议入口的同步准备段：校验简历/岗位、取模型配置、投影资料与正文，然后归还连接。

    ``load_llm_config`` / ``create_provider`` 由调用方从 ``app.api.resumes`` 包命名空间
    调用期读取后传入，保住 test_resume_suggestions 的 monkeypatch 契约。
    """
    record = db.get(ResumeRecord, resume_id)
    if record is None or trash.is_deleted(record):
        raise HTTPException(status_code=404, detail="简历记录不存在或已被删除")
    if record.job_id is None:
        raise HTTPException(status_code=400, detail="这份简历没有关联的岗位，无法生成岗位化建议")
    job = db.get(Job, record.job_id)
    if job is None or trash.is_deleted(job):
        raise HTTPException(status_code=400, detail="关联岗位已被删除，无法生成岗位化建议")
    config = load_llm_config(db)
    if not config.base_url or not config.model:
        raise HTTPException(status_code=400, detail="尚未配置大模型 API")
    try:
        # 建议也是"读我的资料"的 AI 功能：当前组 + 去隐藏（与匹配/助手同一口径）。
        profile = load_ai_profile(db)
        resume, _conversion = document_io.document_for_record(db, record)
        job_out = JobOut.model_validate(job)
        return _SuggestionsPrep(
            job_id=job.id,
            job_title=job.title,
            company=job.company,
            resume=resume,
            job_out=job_out,
            profile=profile,
            provider=create_provider(config),
            char_limit=derive_resume_prompt_chars(configured_model_window(config).tokens),
        )
    finally:
        db.close()


@router.post("/{resume_id}/suggestions", response_model=ResumeSuggestionsOut)
async def suggest_resume_edits(resume_id: int, db: Session = Depends(get_db)):
    """按需生成当前简历针对关联岗位的修改建议，不修改简历内容。"""
    try:
        # 经包命名空间调用期读取，保住 test_resume_suggestions 对
        # app.api.resumes.get_llm_config / create_provider 的 patch 契约。
        prep = await run_sync(
            _prepare_suggestions,
            db,
            resume_id,
            load_llm_config=_api.get_llm_config,
            create_provider=_api.create_provider,
        )
        suggestions = await generate_suggestions(
            prep.provider,
            prep.resume,
            prep.job_out,
            prep.profile,
            max_chars=prep.char_limit,
        )
    except HTTPException:
        # 404/400 是入参或归属问题，不能被下面的"生成失败"兜底改成 502。
        raise
    except LLMError as exc:
        logger.warning("简历岗位建议生成失败：%s", exc)
        raise HTTPException(status_code=502, detail=f"生成修改建议失败：{exc}") from exc
    except Exception as exc:  # noqa: BLE001 - 为用户提供可理解的失败提示
        logger.exception("简历岗位建议发生内部错误")
        raise HTTPException(status_code=502, detail="生成修改建议失败") from exc
    budget = measure_resume_prompt_budget(prep.resume, prep.char_limit)
    # 生成成功且拿到非空建议才落历史；失败 / 异常在上面已提前抛出，不会走到这里。
    # 历史是增强项：写失败由服务层吞掉并记日志，不影响本次建议返回。
    if suggestions:
        await run_sync(
            suggestion_history.record_internal,
            db,
            resume_id=resume_id,
            job_id=prep.job_id,
            job_title=prep.job_title,
            company=prep.company,
            suggestions=[item.model_dump(mode="json") for item in suggestions],
            chars=budget["chars"],
            limit=budget["limit"],
            can_adopt=budget["can_adopt"],
            top_section=budget["top_section"],
        )
    return ResumeSuggestionsOut(
        job_id=prep.job_id,
        job_title=prep.job_title,
        company=prep.company,
        suggestions=suggestions,
        **budget,
    )


@router.get("/{resume_id}/suggestions/history")
def list_suggestion_history(
    resume_id: int, limit: int | None = None, db: Session = Depends(get_db)
):
    """只读回看该简历历次生成的岗位优化建议；不触发模型，不提供采纳。

    简历不存在 / 已硬删 / 在回收站一律 404；历史行保留在库中，恢复简历后仍可查看。
    ``limit`` 夹在 1..20，默认 20。
    """
    items = suggestion_history.list_internal(db, resume_id, limit=limit)
    return {"items": items}


REVISION_NOT_APPLIED_DETAIL = "模型没有执行这条修改要求，正文未改动"


def _blocked_fields(
    db: Session, record_id: int, instruction: str, targets: list[dict]
) -> list[dict]:
    """把"用户点名的事实值"与"这份简历上已有的事实锁"合并成一份可展示清单。

    两路合并的原因：前者说明用户想改什么（模型没说，只能从要求里认出来），后者说明
    服务端确实锁了什么。只给其中一路，用户都会觉得"列出来的不是我提的那一项"。
    """
    fields = list(targets)
    seen = {str(item.get("path") or "") for item in fields}
    for lock in fact_locks.list_fact_locks(db, record_id):
        if not lock.locked_value or lock.locked_value not in instruction:
            continue
        if lock.path in seen:
            continue
        seen.add(lock.path)
        fields.append(
            {
                "path": lock.path,
                "label": lock.label or lock.field,
                "value": lock.locked_value[:200],
                "kind": lock.lock_kind,
            }
        )
    return fields


def _not_applied_response(fields: list[dict]) -> JSONResponse:
    """「模型没有执行」的明确响应：409 + 业务码 + 被挡住的字段。

    不能回 200：正文一个字都没改却报成功，用户无法判断是"被拦了"还是"没生效"。
    """
    return JSONResponse(
        status_code=409,
        content={
            "detail": REVISION_NOT_APPLIED_DETAIL,
            "code": REVISION_NOT_APPLIED_CODE,
            "blocked_fields": fields,
        },
    )


@dataclass(frozen=True)
class _RevisionPrep:
    """修订入口的冻结输入：正文、原始文档、记录的排版口径与调用器。

    模型调用期间不持有请求 Session；``resume``/``format_config`` 是**调用前**的快照，
    事实锁的 ``old_content`` 与落库归一化都用这一份，避免"模型跑了三十秒，基线却变了"。
    """

    record_id: int
    language: str | None
    format_config: dict
    job_out: JobOut | None
    resume: dict
    provider: Any
    # #20：按当前模型窗口推导的简历正文字符上限（保底 12_000 / 封顶 60_000）。
    char_limit: int


def _prepare_revision(
    db: Session, resume_id: int, *, load_llm_config, create_provider
) -> _RevisionPrep:
    """修订入口的同步准备段：校验简历/岗位、取模型配置、读正文，然后归还请求连接。

    关联岗位被删不该挡住修订（修订只需要简历本身，岗位只是可选上下文），所以这里把
    ``job_out`` 退成 ``None`` 而不是抛错。``load_llm_config`` / ``create_provider`` 由
    调用方从包命名空间调用期读取后传入，保住 test_resume_revision 的 patch 契约。
    """
    record = db.get(ResumeRecord, resume_id)
    if record is None or trash.is_deleted(record):
        raise HTTPException(status_code=404, detail="简历记录不存在或已被删除")
    job = db.get(Job, record.job_id) if record.job_id is not None else None
    if record.job_id is not None and (job is None or trash.is_deleted(job)):
        job = None

    config = load_llm_config(db)
    if not config.base_url or not config.model:
        raise HTTPException(status_code=400, detail="尚未配置大模型 API")
    try:
        resume, _conversion = document_io.document_for_record(db, record)
        return _RevisionPrep(
            record_id=record.id,
            language=record.language,
            # 排版口径按值快照：模型返回后仍要用"这次修订开始时"的语言与纸面参数归一化。
            format_config=dict(record.format_config or {}),
            job_out=JobOut.model_validate(job) if job is not None else None,
            resume=resume,
            provider=create_provider(config),
            char_limit=derive_resume_prompt_chars(configured_model_window(config).tokens),
        )
    finally:
        db.close()


def _record_revision_usage(db: Session, *, record_id: int, provider: Any, scope: dict) -> None:
    """记一条手工用量账（未知 token 落 NULL，不臆造）；失败只记日志。

    修订是**唯一保留手工记账**的端点：它需要把 resume_id 关联到用量行；自动记账
    （中间件 + provider 上报）对 /revise 路径已关闭，避免同一次调用落两条。
    """
    masked = scope.get("masked")
    budget = scope.get("budget")
    try:
        usage_ledger.record_provider_usage(
            db,
            task=usage_ledger.TASK_RESUME_REVISE,
            provider=provider,
            resume_id=record_id,
            input_scope=str(scope.get("input_scope") or ""),
            masked=masked if isinstance(masked, bool) else None,
            language=str(scope.get("language") or ""),
            budget=budget if isinstance(budget, int) else None,
        )
    except Exception:  # noqa: BLE001 - 账本不能反向破坏保存成功的结果
        logger.warning("模型用量记录失败 record_id=%s", record_id, exc_info=True)


def _apply_revision(
    db: Session,
    *,
    record_id: int,
    sanitized: dict,
    old_content: dict,
    language: str | None,
    format_config: dict,
    base_revision: int | None,
    provider: Any,
    scope: dict,
) -> ResumeOut | None:
    """修订的落库段：事实锁校验 → 条件写 → 用量记账 → 响应装配（一个 worker 里做完）。

    顺序与改造前逐条一致，任何一步都不提前写库：

    1. ``enforce_ai_content`` 是**落库前**的服务端硬校验（不是提示词约束），有违规就
       一个字段都不写并抛 ``FactLockError``（路由映射 409）；
    2. ``save_ai_revision`` 用 ``base_revision`` 条件写——模型调用期间别处保存过就丢弃
       本次结果（``RevisionConflict`` → 409），不覆盖别人刚存的正文；
    3. 记录已被删（``outcome is None``）返回 ``None``，路由映射 404。
    """
    record = db.get(ResumeRecord, record_id)
    if record is None:
        return None
    # W12 事实锁：AI 可以改表达，不能改姓名/机构/时间/数字/职责边界。
    fact_locks.enforce_ai_content(db, record, sanitized, old_content=old_content)
    outcome = save_ai_revision(
        db,
        record_id=record_id,
        # 落库的永远是 v2：修订算法产出的 v1 内容在写回前统一转换（带当前方案定义）。
        content=document_io.prepare_document_for_save(
            sanitized,
            language=language,
            format_config=format_config,
            custom_fields=document_io.custom_field_definitions(db),
        ),
        fact_annotations=[],
        base_revision=base_revision,
    )
    if outcome is None:  # 竞态：模型跑完这一行已被删
        return None
    _record_revision_usage(db, record_id=record_id, provider=provider, scope=scope)
    return _to_resume_out(outcome.record, db)


@router.post("/{resume_id}/revise", response_model=ResumeOut)
async def revise_existing_resume(
    resume_id: int, payload: ResumeReviseRequest, db: Session = Depends(get_db)
):
    """按用户指令修订简历并更新当前记录。

    指令为空 = 整体重新生成（事实口径不变，表达重写）；非空 = 只改提出的部分。
    修订**不新建记录**：预览界面里的"这份简历"始终是同一条记录，用户不满意时
    可以继续改或手动调整。旧的内容告警基于修订前的正文，一并清空。
    """
    prep = await run_sync(
        _prepare_revision,
        db,
        resume_id,
        # 经包命名空间调用期读取，保住 test_resume_revision 对
        # app.api.resumes.get_llm_config / create_provider 的 patch 契约（FakeProvider 演练）。
        load_llm_config=_api.get_llm_config,
        create_provider=_api.create_provider,
    )
    try:
        revised = await revise_resume(
            prep.provider,
            prep.resume,
            prep.job_out,
            payload.instructions,
            max_chars=prep.char_limit,
        )
    except RevisionNotApplied as exc:
        # 模型回了一堆空 updates（或原值不动）——不能再当成"没什么要改的"落库并报成功。
        logger.info("AI 修订未执行 record_id=%s fields=%s", resume_id, len(exc.targets))
        # 读已有事实锁要查库：清单在 worker 里拼好再带回，别在事件循环上查。
        fields = await run_sync(
            _blocked_fields, db, prep.record_id, payload.instructions, exc.targets
        )
        return _not_applied_response(fields)
    except fact_locks.FactLockError as exc:
        return fact_locks.fact_lock_conflict_response(exc.violations)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except LLMError as exc:
        logger.warning("简历修订失败：%s", exc)
        raise HTTPException(status_code=502, detail=f"修订简历失败：{exc}") from exc
    except Exception as exc:  # noqa: BLE001 - 为用户提供可理解的失败提示
        logger.exception("简历修订发生内部错误")
        raise HTTPException(status_code=502, detail="修订简历失败") from exc

    # 模型可能回显或臆造对象标识；这里**丢弃不合法的**而不是 422——AI 不是可以回
    # 错误码的客户端，整份修订因为一个 id 被拒会让用户白等一次生成。
    sanitized = (
        revised if isinstance(revised, dict) else sanitize_document_ids(revised.model_dump()) or {}
    )

    # #35：手工记账也必须带上数据边界四字段——自动记账那条路已经从 ContextVar 读它们，
    # 这里不显式传就会留下一条 input_scope 为空的空洞记录。ContextVar 只能在事件循环上
    # 读（worker 里读到的是副本），所以读在这里、落库在 worker 里。
    scope = usage_ledger.ambient_scope()
    try:
        # 落库是这次请求的终态写：用 ``asyncio.shield`` 包住，客户端在模型已经跑完
        # 之后断开也不能把结果丢掉（token 已经付过，用户下次打开要看到它）。
        result = await asyncio.shield(
            run_sync(
                _apply_revision,
                db,
                record_id=prep.record_id,
                sanitized=sanitized,
                old_content=prep.resume,
                language=prep.language,
                format_config=prep.format_config,
                base_revision=payload.base_revision,
                provider=prep.provider,
                scope=scope,
            )
        )
    except fact_locks.FactLockError as exc:
        logger.info(
            "AI 修订被事实锁拒绝 record_id=%s locks=%s", prep.record_id, len(exc.violations)
        )
        return fact_locks.fact_lock_conflict_response(exc.violations)
    except RevisionConflict as exc:
        logger.warning(
            "AI 修订因版本冲突被丢弃 record_id=%s current=%s", resume_id, exc.current_revision
        )
        return revision_conflict_response(exc.current_revision)
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001 - 为用户提供可理解的失败提示
        logger.exception("简历修订发生内部错误")
        raise HTTPException(status_code=502, detail="修订简历失败") from exc
    if result is None:  # 竞态：模型跑完这一行已被删
        raise HTTPException(status_code=404, detail="简历记录不存在或已被删除")
    return result


@router.post("/{resume_id}/append-profile-entries", response_model=AppendProfileEntriesOut)
def append_entries_to_resume(
    resume_id: int,
    payload: AppendProfileEntriesRequest,
    db: Session = Depends(get_db),
):
    """3-A：把覆盖度清单里点名的资料条目**确定性**补进目标分区（不调模型）。

    与 ``/revise`` 的分工：修订协议只能改写**已有字段的值**，不能新增条目或分区，所以
    "整条资料没写进简历"这一类要求必须走这里。做法见 ``resume_profile_append``：
    按生成时同一份投影写出条目、按身份名去重、走 ``save_content`` 推进版本，再把刚补入
    的几条从 ``coverage_notes`` 里摘掉（不清空 rationale / fact_annotations）。

    同步端点：全程没有模型调用，纯本地读投影 + 一次条件写，不需要 async。
    """
    try:
        outcome = append_profile_entries(
            db,
            record_id=resume_id,
            section_key=payload.section_key,
            entry_ids=payload.entry_ids,
            expected_revision=payload.base_revision,
        )
    except AppendError as exc:
        # 可解释的失败（资料已删除 / 组不匹配 / 分区不在当前组 / 结构校验失败）：
        # 回业务码而不是 500，前端才能给出"去制作台"或"切回资料组"的具体引导。
        logger.info(
            "补入资料条目被拒绝 record_id=%s code=%s detail=%s", resume_id, exc.code, exc.detail
        )
        return JSONResponse(
            status_code=exc.status_code,
            content={"detail": exc.detail, "code": exc.code},
        )
    except RevisionConflict as exc:
        return revision_conflict_response(exc.current_revision)
    return AppendProfileEntriesOut(
        resume=_to_resume_out(outcome.record, db),
        appended=outcome.appended,
        skipped=outcome.skipped,
    )
