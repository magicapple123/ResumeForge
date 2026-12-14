# SPDX-License-Identifier: Apache-2.0
"""岗位广场「从链接导入」的 HTTP 路由（#16C / #17A-F）。

单独一个模块而不是塞进 api/jobs.py：那边已经接近 500 行预算，而且这三条路由的语义
（抓取→预览→补详情→导入）与 CSV 导入不是同一条链路。前缀 /api/jobs/import/from-url
下不与既有 /import、/{job_id} 抢路径。

两阶段导入的接口划分：

- POST /preview       抓列表页 → 返回可编辑的预览行（不落库）；
- POST /details       对勾选的 ≤5 条逐条补详情（可中断：前端按批调用，完成的批先落地）；
- POST /commit        确认导入；fill_empty_only=true 时已存在的岗位只补空字段。

接口验证全部走 TestClient（不依赖外网：测试注入假抓取层）。
"""

from __future__ import annotations

import logging
from typing import Any, Literal

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..database import get_db
from ..runtime.blocking import run_sync
from ..services.web_fetch import visual_capture, visual_extract
from ..services.web_fetch.errors import WebExtractError, WebFetchError
from ..services.web_fetch.import_service import (
    DETAIL_BATCH_LIMIT,
    MAX_LIST_PAGES,
    MAX_PREVIEW_ROWS,
    collect_detail_rows,
    collect_preview_rows,
    commit_rows,
    finalize_preview,
    prepare_details,
    prepare_preview,
)
from ..services.web_fetch.url_policy import UrlRejected

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/jobs/import/from-url", tags=["jobs"])

EngineChoice = Literal["auto", "http", "browser", "deepseek"]
ExtractIntent = Literal["auto", "job_list", "job_detail"]


class FromUrlPreviewRequest(BaseModel):
    """抓列表页的请求。limit=0 表示「全部」（上限 200 条）；pages 为翻页数（1–10）。"""

    url: str = Field(min_length=1, max_length=2048)
    engine: EngineChoice = "auto"
    limit: int = Field(default=0, ge=0, le=MAX_PREVIEW_ROWS)
    intent: ExtractIntent = "auto"
    # #16 收尾任务 2：翻页数。只跟随页面声明的「下一页」，不猜 URL 模板；
    # 找不到下一页时只抓当前页并如实返回 pages_fetched=1 / stop_reason=no_next。
    pages: int = Field(default=1, ge=1, le=MAX_LIST_PAGES)


class FromUrlDetailsRequest(BaseModel):
    """补详情的请求：一次最多 DETAIL_BATCH_LIMIT 条（前端分批调用实现进度与中断）。"""

    rows: list[dict[str, Any]] = Field(min_length=1, max_length=DETAIL_BATCH_LIMIT)
    engine: EngineChoice = "auto"
    page_url: str = Field(default="", max_length=2048)


class FromUrlCommitRequest(BaseModel):
    """提交导入：行数据来自预览/补详情接口的返回。"""

    rows: list[dict[str, Any]] = Field(min_length=1, max_length=MAX_PREVIEW_ROWS)
    fill_empty_only: bool = False


class FromUrlVisualRequest(BaseModel):
    """视觉重抓的请求（#17 契约 C）。

    ``engine`` 只为与 ``/preview`` 同构而保留：视觉重抓**必须**走投递浏览器（要截图、
    要复用登录态），传 http 也不会降级——降级等于给用户一张空图。
    ``fields`` 是用户当前已有的值，作为识别提示并补进结果里仍为空的字段。
    ``url`` 不设 ``min_length``：空链接交给 ``url_policy`` 判，才能得到契约要求的
    400 + 一句可直接展示的中文（而不是 pydantic 的 422 结构体）。
    """

    url: str = Field(default="", max_length=2048)
    engine: EngineChoice = "auto"
    fields: dict[str, Any] = Field(default_factory=dict)


_DISPLAY_ERRORS = (UrlRejected, WebFetchError, WebExtractError)
# 只放行已知业务码，避免把异常对象的任意属性原样回给前端。
_SAFE_ERROR_CODES = {
    code: code
    for code in (
        "deepseek_key_missing",
        "deepseek_unauthorized",
        "deepseek_insufficient_balance",
        "deepseek_rate_limited",
        "deepseek_network",
        "deepseek_unavailable",
        "deepseek_empty",
    )
}


def _error_response(exc: UrlRejected | WebFetchError | WebExtractError) -> JSONResponse:
    """把服务层的三类领域异常映射成可展示的 HTTP 错误。

    这里**只接受**领域异常：未预期异常不再走这条映射，交给框架的 500（响应体不带栈）。
    文案取自异常自带的 ``public_message``（由 raise 处显式提供的中文），
    不读 ``str(exc)`` / 栈 / 内部属性，异常原文只留在服务端日志里。
    """
    if not isinstance(exc, _DISPLAY_ERRORS):
        raise TypeError("_error_response 只接受可展示的领域异常")
    if isinstance(exc, UrlRejected):
        status = 400
    elif isinstance(exc, WebExtractError):
        status = 422
    else:
        status = 502
    content: dict[str, Any] = {"detail": exc.public_message}
    raw_code = exc.code if isinstance(exc, WebFetchError) else ""
    code = _SAFE_ERROR_CODES.get(raw_code, "")
    if code:
        content["code"] = code
    return JSONResponse(status_code=status, content=content)


@router.post("/preview", response_model=None)
async def preview_from_url_route(
    payload: FromUrlPreviewRequest, db: Session = Depends(get_db)
) -> dict[str, Any] | JSONResponse:
    """抓取一页并返回预览行：可编辑、可取消勾选，不落库。

    三段式：抓取（网络 + 同域限速，worker，完成即归还请求连接）→ 抽取（可能调模型，
    协程）→ 标「已在库」+ 拼响应（worker）。
    """
    try:
        plan = await run_sync(
            prepare_preview,
            db,
            payload.url,
            engine=payload.engine,
            limit=payload.limit,
            intent=payload.intent,
            pages=payload.pages,
        )
        rows, method, warnings = await collect_preview_rows(
            plan, intent=payload.intent, limit=payload.limit
        )
        return await run_sync(
            finalize_preview,
            db,
            plan,
            rows,
            method=method,
            warnings=warnings,
            engine=payload.engine,
            limit=payload.limit,
        )
    except (UrlRejected, WebFetchError, WebExtractError) as exc:
        return _error_response(exc)


@router.post("/details", response_model=None)
async def fetch_details_route(
    payload: FromUrlDetailsRequest, db: Session = Depends(get_db)
) -> dict[str, Any] | JSONResponse:
    """逐条补详情：单条失败标 fetch_failed；已完成的行原样返回（不整体回滚）。"""
    try:
        plan = await run_sync(
            prepare_details,
            db,
            payload.rows,
            engine=payload.engine,
            page_url=payload.page_url,
        )
        return await collect_detail_rows(plan)
    except (UrlRejected, WebFetchError, WebExtractError) as exc:
        return _error_response(exc)


@router.post("/commit")
def commit_from_url_route(
    payload: FromUrlCommitRequest, db: Session = Depends(get_db)
) -> dict[str, Any]:
    """确认导入：新建 / 仅补空字段 / 跳过已在库的行，逐行容错。

    逐行的失败原因由 `commit_rows` 统一收口（固定文案，异常原文只进日志），所以这里
    不再包一层 try/except：真出现整批级异常就让它冒到框架的 500，响应体里不带栈信息。
    """
    return commit_rows(db, payload.rows, fill_empty_only=payload.fill_empty_only)


@router.post("/visual", response_model=None)
async def visual_from_url_route(
    payload: FromUrlVisualRequest, db: Session = Depends(get_db)
) -> dict[str, Any] | JSONResponse:
    """视觉重抓：打开链接 → 截岗位内容区域 → 复用既有识图链路 → 返回一行可审阅的草稿。

    三段式的切法与 ``/preview`` 完全一致，只是把"抓 HTML"换成"截 PNG"：

    1. 读模型配置（worker，读完归还连接）——先判能不能识别，别让用户白等一次截图；
    2. 截图（worker：浏览器 IO 十几秒，不许占事件循环，也不许占着 SQLite 连接）；
    3. 识别（协程：模型/OCR 调用）→ 标「已在库」并拼响应（worker）。

    错误映射直接复用 ``_error_response``：``UrlRejected`` → 400、``WebExtractError`` → 422
    （页面打不开 / 没有岗位内容 / 模型不支持看图且 OCR 不可用）、``WebFetchError`` → 502
    （浏览器或模型调用失败）。所有 ``detail`` 都是可直接展示的中文。

    ``visual_capture`` / ``visual_extract`` 走模块属性调用而不是逐个 import 名字：测试要
    替换 ``visual_extract.prepare_visual_recognition`` 与 ``visual_capture._default_manager``，
    patch 目标必须留在原模块命名空间里才有效。
    """
    try:
        setup = await run_sync(visual_extract.prepare_visual_recognition, db)
        # 先判"这张图发不发得出去"，再花十几秒截图：模型不支持看图又没有 OCR 时，
        # 截图纯属让用户白等。
        visual_extract.plan_image_route(setup)
        capture = await run_sync(visual_capture.capture_job_page, db, payload.url)
        hints = visual_extract.clean_hints(payload.fields)
        outcome = await visual_extract.extract_job_from_capture(capture, setup, hints=hints)
        return await run_sync(
            visual_extract.build_visual_response, db, capture, outcome, hints=hints
        )
    except (UrlRejected, WebFetchError, WebExtractError) as exc:
        return _error_response(exc)


__all__ = [
    "FromUrlCommitRequest",
    "FromUrlDetailsRequest",
    "FromUrlPreviewRequest",
    "FromUrlVisualRequest",
    "router",
]
