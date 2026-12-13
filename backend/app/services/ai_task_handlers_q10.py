# SPDX-License-Identifier: Apache-2.0
"""Q-10：AI 生成入口的统一任务化执行体（批次 1）。

本模块是 ``ai_task_handlers`` 的兄弟模块，导入即注册（与
``ai_task_handlers_ai_entries.py`` 同一约定）。每个 handler 只做一件事：
从任务 payload 取输入 → 在阶段边界 ``ctx.check_canceled()`` → 把异步模型调用
交给 ``ctx.drive``（跨线程可取消）→ 结果经 ``ctx.set_result`` 落 ``result_ref``。

**复用既有服务函数，不复制业务逻辑**：准备段（建 provider、读上下文）能下沉到
服务层的下沉；这里只编排任务生命周期。同步端点保留，行为不变。

取消是协作式的：``ctx.check_canceled()`` 在阶段边界、``ctx.drive`` 打断挂起的
模型调用；取消后本模块不写任何业务表（草稿类结果只随 ``result_ref`` 回来）。
"""

from __future__ import annotations

import logging
from typing import Any

from pydantic import ValidationError

from ..models.ai_task import (
    AI_TASK_KIND_AI_POLISH,
    AI_TASK_KIND_CLAIMS_DRAFT,
    AI_TASK_KIND_GREETING_PREVIEW,
    AI_TASK_KIND_MAIL_AI_DRAFT,
    AI_TASK_KIND_QUESTION_BANK,
    AI_TASK_KIND_TRACKER_PARSE,
)
from ..schemas.claim import ClaimDraftRequest
from ..services import trash
from ..services.claim_draft import draft_from_text
from ..services.job.job_match import generate_greeting, job_payload
from ..services.llm import create_provider
from ..services.llm.base import BaseLLMProvider, LLMError
from ..services.mail_ai import drafts as mail_drafts
from ..services.settings_service import get_llm_config
from ..services.tracker_extract import extract_tracker_records
from .ai_task_registry import AiTaskHandlerError, handler_payload_field, register_ai_task_handler

logger = logging.getLogger(__name__)


def _text(value: Any) -> str:
    """把脏输入收敛成去空白字符串；非字符串一律按空串处理。"""
    return str(value or "").strip()


def _int_or_none(value: Any) -> int | None:
    """payload 里的 id：认得 int / 数字字符串，其余（含 bool）一律当没给。"""
    if isinstance(value, bool) or value is None:
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _bool_or(value: Any, default: bool) -> bool:
    """`include_profile` 这类开关：只有明确的布尔值才认，其它按默认值。"""
    return value if isinstance(value, bool) else default


def _str_list(value: Any) -> list[str]:
    """`existing_questions`：收敛成去空白、去空的字符串列表。"""
    if not isinstance(value, (list, tuple)):
        return []
    return [str(item).strip() for item in value if str(item).strip()]


def _per_type(value: Any) -> str:
    """题量档位只有三档（few / normal / many）：认不出来的按 normal。"""
    from ..services.interview.interview_questions import PER_TYPE_KEYS

    text = _text(value)
    return text if text in PER_TYPE_KEYS else "normal"


# ===== #24 事实台账草稿 =====


def handle_claims_draft(ctx: Any) -> None:
    """从一段资料草拟台账条目；只返回候选草稿，不落库。

    payload: ``{"category": str, "subject": str, "raw_text": str}``。
    结果：``result_ref = {"drafts": [...], "notes": [...]}``。
    """
    raw_text = _text(handler_payload_field(ctx.payload, "raw_text"))
    if not raw_text:
        raise AiTaskHandlerError("缺少原始资料，请粘贴要提取的经历或项目描述")

    try:
        request = ClaimDraftRequest(
            category=_text(handler_payload_field(ctx.payload, "category")),
            subject=_text(handler_payload_field(ctx.payload, "subject")),
            raw_text=raw_text,
        )
    except ValidationError as exc:
        raise AiTaskHandlerError("台账草稿参数无效") from exc

    ctx.set_progress(10, "正在准备台账草稿")
    provider = _provider_for_session(ctx)

    ctx.check_canceled()
    ctx.set_progress(40, "正在调用模型提取台账条目")
    box: dict[str, Any] = {}
    try:

        async def run() -> None:
            box["out"] = await draft_from_text(request, provider)

        ctx.drive(run())
    except LLMError as exc:
        raise AiTaskHandlerError(f"提取台账草稿失败：{exc}") from exc

    out = box.get("out")
    if out is None:
        raise AiTaskHandlerError("模型没有返回台账草稿")
    ctx.set_progress(100, "台账草稿已生成")
    ctx.set_result(
        {
            "drafts": [draft.model_dump() for draft in out.drafts],
            "notes": list(out.notes),
        }
    )


# ===== #21 邮件 AI 写信 =====


def handle_mail_ai_draft(ctx: Any) -> None:
    """起草可编辑邮件草稿；不自动发送、不写求职数据。

    payload 字段同 ``schemas.mail_ai.MailAiDraftIn``（mode/message_id/thread_id/
    account_id/to/subject/body_text/requirements/save_defaults）。
    结果：草稿正文/主题/外发预览/上下文随 ``result_ref`` 回来。
    """
    from ..schemas.mail_ai import MailAiDraftIn

    try:
        raw_payload = ctx.payload if isinstance(ctx.payload, dict) else None
        request = MailAiDraftIn.model_validate(raw_payload or {})
    except ValidationError as exc:
        raise AiTaskHandlerError("邮件草稿参数无效") from exc

    ctx.set_progress(10, "正在准备邮件草稿")
    ctx.check_canceled()
    ctx.set_progress(40, "正在调用模型起草邮件")

    box: dict[str, Any] = {}
    try:

        async def run() -> None:
            box["out"] = await mail_drafts.generate_draft_async(ctx.session, request)

        ctx.drive(run())
    except Exception as exc:  # noqa: BLE001 - 服务层已做结构化降级；这里只兜底
        logger.warning("邮件 AI 起草失败：%s", type(exc).__name__)
        raise AiTaskHandlerError("AI 起草暂时不可用，请检查模型配置后重试") from exc

    out = box.get("out")
    if out is None:
        raise AiTaskHandlerError("模型没有返回邮件草稿")
    ctx.set_progress(100, "邮件草稿已生成")
    ctx.set_result(
        {
            "subject": out.subject,
            "body_text": out.body_text,
            "model": out.model,
            "outbound_preview": out.outbound_preview,
            "context_used": list(out.context_used),
            "degraded": bool(out.degraded),
            "error": out.error,
        }
    )


# ===== #26 求职信预览 =====


def _provider_for_session(ctx: Any) -> BaseLLMProvider | None:
    """读模型配置建 provider；未配置返回 ``None``（调用方走本地/默认降级）。"""
    config = get_llm_config(ctx.session)
    if not (config.base_url.strip() and config.model.strip()):
        return None
    return create_provider(config)


def handle_greeting_preview(ctx: Any) -> None:
    """按岗位生成招呼语预览；不创建投递任务。

    payload: ``{"job_id": int, "item_id": int | None}``。
    结果：``result_ref = {"greeting": str, "source": str}``。
    """
    from ..models.job import Job

    job_id = handler_payload_field(ctx.payload, "job_id")
    if job_id is None:
        raise AiTaskHandlerError("缺少岗位标识")
    job = ctx.session.get(Job, int(job_id))
    if job is None or trash.is_deleted(job):
        raise AiTaskHandlerError("岗位不存在或已被删除")

    config = get_llm_config(ctx.session)
    if not (config.base_url.strip() and config.model.strip()):
        ctx.set_progress(100, "模型未配置，使用默认招呼语")
        ctx.set_result({"greeting": "", "source": "default"})
        return

    resume = None
    resume_text = ""
    try:
        from ..services.apply import apply_service

        resume = apply_service.resolve_resume(ctx.session, job.id, None)
    except Exception:  # noqa: BLE001 - 简历取不到不阻断招呼语生成
        logger.warning("招呼语预览读取简历失败，按纯岗位生成", exc_info=True)
    if resume is not None:
        import json

        resume_text = json.dumps(
            {"title": resume.title, "content": resume.content}, ensure_ascii=False
        )

    provider = create_provider(config)
    ctx.check_canceled()
    ctx.set_progress(40, "正在调用模型生成招呼语")

    box: dict[str, Any] = {}
    try:

        async def run() -> None:
            box["greeting"] = await generate_greeting(provider, job_payload(job), resume_text)

        ctx.drive(run())
    except LLMError as exc:
        raise AiTaskHandlerError(f"招呼语生成失败：{exc}") from exc

    greeting = _text(box.get("greeting"))
    if not greeting:
        raise AiTaskHandlerError("模型没有返回招呼语")
    ctx.set_progress(100, "招呼语预览已生成")
    ctx.set_result({"greeting": greeting, "source": "generated"})


# ===== #25 求职进度解析 =====


def handle_tracker_parse(ctx: Any) -> None:
    """从粘贴文本 / 截图解析投递进度条目，**连合并预览一起带回**，不写库。

    payload：``{"source_text": str, "image_data_urls": list[str]}``。
    结果：``result_ref = {"items": [...], "notes": [...], "parse_engine": "ai" | "local"}``。

    ``items`` 与同步端点 ``POST /tracker/parse`` 同形（``TrackMergePreview``：
    ``record`` / ``action`` / ``reason`` / ``current_status``）：合并计划只有
    ``preview_merges`` 一份实现，预览说什么、``/tracker/apply`` 就做什么；任务化不该让
    用户失去"会新增 / 会更新 / 没变化"这条判断依据。

    ``parse_engine`` 用同步端点的取值（``"ai"`` / ``"local"``，不是 ``"llm"``）——前端据此
    决定"本地规则的结果不直接写入"。模型未配置或调用失败时回退本地关键词匹配，与同步
    端点逐字一致（含回退原因 note）。

    **不支持 PDF / DOCX**：任务入参只有 ``source_text`` 与图片 data URL，文档的本地抽取
    不在这一层（同步端点才有 ``documents``）。前端对这两类文件明确报错，不静默丢内容。
    """
    source_text = _text(handler_payload_field(ctx.payload, "source_text"))
    images = handler_payload_field(ctx.payload, "image_data_urls")
    image_data_urls = [_text(item) for item in (images or []) if _text(item)]
    if not source_text and not image_data_urls:
        raise AiTaskHandlerError("缺少招聘进度文本或截图")

    from ..services.tracker_extract import local_tracker_records

    notes: list[str] = []
    engine = "local"
    records: list[Any] = []
    provider = _provider_for_session(ctx)
    if provider is None:
        records, extra = local_tracker_records(source_text)
        notes.extend(extra)
    else:
        ctx.check_canceled()
        ctx.set_progress(40, "正在调用模型解析投递进度")
        box: dict[str, Any] = {}
        try:

            async def run() -> None:
                box["records"], box["extra"] = await extract_tracker_records(
                    provider, source_text, image_data_urls
                )

            ctx.drive(run())
        except LLMError as exc:
            # 与同步端点同一条回退路径与同一句 note：AI 挂了不等于这次识别白做。
            logger.warning("求职进度识别失败，已回退本地规则：%s", exc)
            records, extra = local_tracker_records(source_text)
            notes.append(f"AI 识别失败（{exc}），已改用本地关键词匹配。")
            notes.extend(extra)
        else:
            records = box.get("records") or []
            notes.extend(box.get("extra") or [])
            engine = "ai"

    if not records:
        notes.append(
            "这段材料里没有识别出同时包含公司和岗位的进度记录。"
            "如果确实是一封进度通知，可以手动添加，或把邮件正文完整一些再试。"
        )

    ctx.check_canceled()
    from ..services.tracker_merge import preview_merges

    ctx.set_progress(80, "正在计算合并预览")
    items = preview_merges(ctx.session, records)
    ctx.set_progress(100, "求职进度解析已完成")
    ctx.set_result(
        {
            "items": [item.model_dump() for item in items],
            "notes": notes,
            "parse_engine": engine,
        }
    )


# ===== #17 题库生成 =====# ===== #17 题库生成 =====


def handle_question_bank(ctx: Any) -> None:
    """按岗位 + 简历 + 台账生成面试题库；**材料准备与生成参数全部转发**给服务层。

    payload：``{"job_id", "resume_id", "job_text", "resume_text", "resume_title",
    "requirements", "per_type", "difficulty", "include_profile", "existing_questions"}``。
    结果：``result_ref = {"groups", "notes", "job_id", "job_title", "company",
    "resume_id", "resume_title"}``。

    **口径与同步端点逐字一致**（Q-28）：材料准备走 ``question_bank_prepare``（同一个函数，
    按 ``job_id`` / ``resume_id`` 解析岗位正文与简历、截断超长上下文、``include_profile``
    决定台账进不进提示词）；``job_text`` / ``resume_text`` 仍是显式覆盖值（导出/粘贴场景），
    优先级高于按 id 解析。上一版 handler 只读 5 个旧字段、也不做材料准备，任务化之后
    参数（要求 / 题量 / 难度 / 是否参考个人资料 / 补充生成）会全部失效——这一段就是修复。
    """
    from fastapi import HTTPException

    from ..models.job import Job
    from ..services.interview.question_bank_prepare import prepare_question_bank

    job_id = _int_or_none(handler_payload_field(ctx.payload, "job_id"))
    if job_id is not None:
        job = ctx.session.get(Job, job_id)
        if job is None or trash.is_deleted(job):
            raise AiTaskHandlerError("岗位不存在或已被删除")

    provider = _provider_for_session(ctx)
    if provider is None:
        raise AiTaskHandlerError("尚未配置大模型 API，无法生成题库")

    ctx.set_progress(10, "正在准备题库材料")
    try:
        prep = prepare_question_bank(
            ctx.session,
            job_id=job_id,
            resume_id=_int_or_none(handler_payload_field(ctx.payload, "resume_id")),
            job_text=_text(handler_payload_field(ctx.payload, "job_text")),
            resume_text=_text(handler_payload_field(ctx.payload, "resume_text")),
            resume_title=_text(handler_payload_field(ctx.payload, "resume_title")),
            requirements=_text(handler_payload_field(ctx.payload, "requirements")),
            # 三档枚举（few / normal / many），认不出来的按 normal：与同步端点的默认值一致。
            per_type=_per_type(handler_payload_field(ctx.payload, "per_type")),
            difficulty=_text(handler_payload_field(ctx.payload, "difficulty")),
            include_profile=_bool_or(
                handler_payload_field(ctx.payload, "include_profile"), default=True
            ),
            existing_questions=_str_list(handler_payload_field(ctx.payload, "existing_questions")),
            # 会话归任务运行时所有：这里不能关（同步端点才在模型调用前放掉连接）。
            close_session=False,
        )
    except HTTPException as exc:  # 简历记录不存在等：把同一句文案交给任务失败原因
        raise AiTaskHandlerError(str(exc.detail)) from exc

    ctx.check_canceled()
    ctx.set_progress(40, "正在调用模型生成面试题库")
    box: dict[str, Any] = {}
    try:
        from ..services.interview.interview_questions import generate_question_bank

        async def run() -> None:
            box["out"] = await generate_question_bank(
                provider,
                job_text=prep.job_text,
                resume_json=prep.resume_json,
                claims_json=prep.claims_json,
                requirements=prep.requirements,
                per_type=prep.per_type,
                difficulty=prep.difficulty,
                existing_questions=prep.existing_questions,
                include_profile=prep.include_profile,
            )

        ctx.drive(run())
    except LLMError as exc:
        raise AiTaskHandlerError(f"题库生成失败：{exc}") from exc

    out = box.get("out")
    if out is None:
        raise AiTaskHandlerError("模型没有返回面试题库")
    ctx.set_progress(100, "面试题库已生成")
    ctx.set_result(
        {
            "groups": [group.model_dump() for group in out.get("groups", [])],
            # 准备段的 note（材料被截断等）与生成段的 note 一起回：同步端点也是这么拼的。
            "notes": [*prep.notes, *out.get("notes", [])],
            "job_id": prep.job_id,
            "job_title": prep.job_title,
            "company": prep.company,
            "resume_id": prep.resume_id,
            "resume_title": prep.resume_title,
        }
    )


# ===== #16 AI 润色 =====# ===== #16 AI 润色 =====


def handle_ai_polish(ctx: Any) -> None:
    """润色一段选中文字；结果落 ``result_ref``，供切页回来回填。

    payload: ``{"text": str, "instruction": str}``。
    结果：``result_ref = {"result": str}``。
    """
    text = _text(handler_payload_field(ctx.payload, "text"))
    if not text:
        raise AiTaskHandlerError("缺少要润色的文字")
    instruction = _text(handler_payload_field(ctx.payload, "instruction"))

    provider = _provider_for_session(ctx)
    if provider is None:
        raise AiTaskHandlerError("尚未配置大模型 API，无法润色")

    ctx.check_canceled()
    ctx.set_progress(40, "正在调用模型润色文字")
    box: dict[str, Any] = {}
    try:
        from ..services.resume.resume_writing import polish_selection

        async def run() -> None:
            box["result"] = await polish_selection(provider, text, instruction)

        ctx.drive(run())
    except LLMError as exc:
        raise AiTaskHandlerError(f"润色失败：{exc}") from exc

    result = _text(box.get("result"))
    if not result:
        raise AiTaskHandlerError("模型没有返回润色结果")
    ctx.set_progress(100, "润色已完成")
    ctx.set_result({"result": result})


# ===== 注册（导入即生效，见 ai_task_registry._ensure_handlers_loaded） =====

register_ai_task_handler(AI_TASK_KIND_CLAIMS_DRAFT, handle_claims_draft)
register_ai_task_handler(AI_TASK_KIND_MAIL_AI_DRAFT, handle_mail_ai_draft)
register_ai_task_handler(AI_TASK_KIND_GREETING_PREVIEW, handle_greeting_preview)
register_ai_task_handler(AI_TASK_KIND_TRACKER_PARSE, handle_tracker_parse)
register_ai_task_handler(AI_TASK_KIND_QUESTION_BANK, handle_question_bank)
register_ai_task_handler(AI_TASK_KIND_AI_POLISH, handle_ai_polish)
