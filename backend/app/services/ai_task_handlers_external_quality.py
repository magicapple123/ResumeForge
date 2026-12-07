# SPDX-License-Identifier: Apache-2.0
"""外部简历（只读快照）接入统一任务地基的两个入口。

与 ``ai_task_handlers_ai_entries`` 的分工：那个文件是**内部简历**的四支；外部简历的两支
单独成文件，因为它们的输入是"一段纯文本快照"，而不是结构化 v2 文档/事实台账——
共享 helper 反而会把两条链绑成一条导入环。

## 为什么这两件事必须任务化

- **岗位化建议**（``external_resume_rewrite``）：读整份正文 + 关联岗位 JD，一次模型调用
  10–60 秒。用户生成后往往切去别的页签，同步请求断开就白烧一次调用。
- **风险扫描**（``external_resume_risk``）：本地规则瞬时，模型增强最长 45 秒；报告
  **不入库**（只提示不改写），所以整份报告跟着 ``result_ref`` 回去。

## 一条不可动的边界

``result_ref`` 用 ``external_resume_id``，**绝不能**写成 ``resume_id``——两张表 id 空间
独立，撞号会让通知深链打开另一份（内部）简历。风险扫描内部传 ``resume_id=0`` 同理。

外部简历**不提供采纳**：建议只是候选，用户点「去修改」自己改；本模块不写正文一行。
"""

from __future__ import annotations

import logging
from typing import Any

from ..models.ai_task import (
    AI_TASK_KIND_EXTERNAL_RESUME_REWRITE,
    AI_TASK_KIND_EXTERNAL_RESUME_RISK,
)
from ..models.external_resume import ExternalResume
from ..services import trash
from ..services.external_resume_quality import (
    RISK_NO_TEXT_MESSAGE,
    scan_external_resume_risks,
)
from ..services.external_resume_suggestions import (
    SuggestionsPreconditionError,
    generate_suggestions,
    prepare_suggestions,
)
from ..services.external_resumes import extract_text
from ..services.llm import create_provider
from ..services.llm.client_pool import aclose_clients_for_current_loop
from ..services.model_context_windows import configured_model_window
from ..services.resume.resume_prompt_budget import derive_resume_prompt_chars
from ..services.settings_service import get_llm_config
from .ai_task_registry import (
    AiTaskHandlerError,
    handler_payload_field,
    register_ai_task_handler,
)

logger = logging.getLogger(__name__)


def _positive_int(value: Any) -> int | None:
    """标识收敛（与 ``ai_task_handlers_ai_entries._positive_int`` 同一判据，各自一份）。

    两个模块是并列的执行体集合，共享一个私有 helper 会把它们绑成一条导入链。
    """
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


def _flag(payload: dict[str, Any] | None, key: str, *, default: bool) -> bool:
    value = handler_payload_field(payload, key)
    if value is None:
        return default
    return bool(value)


def _llm_config(session: Any) -> Any:
    """与内部入口同一判据：``base_url`` / ``model`` 为空即"尚未配置"。"""
    config = get_llm_config(session)
    if not config.base_url.strip() or not config.model.strip():
        raise AiTaskHandlerError("尚未配置大模型 API")
    return config


def _external_row(session: Any, payload: dict[str, Any] | None) -> tuple[int, ExternalResume]:
    external_id = _positive_int(handler_payload_field(payload, "external_resume_id"))
    if external_id is None:
        raise AiTaskHandlerError("缺少外部简历标识")
    row = trash.get_live(session, ExternalResume, external_id)
    if row is None:
        raise AiTaskHandlerError("外部简历不存在或已被删除")
    return external_id, row


# ===== 1. 岗位化建议（只给建议，不提供采纳） =====


def handle_external_resume_rewrite(ctx: Any) -> None:
    """外部简历 + 关联岗位 → 建议列表；``result_ref`` 用 ``external_resume_id``。"""
    session = ctx.session
    ctx.set_progress(5, "正在读取外部简历与关联岗位")
    external_id, row = _external_row(session, ctx.payload)

    config = _llm_config(session)
    provider = create_provider(config)
    try:
        prep = prepare_suggestions(
            session,
            row,
            provider=provider,
            char_limit=derive_resume_prompt_chars(configured_model_window(config).tokens),
        )
    except SuggestionsPreconditionError as exc:
        # 前置条件不满足是**可预期失败**：把用户文案原样交回去，而不是一个空结果。
        raise AiTaskHandlerError(exc.message) from exc

    ctx.check_canceled()
    ctx.set_progress(25, "正在对照岗位生成修改建议")
    box: dict[str, Any] = {}

    async def run() -> None:
        try:
            box["result"] = await generate_suggestions(prep)
        finally:
            await aclose_clients_for_current_loop()

    ctx.drive(run())
    result = box.get("result")
    if not isinstance(result, dict):
        raise AiTaskHandlerError("模型没有返回修改建议")

    ctx.check_canceled()
    ctx.set_progress(95, "正在整理修改建议")
    ctx.set_result(
        {
            "external_resume_id": external_id,
            "job_id": result.get("job_id"),
            "job_title": result.get("job_title", ""),
            "company": result.get("company", ""),
            "suggestions": [item.model_dump(mode="json") for item in result.get("items", [])],
            "warnings": list(result.get("warnings", [])),
        }
    )


# ===== 2. 风险扫描（纯文本伪文档 + 可选模型增强） =====


def handle_external_resume_risk(ctx: Any) -> None:
    """外部简历风险扫描；报告不入库，整份随 ``result_ref`` 回去。"""
    session = ctx.session
    enhance = _flag(ctx.payload, "enhance", default=True)

    ctx.set_progress(5, "正在读取外部简历")
    external_id, row = _external_row(session, ctx.payload)
    text = extract_text(session, row)
    if not text.strip():
        raise AiTaskHandlerError(RISK_NO_TEXT_MESSAGE)

    config = get_llm_config(session)
    configured = bool(config.base_url.strip() and config.model.strip())
    # 显式 enhance=false 时连 provider 都不建：与内部风险扫描同一条边界。
    provider = create_provider(config) if configured and enhance else None

    ctx.check_canceled()
    ctx.set_progress(25, "正在检查风险点")
    box: dict[str, Any] = {}

    async def run() -> None:
        try:
            box["result"] = await scan_external_resume_risks(
                text, provider=provider, remote_available=configured
            )
        finally:
            await aclose_clients_for_current_loop()

    ctx.drive(run())
    report = box.get("result")
    if report is None:
        raise AiTaskHandlerError("风险扫描没有返回结果")

    ctx.check_canceled()
    ctx.set_progress(95, "正在整理扫描结果")
    ctx.set_result(
        {
            "external_resume_id": external_id,
            "risk_scan": report.model_dump(mode="json"),
        }
    )


# ===== 注册（导入即生效，见 ai_task_registry._ensure_handlers_loaded） =====

register_ai_task_handler(AI_TASK_KIND_EXTERNAL_RESUME_REWRITE, handle_external_resume_rewrite)
register_ai_task_handler(AI_TASK_KIND_EXTERNAL_RESUME_RISK, handle_external_resume_risk)


__all__ = ["handle_external_resume_rewrite", "handle_external_resume_risk"]
