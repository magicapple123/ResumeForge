# SPDX-License-Identifier: Apache-2.0
"""「网申资料」粘贴识别（项 12 / D20 / D21 / D22 / D32）的**唯一实现**。

Q-10 · #19 的前置下沉：原先整段逻辑写在 `api/webform/extra_profile_routes.py` 路由里，
现在搬到这里，路由只剩"收 payload → 调它 → 把异常翻成 HTTP 状态码"，后台任务 handler
（`services/ai_task_handlers_parse.py:handle_webform_parse`）调同一个函数。

**HTTP 行为一个字都没变**：响应模型、422 与"客户端断开"两种错误语义都留在路由层，
这里只抛两个可映射的异常：

- :class:`WebformParseInputError`（`ValueError` 子类）→ 路由转 422；
- :class:`WebformParseAborted` → 路由转 ``client_gone``（仅当调用方传了 ``guard``）。

服务层符号一律经 ``webform_service`` 属性访问（与拆分前的口径一致），保证包属性
patch（``app.api.webform.webform_service.*``）继续生效。
"""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable
from typing import Any, TypeVar

from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from ...schemas.webform import (
    WebFormExtraProfileParsedItem,
    WebFormExtraProfileParseIn,
    WebFormExtraProfileParseOut,
)
from .. import webform as webform_service
from ..attachments import (
    assert_attachment_budget,
    image_data_urls,
    normalize_extraction_images,
    total_attachment_bytes,
)
from ..document_text import extract_documents_text
from ..llm import create_provider
from ..llm.base import LLMError
from ..settings_service import get_llm_config
from ..text_extraction import ai_failed_warning, llm_is_configured, no_model_warning

logger = logging.getLogger(__name__)

_T = TypeVar("_T")

#: 客户端断开守卫：``(协程, 任务名) -> 结果或 None``；``None`` 表示"没人收结果了"。
DisconnectGuard = Callable[[Awaitable[_T], str], Awaitable[_T | None]]


class WebformParseInputError(ValueError):
    """输入材料不合法（附件越界）：路由映射成 422。"""


class WebformParseAborted(Exception):
    """客户端在识别期间断开：路由映射成 ``client_gone``。"""


def prepare_parse_llm(db: Session):
    """读模型配置、构造调用器，然后归还请求连接（整段同步工作单元）。

    模型调用可能几十秒，事件循环线程上一旦还留着会话（哪怕只是 ``close``），同一进程
    里其它请求的读写就会排在这条 SQLite 连接后面。未配置模型时 ``provider`` 为 ``None``。
    """
    config = get_llm_config(db)
    provider = create_provider(config) if llm_is_configured(config) else None
    db.close()
    return provider


async def parse_extra_profile_text_draft(
    payload: WebFormExtraProfileParseIn,
    provider: Any,
    *,
    guard: DisconnectGuard | None = None,
) -> WebFormExtraProfileParseOut:
    """把粘贴的网申资料拆成草稿：目录内进 ``values``，目录外进 ``custom``（待用户勾选）。

    **不写库**（D20）：与简历资料侧的 ``POST /profile/parse-text`` 同语义——"点了识别"不该
    变成"改了数据"，用户此刻还没校对。写入仍然只走 ``PUT /extra-profile``（整份覆盖），
    那时用户已经在核对卡片里逐条确认过了。
    """
    try:
        images = normalize_extraction_images(payload.images)
        # PDF/DOCX 解析是同步 CPU/IO 重活（pypdf 最多 30 页），下沉线程池。
        documents = await run_in_threadpool(extract_documents_text, payload.documents)
        assert_attachment_budget(
            count=len(payload.images) + len(payload.documents),
            total_bytes=total_attachment_bytes(images) + documents.size_bytes,
        )
    except ValueError as exc:
        # 在路由层抛：只有 HTTPException 的 detail 会被前端原样展示。
        raise WebformParseInputError(str(exc)) from exc

    image_urls = image_data_urls(images) + list(documents.images)
    has_images = bool(image_urls)
    has_documents = bool(payload.documents)
    # 文档文字与粘贴文本合并成同一份 source_text：本地规则与模型看到的材料一致。
    source_text = "\n\n".join(part for part in (payload.text, documents.text) if part.strip())
    local_values, _local_custom = webform_service.extra_profile_text.parse_extra_profile_text(
        source_text
    )

    def local_result(warnings: list[str]) -> WebFormExtraProfileParseOut:
        """本地规则的结果（``custom`` 恒空，理由见 D22）。"""
        return WebFormExtraProfileParseOut(
            values=local_values,
            custom=[],
            warnings=list(dict.fromkeys([*warnings, *documents.warnings])),
            parse_engine="local",
            recognized_text=source_text,
        )

    # provider 由调用方在线程池里备好（prepare_parse_llm 会关掉请求会话）。
    if provider is None:
        return local_result([no_model_warning(has_images, has_documents)])

    async def run_extraction():
        return await webform_service.extra_profile_text.extract_extra_profile(
            provider, source_text, local_values, image_urls
        )

    try:
        # 客户端断开就停下：这份草稿没人收，本地兜底也不必算。
        identified = (
            await guard(run_extraction(), "网申资料识别")
            if guard is not None
            else await run_extraction()
        )
    except LLMError as exc:
        logger.warning("网申资料 AI 识别失败，已回退本地解析：%s", exc)
        return local_result([ai_failed_warning(has_images, str(exc), has_documents)])
    except Exception:  # noqa: BLE001 - 外部模型异常不能阻断草稿解析
        logger.exception("网申资料 AI 识别发生内部错误，已回退本地解析")
        return local_result([ai_failed_warning(has_images, has_documents=has_documents)])
    if identified is None:
        raise WebformParseAborted
    values, custom, warnings, recognized = identified
    return WebFormExtraProfileParseOut(
        values=values,
        # 服务层返回的是 dict 草稿（模型与本地路径同形）；pydantic 运行时会强转，
        # 但 pyright 的 list 不变性要求这里显式收窄成 schema 项。
        custom=[WebFormExtraProfileParsedItem.model_validate(item) for item in custom],
        warnings=list(dict.fromkeys([*warnings, *documents.warnings])),
        parse_engine="ai",
        recognized_text=recognized,
    )


__all__ = [
    "DisconnectGuard",
    "WebformParseAborted",
    "WebformParseInputError",
    "parse_extra_profile_text_draft",
    "prepare_parse_llm",
]
