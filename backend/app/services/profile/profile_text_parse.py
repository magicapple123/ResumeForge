# SPDX-License-Identifier: Apache-2.0
"""个人资料文本解析（粘贴 / 截图 / 文档）的**唯一实现**（Q-10 · #19 的前置下沉）。

与岗位侧 `services/job/job_text_parse_service.py` 同一套做法：原先写在
`api/profile.py:parse_profile_text_draft` 路由里的整段识别逻辑搬到这里，路由只剩
"收 payload → 调它 → 把异常翻成 HTTP 状态码"，后台任务 handler
（`services/ai_task_handlers_parse.py:handle_profile_parse`）也调同一个函数。

**HTTP 行为一个字都没变**：响应模型、字段顺序、422/客户端断开两种错误语义都留在
路由层，这里只抛两个可映射的异常：

- :class:`ProfileParseInputError`（`ValueError` 子类）→ 路由转 422；
- :class:`ProfileParseAborted` → 路由转 ``client_gone``（仅当调用方传了 ``guard``）。

``guard`` 是"客户端断开就停下"的注入点：HTTP 路由传
``lambda coro, what: run_until_disconnect(request, coro, what=what)``，后台任务传
``None``——任务没有 HTTP 连接可断，它的取消语义由 ``ctx.drive`` 跨线程中止提供。
"""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any, TypeVar

from sqlalchemy.orm import Session

from ...schemas.extraction import MAX_RECOGNIZED_TEXT_CHARS
from ...schemas.profile import (
    ProfileTextParseDraftOut,
    ProfileTextParseRequest,
    ProfileTextParseResult,
)
from ..attachments import (
    assert_attachment_budget,
    image_data_urls,
    normalize_extraction_images,
    total_attachment_bytes,
)
from ..document_text import extract_documents_text
from ..llm import create_provider
from ..llm.base import LLMError
from ..ocr import load_ocr_context
from ..profile_catalog_draft import build_profile_draft_sections
from ..profile_text_parser import parse_profile_text
from ..recognition_route import (
    PROFILE_CONTENT_FIELDS,
    RecognitionSetup,
    blocked_image_warning,
    decide_route,
    dropped_images_warning,
    filled_field_count,
    ocr_rescue,
    ocr_to_text,
    recognition_setup,
    trim_recognized_text,
)
from ..settings_service import get_llm_config
from ..text_extraction import (
    ai_failed_warning,
    attach_warnings,
    extract_profile_text,
    finalize_recognition_result,
    llm_is_configured,
    mark_local_fallback,
    no_model_warning,
)

logger = logging.getLogger(__name__)

_T = TypeVar("_T")

#: 客户端断开守卫：``(协程, 任务名) -> 结果或 None``；``None`` 表示"没人收结果了"。
DisconnectGuard = Callable[[Awaitable[_T], str], Awaitable[_T | None]]


class ProfileParseInputError(ValueError):
    """输入材料不合法（附件越界 / 没有可识别内容）：路由映射成 422。"""


class ProfileParseAborted(Exception):
    """客户端在识别期间断开：路由映射成 499 语义的 ``client_gone``。"""


def prepare_parse_llm(db: Session) -> RecognitionSetup:
    """读模型配置、能力声明、OCR 上下文，然后归还请求连接（整段同步工作单元）。

    识别一次要几十秒，事件循环线程上一旦还留着会话，同进程的其它请求就会排在这条
    SQLite 连接后面。**三份上下文都必须在 ``close`` 之前取**——OCR 的 Key 与引擎档位
    也是查库拿的，放到 close 之后会静默变成"OCR 不可用"。未配置模型时 ``provider``
    为 ``None``，由调用方走本地兜底。
    """
    config = get_llm_config(db)
    provider = create_provider(config) if llm_is_configured(config) else None
    setup = recognition_setup(config, provider, load_ocr_context(db))
    db.close()
    return setup


def with_catalog_draft(result: ProfileTextParseResult) -> ProfileTextParseDraftOut:
    """给识别结果补上新目录草稿；旧字段一个都不动（前端逐批迁移）。"""
    return ProfileTextParseDraftOut.model_validate(
        {**result.model_dump(), "sections": build_profile_draft_sections(result)}
    )


@dataclass(frozen=True)
class ProfileMaterials:
    """一次识别的材料快照：附件解析结果 + 合并后的正文。

    做成显式 DTO 而不是在解析函数里顺手算，是因为"损坏文档必须在碰模型之前被拒"这条
    顺序要求（``test_document_is_rejected_before_it_reaches_the_model``）：材料准备被提到
    路由 / 任务的最前面，失败时 provider 根本不会被创建。
    """

    image_urls: list[str]
    has_images: bool
    has_documents: bool
    source_text: str
    documents: Any


def prepare_materials(payload: ProfileTextParseRequest) -> ProfileMaterials:
    """解析附件并合并正文；**同步**，由调用方放进线程池。

    PDF/DOCX 解析是同步 CPU/IO 重活（pypdf 最多 30 页），所以整段作为一个工作单元
    在 worker 里跑。输入不合法一律 ``ProfileParseInputError``。
    """
    try:
        images = normalize_extraction_images(payload.images)
        documents = extract_documents_text(payload.documents)
        assert_attachment_budget(
            count=len(payload.images) + len(payload.documents),
            total_bytes=total_attachment_bytes(images) + documents.size_bytes,
        )
    except ValueError as exc:
        # 在路由层抛：只有 HTTPException 的 detail 会被前端原样展示。
        raise ProfileParseInputError(str(exc)) from exc
    # PDF 扫描页渲染出的图片并进同一图片通路：与用户截图一样走视觉识别。
    image_urls = image_data_urls(images) + list(documents.images)
    # 文档文字与粘贴文本合并成同一份 source_text：本地规则与模型看到的材料一致，
    # 字段锚定也仍然对着原文，比图片那条"让模型自己抄录再核对"的路子强。
    source_text = "\n\n".join(part for part in (payload.text, documents.text) if part.strip())
    return ProfileMaterials(
        image_urls=image_urls,
        has_images=bool(image_urls),
        has_documents=bool(payload.documents),
        source_text=source_text,
        documents=documents,
    )


async def parse_profile_text_draft(
    payload: ProfileTextParseRequest,
    materials: ProfileMaterials,
    setup: RecognitionSetup,
    *,
    guard: DisconnectGuard | None = None,
) -> ProfileTextParseDraftOut:
    """把用户粘贴的个人资料（或截图、文档）拆成可编辑草稿，不写入数据库。

    ``materials`` 与 ``setup`` 都由调用方在**线程池**里备好（前者解析附件，后者读配置、
    取 provider 并关掉请求会话）。本函数因此**不收 Session**：把 Session 传进 async 函数
    等于让同步 SQLAlchemy 落到事件循环线程上（``test_async_route_thread_boundary`` 会红）。
    """
    image_urls = materials.image_urls
    has_images = materials.has_images
    has_documents = materials.has_documents
    source_text = materials.source_text
    documents = materials.documents
    local_draft = parse_profile_text(source_text)
    provider = setup.provider
    if provider is None:
        return with_catalog_draft(
            finalize_recognition_result(
                mark_local_fallback(local_draft, no_model_warning(has_images, has_documents)),
                has_images=has_images,
                document_warnings=documents.warnings,
            )
        )
    # I-34：与岗位识别同一套路由（无 vision → OCR → 文本模型；都用不了 → 一个请求都不发）。
    route = decide_route(
        has_images=has_images,
        vision=setup.vision,
        ocr_usable=setup.ocr_available,
        ocr_forced=setup.ocr_forced,
    )
    extra_warnings: list[str] = []
    ocr_text = ""
    if route == "blocked":
        return with_catalog_draft(
            finalize_recognition_result(
                mark_local_fallback(
                    local_draft,
                    blocked_image_warning(setup.model, ocr_engine=setup.ocr_engine),
                ),
                has_images=has_images,
                document_warnings=documents.warnings,
            )
        )
    if route == "ocr":
        prep = await ocr_to_text(
            source_text=source_text,
            image_urls=image_urls,
            ctx=setup.ocr,
            parse_local=parse_profile_text,
        )
        extra_warnings.extend(prep.warnings)
        if prep.dropped_images:
            extra_warnings.append(dropped_images_warning(prep.dropped_images, setup.model))
        source_text, local_draft, ocr_text = prep.source_text, prep.local_draft, prep.ocr_text
        # 资料这条也遵守"OCR 文本与原图不同时发"。
        image_urls = []

    async def run_extraction() -> Any:
        return await extract_profile_text(provider, source_text, local_draft, image_urls)

    try:
        # 一次识别要几十秒：客户端断开就停下（结果没人要，本地兜底也不必算）。
        result = (
            await guard(run_extraction(), "个人资料识别")
            if guard is not None
            else await run_extraction()
        )
    except LLMError as exc:
        logger.warning("个人资料 AI 识别失败，已回退本地解析：%s", exc)
        result = mark_local_fallback(
            local_draft, ai_failed_warning(has_images, str(exc), has_documents, model=setup.model)
        )
    except Exception:  # noqa: BLE001 - 外部模型异常不能阻断草稿解析
        logger.exception("个人资料 AI 识别发生内部错误，已回退本地解析")
        result = mark_local_fallback(
            local_draft,
            ai_failed_warning(has_images, has_documents=has_documents, model=setup.model),
        )
    if result is None:
        raise ProfileParseAborted
    if (
        route == "vision"
        and setup.ocr_available
        and not filled_field_count(result, PROFILE_CONTENT_FIELDS)
    ):
        try:
            rescue = await ocr_rescue(
                source_text=source_text,
                image_urls=image_urls,
                ctx=setup.ocr,
                parse_local=parse_profile_text,
                run_extraction=lambda text, draft, urls: extract_profile_text(
                    provider, text, draft, urls
                ),
            )
        except Exception:  # noqa: BLE001 - 兜底失败不该盖掉已有结果
            logger.warning("资料视觉结果为空，OCR 兜底失败", exc_info=True)
            rescue = None
        if rescue is not None and filled_field_count(rescue.result, PROFILE_CONTENT_FIELDS) > 0:
            result, ocr_text = rescue.result, rescue.ocr_text
            extra_warnings.extend(rescue.warnings)
    if ocr_text:
        result = trim_recognized_text(result, ocr_text, MAX_RECOGNIZED_TEXT_CHARS)
    return with_catalog_draft(
        attach_warnings(
            finalize_recognition_result(
                result, has_images=has_images, document_warnings=documents.warnings
            ),
            extra_warnings,
        )
    )


__all__ = [
    "DisconnectGuard",
    "ProfileParseAborted",
    "ProfileParseInputError",
    "parse_profile_text_draft",
    "prepare_parse_llm",
    "with_catalog_draft",
]
