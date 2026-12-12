"""Q-10 解析域任务 handler（#14 URL 批量 / #18 OCR / #19 资料·网申解析 / #20 JD 解析 / #23 调研）。

模块归属：本文件**只**放解析相关 kind。

这些入口的共同点：**输入是用户刚粘贴/上传的材料，产出是"待确认的草稿"**——没有业务表
可落（或落点已是另一条成熟链路），所以结果一律随 ``result_ref`` 交回，前端领域 store
（``features/*/*Store.ts``）在模块顶层注册 sink 认领。**本文件不写任何业务表**，
除非那条链路本来就有落库职责（调研写知识库/历史、外部简历写新版本）。

形态与 ``ai_task_handlers_q10.py`` 的 ``handle_claims_draft`` 逐字同款：

1. 从 ``ctx.payload`` 收输入摘要 → pydantic 校验（失败抛 :class:`AiTaskHandlerError`）；
2. ``ctx.set_progress`` 报阶段 → ``ctx.check_canceled()`` 检查点；
3. 真正耗时的那一段经 ``ctx.drive`` 驱动——**取消才能跨线程打断挂起的模型调用**
   （只 set 事件停不掉挂在 socket read 上的 ``await``）；
4. 成功时 ``ctx.set_result(dict)``；可预期失败抛 ``AiTaskHandlerError``，被取消抛
   ``AiTaskCanceled``（都由执行器统一收尾，handler 不写终态）。

**取消的分寸（如实说明，别谎称已终止）**：

- ``jd_parse`` / ``profile_parse`` / ``webform_parse`` / ``research_run``：模型调用与
  检索都是 ``await``，``ctx.drive`` 的跨线程中止能真正打断它们；
- ``external_ocr``：**OCR 段（第三方引擎、线程池里的同步长连接）无法硬中止**——取消
  只能保证"不再进入 LLM 段"、并且丢弃已经读出来的结果（不落库）。前端在停按钮旁
  保留原有诚实文案（``ocrScan.stopNote``），不声称 OCR 已停。
"""

from __future__ import annotations

import logging
from typing import Any

from pydantic import ValidationError

from ..models.ai_task import (
    AI_TASK_KIND_EXTERNAL_OCR,
    AI_TASK_KIND_JD_PARSE,
    AI_TASK_KIND_PROFILE_PARSE,
    AI_TASK_KIND_RESEARCH_RUN,
    AI_TASK_KIND_WEBFORM_PARSE,
)
from ..schemas.job import JobTextParseRequest
from ..schemas.profile import ProfileTextParseRequest
from ..schemas.research import ResearchCompanyRequest
from ..schemas.webform import WebFormExtraProfileParseIn
from .ai_task_registry import (
    AiTaskHandlerError,
    handler_payload_field,
    register_ai_task_handler,
)

logger = logging.getLogger(__name__)


def _input_dict(ctx: Any, keys: tuple[str, ...]) -> dict[str, Any]:
    """按白名单取输入字段：``None`` 的键不传（让 pydantic 用自己的默认值）。"""
    return {
        key: value for key in keys if (value := handler_payload_field(ctx.payload, key)) is not None
    }


def _positive_int(value: Any) -> int | None:
    """把可能是 str/int 的标识收敛成正整数；其余（bool、负数、脏串）一律 ``None``。"""
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value if value > 0 else None
    if isinstance(value, str):
        text = value.strip()
        if text.isdigit():
            parsed = int(text)
            return parsed if parsed > 0 else None
    return None


def _drive_and_take(ctx: Any, coro_factory) -> Any:
    """把一段协程交给 ``ctx.drive`` 跑完，取出它写进闭包的结果。"""
    box: dict[str, Any] = {}
    ctx.drive(coro_factory(box))
    return box.get("out")


# ===== #20 JD 粘贴解析 =====


def handle_jd_parse(ctx: Any) -> None:
    """把一段（或多份）招聘信息解析成岗位草稿；不落库。

    payload: ``{"text": str, "images": [...], "documents": [...], "mode": "multi"|"single"}``。
    结果：``result_ref = {"items": [草稿], "parse_engine": str, "warnings": [...]}``。

    **图片/文档随 payload 一起发**：任务要在"页面已关掉"之后继续跑，识别输入必须
    完整躺在服务端，不能只留一个没人再发的连接。
    """
    from .job.job_text_parse_service import (
        JobParseInputError,
        parse_multiple_job_text,
        parse_single_job_text,
        prepare_parse_llm,
    )

    mode = str(handler_payload_field(ctx.payload, "mode") or "multi")
    try:
        request = JobTextParseRequest.model_validate(
            _input_dict(ctx, ("text", "images", "documents"))
        )
    except ValidationError as exc:
        raise AiTaskHandlerError("缺少招聘信息或截图、文档") from exc

    ctx.set_progress(10, "正在准备招聘信息解析")
    ctx.check_canceled()
    ctx.set_progress(35, "正在识别招聘信息")
    parser = parse_single_job_text if mode == "single" else parse_multiple_job_text
    # 准备段与 HTTP 路由同一套：handler 自己就在 worker 线程里，直接同步调即可
    # （``prepare_parse_llm`` 会读配置、取 provider 并关掉这个会话）。
    setup = prepare_parse_llm(ctx.session)

    async def run(box: dict[str, Any]) -> None:
        box["out"] = await parser(request, setup)

    try:
        out = _drive_and_take(ctx, run)
    except JobParseInputError as exc:
        raise AiTaskHandlerError(str(exc)) from exc
    if out is None:
        raise AiTaskHandlerError("没有返回岗位解析结果")
    ctx.check_canceled()
    ctx.set_progress(95, "岗位解析完成")
    if mode == "single":
        ctx.set_result(
            {
                "items": [out.model_dump()],
                "parse_engine": out.parse_engine,
                "warnings": list(out.warnings),
            }
        )
        return
    ctx.set_result(
        {
            "items": [item.model_dump() for item in out.items],
            "parse_engine": out.parse_engine,
            "warnings": list(out.warnings),
        }
    )


# ===== #18 外部简历识别（OCR + 模型结构化） =====


def handle_external_ocr(ctx: Any) -> None:
    """把扫描件 / 图片型外部简历识别成文字，写成 ``source=recognize`` 的新版本。

    payload: ``{"external_resume_id": int}``。
    结果：``result_ref = {"external_resume_id": id, "text_chars": n, "parser": str}``
    （正文在业务表里，前端按 id 重读详情即可）。

    **取消的分寸**：LLM/视觉段经 ``ctx.drive`` 可被跨线程打断；OCR 段是第三方同步
    长连接，取消只能让它跑完再丢弃结果——不落新版本、不写库。别把这里说成"OCR 已终止"。
    """
    from ..models.external_resume import ExternalResume
    from . import trash
    from .external_resume_recognize import (
        persist,
        read_source,
        recognize_source,
    )
    from .external_resume_versions import RevisionFileMissing
    from .llm import create_provider
    from .llm.base import LLMError
    from .llm_settings import get_llm_config
    from .ocr.policy import load_ocr_context
    from .text_extraction import llm_is_configured

    resume_id = _positive_int(handler_payload_field(ctx.payload, "external_resume_id"))
    if resume_id is None:
        raise AiTaskHandlerError("缺少外部简历标识")
    session = ctx.session
    row = session.get(ExternalResume, resume_id)
    if row is None or trash.is_deleted(row):
        raise AiTaskHandlerError("外部简历不存在或已被删除")
    if (row.text or "").strip():
        raise AiTaskHandlerError("这份简历已有文字，无需再次识别")

    ctx.set_progress(8, "正在读取识别配置")
    ocr = load_ocr_context(session)
    config = get_llm_config(session)
    vision_ready = llm_is_configured(config)
    if not ocr.configured and not vision_ready:
        raise AiTaskHandlerError("尚未配置识别模型")
    provider = create_provider(config) if vision_ready else None
    try:
        name, raw = read_source(session, row)
    except RevisionFileMissing as exc:
        raise AiTaskHandlerError(str(exc)) from exc

    ctx.check_canceled()
    ctx.set_progress(25, "正在识别扫描件文字")
    box: dict[str, Any] = {}

    async def run() -> None:
        box["out"] = await recognize_source(name, raw, provider=provider, ocr=ocr)

    try:
        ctx.drive(run())
    except ValueError as exc:
        raise AiTaskHandlerError(str(exc)) from exc
    except LLMError as exc:
        logger.warning("外部简历识别文字失败 resume_id=%s：%s", resume_id, exc)
        raise AiTaskHandlerError(f"识别文字失败：{exc}") from exc
    material = box.get("out")
    if material is None:
        raise AiTaskHandlerError("识别文字失败")

    # 取消发生在 OCR 之后、落库之前：不写半截版本，如实按取消收尾。
    ctx.check_canceled()
    ctx.set_progress(85, "正在保存识别结果")
    revision, warnings, parser = persist(session, row, material)
    session.commit()
    ctx.set_result(
        {
            "external_resume_id": resume_id,
            "revision_id": int(revision.id),
            "text_chars": len(material.text.strip()),
            "parser": parser,
            "warnings": list(warnings),
        }
    )


# ===== #19 个人资料文本解析 =====


def handle_profile_parse(ctx: Any) -> None:
    """把粘贴的资料文本（或截图、文档）解析成资料字段草稿；不写库。

    payload: ``{"text": str, "images": [...], "documents": [...]}``。
    结果：资料草稿（含 ``sections`` 目录草稿）原样随 ``result_ref`` 回来。
    """
    from .profile.profile_text_parse import (
        ProfileParseInputError,
        parse_profile_text_draft,
    )
    from .profile.profile_text_parse import (
        prepare_materials as prepare_profile_materials,
    )
    from .profile.profile_text_parse import (
        prepare_parse_llm as prepare_profile_parse_llm,
    )

    try:
        request = ProfileTextParseRequest.model_validate(
            _input_dict(ctx, ("text", "images", "documents"))
        )
    except ValidationError as exc:
        raise AiTaskHandlerError("缺少可识别的资料文本或截图、文档") from exc

    ctx.set_progress(10, "正在准备资料识别")
    ctx.check_canceled()
    ctx.set_progress(35, "正在识别资料内容")

    # 与 HTTP 路由同口径：**先**解析附件（损坏文档在这里失败，provider 不会被创建），
    # **再**备 provider。handler 自己就在 worker 线程里，两段都同步做即可。
    materials = prepare_profile_materials(request)
    setup = prepare_profile_parse_llm(ctx.session)

    async def run(box: dict[str, Any]) -> None:
        box["out"] = await parse_profile_text_draft(request, materials, setup)

    try:
        out = _drive_and_take(ctx, run)
    except ProfileParseInputError as exc:
        raise AiTaskHandlerError(str(exc)) from exc
    if out is None:
        raise AiTaskHandlerError("没有返回资料解析结果")
    ctx.check_canceled()
    ctx.set_progress(95, "资料识别完成")
    ctx.set_result(out.model_dump())


# ===== #19 网申资料解析 =====


def handle_webform_parse(ctx: Any) -> None:
    """把粘贴的网申资料拆成 ``values`` / ``custom`` 草稿；不写库。

    payload: ``{"text": str, "images": [...], "documents": [...]}``。
    """
    from .webform.extra_profile_parse import (
        WebformParseInputError,
        parse_extra_profile_text_draft,
    )
    from .webform.extra_profile_parse import (
        prepare_parse_llm as prepare_webform_parse_llm,
    )

    try:
        request = WebFormExtraProfileParseIn.model_validate(
            _input_dict(ctx, ("text", "images", "documents"))
        )
    except ValidationError as exc:
        raise AiTaskHandlerError("缺少可识别的网申资料文本或截图、文档") from exc

    ctx.set_progress(10, "正在准备网申资料识别")
    ctx.check_canceled()
    ctx.set_progress(35, "正在识别网申栏目")

    # 与 HTTP 路由同口径：provider 在 worker 线程里同步备好（它会关掉这个会话）。
    provider = prepare_webform_parse_llm(ctx.session)

    async def run(box: dict[str, Any]) -> None:
        box["out"] = await parse_extra_profile_text_draft(request, provider)

    try:
        out = _drive_and_take(ctx, run)
    except WebformParseInputError as exc:
        raise AiTaskHandlerError(str(exc)) from exc
    if out is None:
        raise AiTaskHandlerError("没有返回网申资料解析结果")
    ctx.check_canceled()
    ctx.set_progress(95, "网申资料识别完成")
    ctx.set_result(out.model_dump())


# ===== #23 公司调研 =====


def handle_research_run(ctx: Any) -> None:
    """跑一次公司调研（卡片 + 联网简报），结果落知识库与历史表。

    payload 同 ``ResearchCompanyRequest`` 的全部字段（``company`` / ``role`` / ``jd`` /
    ``deep`` / ``job_id`` / ``parts``）。``jd`` 只在任务 payload 里过一手，**不落业务表**
    ——调研服务本来就只把它塞进提示词的 ``<JD>`` 区段。

    结果：``result_ref = {"company": str, "knowledge_entry_id": int | None,
    "result": {…整屏调研…}}``（页面关掉再回来也能重画）。
    """
    from .job.company_research import load_research_runtime
    from .job.company_research_run import run_company_research

    try:
        request = ResearchCompanyRequest.model_validate(
            _input_dict(ctx, ("company", "role", "jd", "deep", "job_id", "parts"))
        )
    except ValidationError as exc:
        raise AiTaskHandlerError("公司名不能为空，JD 也不能过长") from exc

    # 与 HTTP 路由同口径：配置快照在 worker 线程里同步解好再传（它会关掉这个会话）。
    runtime = load_research_runtime(ctx.session, api_key=None)

    async def run(box: dict[str, Any]) -> None:
        box["out"] = await run_company_research(request, runtime, progress=ctx.set_progress)

    ctx.set_progress(5, "正在准备调研")
    ctx.check_canceled()
    try:
        out = _drive_and_take(ctx, run)
    except ValueError as exc:
        raise AiTaskHandlerError(str(exc)) from exc
    if out is None:
        raise AiTaskHandlerError("调研没有返回结果")
    ctx.check_canceled()
    entry = out.get("knowledge_entry") or {}
    ctx.set_result(
        {
            "company": out.get("company") or request.company,
            "knowledge_entry_id": entry.get("id") if isinstance(entry, dict) else None,
            # 哪条路跑过：前端据此区分"整屏替换"与"只重跑简报后的合并"。
            "parts": list(request.parts),
            "result": out,
        }
    )


register_ai_task_handler(AI_TASK_KIND_JD_PARSE, handle_jd_parse)
register_ai_task_handler(AI_TASK_KIND_EXTERNAL_OCR, handle_external_ocr)
register_ai_task_handler(AI_TASK_KIND_PROFILE_PARSE, handle_profile_parse)
register_ai_task_handler(AI_TASK_KIND_WEBFORM_PARSE, handle_webform_parse)
register_ai_task_handler(AI_TASK_KIND_RESEARCH_RUN, handle_research_run)

__all__ = [
    "handle_external_ocr",
    "handle_jd_parse",
    "handle_profile_parse",
    "handle_research_run",
    "handle_webform_parse",
]
