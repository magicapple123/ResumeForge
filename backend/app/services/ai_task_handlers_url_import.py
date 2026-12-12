# SPDX-License-Identifier: Apache-2.0
"""Q-10 #14 岗位 URL 批量抓取的任务 handler（``AI_TASK_KIND_JOB_URL_IMPORT``）。

为什么任务化：原先队列跑在前端模块级状态里，切页能存活，但「停止抓取」只是客户端行为——
已经发出的请求不会中断，服务端也没有任何状态可查。任务化之后停止是协作式信号，
逐条之间 ``ctx.check_canceled()``，不再发新请求。

## 边界（为什么不另写一份抓取）

单条链接「抓取 → 抽取 → 编排预览行」全部复用
``services/web_fetch/import_service.preview_from_url``（HTTP 路由 ``/from-url/preview``
用的是同一套三段式）。本模块只做**批量编排**：串行逐条、条间查取消、进度上报、失败分类
收集。于是「抓什么、怎么判失败、行长什么样」只有一份实现，任务化不会让用户看到第二套
口径。

频率也不放宽：整批共用一个 ``HostRateLimiter``（同域 ≥2s，与单条预览同一常量），
串行执行（并发 1，比前端队列的 4 还低）；``fetcher.STOP_REASONS`` 与既有失败分类
原样保留——单条失败进 ``failed``，整批仍是 succeeded。

## 取消到什么程度（如实说）

- **条与条之间**：``ctx.check_canceled()`` 拦住后续条目，不再发起新请求——这是
  「停止真的不再抓」的硬保证。
- **正在抓的那一条**：``ctx.drive`` 把取消打进任务线程的事件循环，挂起的 await
  （模型抽取 / 线程池等待）立刻中断，结果丢弃。
- 已经进到抓取线程里的那一次 HTTP 请求本身没有可用的中断句柄（``JobFetcher`` 不收
  signal），它会自己跑完或被 URLLib 超时收掉，但**它的结果不会被任何人使用**。
  所以是"停止后不再产生新抓取 + 在飞的那一条结果作废"，不是"掐断 TCP"。
"""

from __future__ import annotations

import logging
from typing import Any

from ..models.ai_task import AI_TASK_KIND_JOB_URL_IMPORT
from .ai_task_registry import (
    AiTaskHandlerError,
    handler_payload_field,
    register_ai_task_handler,
)
from .web_fetch.errors import WebExtractError, WebFetchError
from .web_fetch.fetcher import FetchConfig
from .web_fetch.import_service import MAX_LIST_PAGES, MAX_PREVIEW_ROWS, preview_from_url
from .web_fetch.url_policy import HostRateLimiter, UrlRejected

logger = logging.getLogger(__name__)

#: 一次任务最多抓几条链接：与单次预览的条数上限同口径（200），再多请分批。
MAX_BATCH_URLS = MAX_PREVIEW_ROWS

_ENGINES = ("auto", "http", "browser", "deepseek")
_INTENTS = ("auto", "job_list", "job_detail")

#: 单条链接失败时用户看到的那句（原文来自服务层 detail，可直接展示）。
_EMPTY_RESULT_TEXT = "这条链接没有识别到岗位"


def _text(value: Any) -> str:
    return str(value or "").strip()


def _urls_of(payload: dict[str, Any]) -> list[str]:
    """``payload["urls"]`` → 去空白、去空的字符串列表（保留用户顺序，不去重）。

    去重仍由前端计划（同批重复行只跑一次）负责：服务端再自作主张去重，会让"哪一行没跑"
    变得无法解释。
    """
    raw = handler_payload_field(payload, "urls")
    if not isinstance(raw, (list, tuple)):
        return []
    return [_text(item) for item in raw if _text(item)]


def _choice(payload: dict[str, Any], key: str, allowed: tuple[str, ...], default: str) -> str:
    """枚举取值：认不出来的按默认值（与路由的 pydantic 默认一致，不新增错误码）。"""
    value = _text(handler_payload_field(payload, key)).lower()
    return value if value in allowed else default


def _bounded_int(payload: dict[str, Any], key: str, low: int, high: int, default: int) -> int:
    """整数入参按路由的 ``ge/le`` 口径夹紧，脏值回落默认值。"""
    raw = handler_payload_field(payload, key)
    if isinstance(raw, bool) or raw is None:
        return default
    try:
        value = int(raw)
    except (TypeError, ValueError):
        return default
    return max(low, min(value, high))


def _fail_reason(exc: Exception) -> str:
    """与 ``api/job_import_url._map_error`` 同一组分类，只取可直接展示的那句原文。"""
    if isinstance(exc, ValueError) and not str(exc).strip():
        return "这条链接的地址不合法"
    return str(exc).strip() or "这条链接抓取失败"


def _entry_of(index: int, url: str, preview: dict[str, Any]) -> dict[str, Any]:
    """单条链接的抓取诊断（前端据此显示"每条链接抓了几页 / 识别出几条"）。"""
    return {
        "index": index,
        "url": url,
        "page_url": _text(preview.get("url")),
        "engine": _text(preview.get("engine")),
        "method": _text(preview.get("method")),
        "fetched_on": _text(preview.get("fetched_on")),
        "count": len(preview.get("rows") or []),
        "warnings": list(preview.get("warnings") or []),
        "pages_requested": int(preview.get("pages_requested") or 1),
        "pages_fetched": int(preview.get("pages_fetched") or 1),
        "truncated": bool(preview.get("truncated")),
        "stop_reason": _text(preview.get("stop_reason")) or "no_next",
    }


def _preview_one(ctx: Any, url: str, options: dict[str, Any], limiter: HostRateLimiter) -> dict:
    """抓一条链接并返回预览响应（``preview_out`` 的形状，与 HTTP 路由逐字一致）。

    抓取与收尾是同步 IO（网络 / 限速等待 / 读库标"已在库"），抽取可能调模型：
    全段交给 ``ctx.drive``，取消才能打断挂起的 await；``run_sync`` 在循环里把同步段
    挪出事件循环（抓取十几秒不该占着 loop）。

    会话按条新开：``preview_from_url`` 的三段式会在收尾关闭会话（与 HTTP 路由"请求即会话"
    同一纪律），任务自己的 ``ctx.session`` 只用于进度上报，不混进来。
    """
    db = ctx.open_session()
    box: dict[str, Any] = {}

    async def run() -> None:
        box["preview"] = await preview_from_url(
            db,
            url,
            engine=options["engine"],
            limit=options["limit"],
            intent=options["intent"],
            pages=options["pages"],
            limiter=limiter,
        )

    try:
        ctx.drive(run())
    finally:
        db.close()
    preview = box.get("preview")
    if not isinstance(preview, dict):
        raise AiTaskHandlerError(_EMPTY_RESULT_TEXT)
    return preview


def handle_job_url_import(ctx: Any) -> None:
    """逐条抓取链接，结果与单条预览同形；单条失败只进 ``failed``，不拖垮整批。

    payload：``{"urls": [str, ...], "engine"?: "auto"|"http"|"browser"|"deepseek",
    "limit"?: int, "intent"?: "auto"|"job_list"|"job_detail", "pages"?: int}``。
    结果：``{"rows", "failed", "total", "requested", "entries"}``——
    ``rows`` 是各条链接预览行的拼接（字段与 ``/from-url/preview`` 的 ``rows`` 同形，
    前端直接塞进既有预览表），``entries`` 是逐链接诊断（第几条、抓了几页、识别出几条）。
    """
    urls = _urls_of(ctx.payload)
    if not urls:
        raise AiTaskHandlerError("缺少要抓取的岗位链接")
    if len(urls) > MAX_BATCH_URLS:
        raise AiTaskHandlerError(f"一次最多抓取 {MAX_BATCH_URLS} 条链接，请分批导入")

    options = {
        "engine": _choice(ctx.payload, "engine", _ENGINES, "auto"),
        "intent": _choice(ctx.payload, "intent", _INTENTS, "auto"),
        "limit": _bounded_int(ctx.payload, "limit", 0, MAX_PREVIEW_ROWS, 0),
        "pages": _bounded_int(ctx.payload, "pages", 1, MAX_LIST_PAGES, 1),
    }
    # 整批共用一个限速器：逐条各建一个 JobFetcher 会把「同域 ≥2s」丢掉（见模块 docstring）。
    limiter = HostRateLimiter(min_interval=float(FetchConfig().min_interval))

    rows: list[dict[str, Any]] = []
    failed: list[dict[str, Any]] = []
    entries: list[dict[str, Any]] = []
    total = len(urls)
    ctx.set_progress(2, f"正在准备抓取 {total} 条链接")
    for index, url in enumerate(urls):
        # 条与条之间唯一的取消检查点：用户点了停止，后面的链接一条请求都不发。
        ctx.check_canceled()
        try:
            preview = _preview_one(ctx, url, options, limiter)
        except (UrlRejected, WebFetchError, WebExtractError, ValueError) as exc:
            # 单条失败进 failed：整批仍算跑完，用户能看到"哪条失败、为什么"。
            logger.info("岗位 URL 批量抓取：第 %s 条失败（%s）", index + 1, type(exc).__name__)
            failed.append({"url": url, "message": _fail_reason(exc)})
        else:
            entries.append(_entry_of(index, url, preview))
            batch_rows = preview.get("rows") or []
            if not batch_rows:
                # 页面打开了但没有岗位结构：这是"这条链接"的失败，不是整批的失败。
                failed.append({"url": url, "message": _EMPTY_RESULT_TEXT})
            rows.extend(batch_rows)
        done = index + 1
        ctx.set_progress(int(done / total * 100), f"已抓取 {done}/{total}")

    ctx.set_result(
        {
            "rows": rows,
            "failed": failed,
            "total": len(rows),
            "requested": total,
            "entries": entries,
        }
    )


# ===== 注册（导入即生效，见 ai_task_registry._ensure_handlers_loaded） =====

register_ai_task_handler(AI_TASK_KIND_JOB_URL_IMPORT, handle_job_url_import)

__all__ = ["MAX_BATCH_URLS", "handle_job_url_import"]
