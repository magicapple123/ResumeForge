# SPDX-License-Identifier: Apache-2.0
"""视觉重抓的识别段：一张截图 → 岗位字段（不落库）。

**复用既有识别链路，不另写模型调用**（#17 接口契约 C-3）：

=========================================  ==========================================
情况                                        走法
=========================================  ==========================================
有模型 + 模型能看图                           ``extract_job_text`` 带 image_url（视觉）
有模型 + 不能看图 + OCR 可用                 ``ocr_to_text`` 先把图变成字，原图不再下发
两条路都不可用                               一个请求都不发 → 422 + ``blocked_image_warning``
没有配置模型                                 一个请求都不发 → 422 + 引导去配置
=========================================  ==========================================

判据只有 ``recognition_route.decide_route`` 一份（与 ``/api/jobs/parse-text`` 同源），
这里只负责"截图怎么进、字段怎么出"。

两条与契约直接相关的口径：

1. **字段留空不猜**：识别结果里的空字段不进 ``ExtractedRow.data``；``job_type`` / ``status``
   与列表抽取同一套保守推断（``field_rules``），推断的结果会带 ``*_inferred`` 标记。
2. **行结构与 ``/preview`` 同构**：直接复用 ``ExtractedRow``，前端可以拿视觉结果与文字
   结果逐字段比对差异，不需要第二套数据结构。
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import date
from typing import Any

from ...schemas.extraction import MAX_RECOGNIZED_TEXT_CHARS
from ...schemas.job import JobTextParseResult
from ..job_text_parser import parse_job_text
from ..llm import create_provider
from ..llm.base import LLMError
from ..ocr import load_ocr_context
from ..recognition_route import (
    JOB_CONTENT_FIELDS,
    RecognitionRoute,
    RecognitionSetup,
    blocked_image_warning,
    decide_route,
    dropped_images_warning,
    filled_field_count,
    ocr_to_text,
    recognition_setup,
    trim_recognized_text,
)
from ..settings_service import get_llm_config
from ..text_extraction import (
    empty_material_warning,
    extract_job_text,
    finalize_recognition_result,
    llm_is_configured,
)
from .errors import WebExtractError, WebFetchError
from .field_rules import FILLED, infer_status
from .import_rows import _annotate_existing
from .row import ExtractedRow
from .summary import detail_summary
from .visual_capture import JobCapture

logger = logging.getLogger(__name__)

#: 允许通过请求 ``fields`` 传进来的字段（其余一律忽略：那是别的接口的输入域）。
HINT_FIELDS = (
    "title",
    "company",
    "location",
    "salary",
    "job_type",
    "status",
    "posted_at",
    "source_url",
    "description",
    "requirements",
    "additional_info",
)


@dataclass(frozen=True)
class VisualOutcome:
    """一次视觉识别的结果：草稿 + 用的模型 + 过程中要说给用户听的话。"""

    result: JobTextParseResult
    model: str
    warnings: tuple[str, ...] = ()


def prepare_visual_recognition(db: Any) -> RecognitionSetup:
    """读模型配置 / 能力声明 / OCR 上下文，然后归还请求连接（同步工作单元）。

    与 ``api/jobs._prepare_parse_llm`` 同构，但**不能直接 import 它**：服务层反向依赖
    api 层会立刻形成循环（``api.jobs`` 已经 import 了服务层）。三份上下文必须在
    ``db.close()`` 之前取——OCR 的 Key 与引擎档位也是查库拿的。
    """
    config = get_llm_config(db)
    provider = create_provider(config) if llm_is_configured(config) else None
    setup = recognition_setup(config, provider, load_ocr_context(db))
    db.close()
    return setup


def clean_hints(fields: Any) -> dict[str, str]:
    """收敛请求里的 ``fields``：只保留本接口认识的字段，值必须是字符串。

    这些值是**用户自己填的**，不是模型猜的，所以只作为提示参与识别、并在结果缺字段时
    原样保留（见 :func:`build_visual_row`）。长度按写库上限收紧，避免把整段 JD 塞进请求。
    """
    if not isinstance(fields, dict):
        return {}
    hints: dict[str, str] = {}
    for key in HINT_FIELDS:
        value = fields.get(key)
        if isinstance(value, str) and value.strip():
            hints[key] = value.strip()
    return hints


def _local_draft(hints: dict[str, str]) -> JobTextParseResult:
    """空草稿 + 用户给的值：让模型看到"人已经填了什么"，减少重复与冲突。"""
    draft = parse_job_text("")
    return draft.model_copy(update=hints) if hints else draft


def _image_contributed(result: JobTextParseResult, *, images_sent: bool, ocr_text: str) -> bool:
    """这张截图**是否真的为本次识别贡献了内容**（与 ``/parse-text`` 同一判据）。

    决定"请对照截图核对"要不要出现：一个字段都没识别出来时，让用户去核对一张没被读懂
    的截图是纯噪音。
    """
    if ocr_text.strip():
        return True
    if not images_sent:
        return False
    return bool(result.recognized_text) or filled_field_count(result, JOB_CONTENT_FIELDS) > 0


def plan_image_route(setup: RecognitionSetup) -> RecognitionRoute:
    """判"这张截图发不发得出去"：判定在**截图之前**做，别让用户白等一次截图再说不行。

    路由层在截图前调用一次（快速失败），``extract_job_from_capture`` 自己在入口再调一次
    ——服务层被别的调用方直接使用时也必须守住同一条边界。
    """
    if setup.provider is None:
        raise WebExtractError(
            "还没有配置可用的模型，截图没法识别。请到「外部连接」配置支持视觉的模型"
            "（如 deepseek-flash）后重试。"
        )
    route = decide_route(
        has_images=True,
        vision=setup.vision,
        ocr_usable=setup.ocr_available,
        ocr_forced=setup.ocr_forced,
    )
    if route == "blocked":
        # 能力上就发不出去：四个提示文案里选一条说清"换模型"或"配 OCR"（I-34）。
        raise WebExtractError(blocked_image_warning(setup.model, ocr_engine=setup.ocr_engine))
    return route


async def extract_job_from_capture(
    capture: JobCapture, setup: RecognitionSetup, *, hints: dict[str, str] | None = None
) -> VisualOutcome:
    """截图 → 岗位草稿。异常类型就是 HTTP 状态的分界线（422 / 502）。

    页面正文（``capture.text``）会一起进 ``source_text``：模型在图片之外还拿得到同一页的
    文字，字段锚定也对着同一份材料——比只发图让模型自己抄录更稳。
    """
    route = plan_image_route(setup)
    provider = setup.provider
    assert provider is not None  # plan_image_route 已经把"没有模型"拦成 422
    source_text = capture.text or ""
    local_draft = _local_draft(hints or {})
    image_urls = [capture.data_url()]
    warnings: list[str] = []
    ocr_text = ""
    if route == "ocr":
        prep = await ocr_to_text(
            source_text=source_text,
            image_urls=image_urls,
            ctx=setup.ocr,
            parse_local=parse_job_text,
        )
        warnings.extend(prep.warnings)
        if prep.dropped_images:
            warnings.append(dropped_images_warning(prep.dropped_images, setup.model))
        source_text, local_draft, ocr_text = prep.source_text, prep.local_draft, prep.ocr_text
        # OCR 文本与原图**不同时发**：双倍计费，锚定也会同时对着两套文字。
        image_urls = []
        if not source_text.strip():
            raise WebExtractError(empty_material_warning())
    images_sent = bool(image_urls)
    try:
        result = await extract_job_text(provider, source_text, local_draft, image_urls)
    except LLMError as exc:
        logger.warning("视觉重抓的模型识别失败：%s", exc)
        raise WebFetchError(f"模型识别失败，请稍后重试（{_short(exc)}）") from exc
    except Exception as exc:  # noqa: BLE001 - 外部模型异常不能变成 500
        logger.exception("视觉重抓的模型识别发生内部错误")
        raise WebFetchError("模型识别失败，请稍后重试") from exc
    if filled_field_count(result, JOB_CONTENT_FIELDS) == 0:
        # 模型跑通了但一个字段都没回填 = 前端没有任何可审阅的差异：如实报"没内容"，
        # 而不是回一行全空草稿让用户以为"视觉已生效但页面是空的"。
        raise WebExtractError(
            "没有从这张截图里识别出岗位内容，可能页面还没渲染完或不是岗位详情页；"
            "请稍后重试或改用文字预览"
        )
    if ocr_text:
        result = trim_recognized_text(result, ocr_text, MAX_RECOGNIZED_TEXT_CHARS)
    result = finalize_recognition_result(
        result,
        has_images=True,
        images_contributed=_image_contributed(result, images_sent=images_sent, ocr_text=ocr_text),
    )
    return VisualOutcome(
        result=result,
        model=setup.model,
        warnings=tuple(dict.fromkeys([*warnings, *result.warnings])),
    )


def _short(exc: Exception, limit: int = 160) -> str:
    """外部错误文案进 detail 前截断：服务商的报错偶尔带整段 HTML。"""
    text = " ".join(str(exc).split())
    return text[:limit]


def _row_data(result: JobTextParseResult, capture: JobCapture) -> dict[str, str]:
    """草稿 → 行数据：只收非空字段，``job_type``/``status`` 走与列表抽取同一套推断。"""
    raw = result.model_dump()
    data: dict[str, str] = {}
    for field_name in (
        "title",
        "company",
        "location",
        "salary",
        "description",
        "requirements",
        "additional_info",
        "source_url",
        "posted_at",
    ):
        value = str(raw.get(field_name) or "").strip()
        if value:
            data[field_name] = value
    job_type = str(raw.get("job_type") or "").strip()
    # 「其他」是 ``JobTextParseResult`` 的默认值，不是识别结果：交给 URL 频道推断，
    # 并如实带 ``job_type_inferred`` 标记（页面明确写了别的值才保留）。
    if job_type and job_type != "其他":
        data["job_type"] = job_type
    # 状态永远是"页面写了已截止才算已截止"，与 ``extractor`` 同一口径（绝不猜"已投递"）。
    data["status"] = infer_status(capture.text or data.get("description", ""))
    return data


def build_visual_row(
    capture: JobCapture,
    outcome: VisualOutcome,
    *,
    hints: dict[str, str] | None = None,
    fetched_on: str = "",
) -> ExtractedRow:
    """把识别结果打扮成与 ``/preview`` 同构的一行（含四态与来源 URL）。

    ``hints`` 只补**行里还空着**的字段：用户自己填的值不该因为一次视觉重抓被清掉，
    而模型识别到的值优先（它就是这次重抓的目的）。
    """
    data = _row_data(outcome.result, capture)
    row = ExtractedRow.build(
        data,
        page_url=capture.url,
        page_text=capture.text,
        fetched_on=fetched_on or date.today().isoformat(),
        detail_url=capture.url,
    )
    for key, value in (hints or {}).items():
        if key not in data and not (row.data.get(key) or "").strip():
            row.data[key] = value
            row.field_states[key] = FILLED
    # 职责与要求各自有值 = 它们确实是分开的两段（不是"整段塞进 description"的兜底形态），
    # 否则预览会显示「未区分职责/要求」，与用户看到的两段内容自相矛盾。
    row.jd_split = bool(row.data.get("description") and row.data.get("requirements"))
    # #10：视觉重抓的行同样要有可回查摘要——只取自这次识别到的职责/要求正文，
    # 不拿整页开头凑（这是用户在截图里看到「摘要混入公众号控件」的根源）。
    refreshed = detail_summary(row.data, url=capture.url)
    if refreshed["summary"]:
        row.set_summary(refreshed)
    return row


def build_visual_response(
    db: Any,
    capture: JobCapture,
    outcome: VisualOutcome,
    *,
    hints: dict[str, str] | None = None,
    fetched_on: str = "",
) -> dict[str, Any]:
    """收尾段（同步、要读库）：标「已在库」并拼出契约里的响应体。"""
    try:
        row = build_visual_row(capture, outcome, hints=hints, fetched_on=fetched_on)
        _annotate_existing(db, [row])
        return {
            "row": row.to_dict(),
            "method": "visual",
            "image": {
                "width": capture.width,
                "height": capture.height,
                "bytes": capture.byte_size,
            },
            "model": outcome.model,
            "warnings": list(outcome.warnings),
        }
    finally:
        if db is not None:
            db.close()


__all__ = [
    "HINT_FIELDS",
    "VisualOutcome",
    "build_visual_response",
    "build_visual_row",
    "clean_hints",
    "extract_job_from_capture",
    "plan_image_route",
    "prepare_visual_recognition",
]
