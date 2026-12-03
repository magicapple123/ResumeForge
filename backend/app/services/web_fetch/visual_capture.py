# SPDX-License-Identifier: Apache-2.0
"""视觉重抓的截图段：在**已授权的投递浏览器**里打开岗位页，只截岗位内容区域。

为什么单独一个模块：``fetcher``（437 行）与 ``import_service``（482 行）都已贴住 500 行
预算，而这段逻辑（开标签 → 导航 → 等渲染 → 量内容区域 → ``Page.captureScreenshot`` →
按体积缩图）与既有文本抓取是两条不同的证据链。放在一起会让两边都难以单独测试。

几处刻意的取舍：

- **新标签页、抓完就关**：不导航用户正在看的页面（与 ``browser_engine.fetch_with_browser``
  同一条边界，理由见那边的注释）；
- **导航之后再校验一次 URL**：浏览器内部的重定向不经过本进程，落在内网/本机地址时必须
  拒绝——这条边界与 http 引擎共用同一个 ``resolve_and_check``；
- **高度上限 1600px、PNG ≤ 4MB**：截图要交给模型，太大既慢又容易被服务商直接拒绝；
  超限先按比例缩小（最多试四档），仍超限就报可展示原因，而不是把几十 MB 的图发出去；
- **错误分两类**：页面打不开 / 没有岗位内容 → ``WebExtractError``（HTTP 422，用户该换链接
  或先登录）；浏览器或 CDP 本身失败 → ``WebFetchError``（HTTP 502，用户该检查投递浏览器）。
  两条对用户的出路完全不同，混成一种就只剩一句"视觉重抓失败"。

测试注入 ``manager_factory`` 与假 CDP 客户端，不启动真实浏览器、不依赖外网。
"""

from __future__ import annotations

import base64
import binascii
import logging
import time
from dataclasses import dataclass, field
from typing import Any

from .browser_engine import (
    CDP_TIMEOUT_SECONDS,
    FINAL_URL_JS,
    INNER_TEXT_JS,
    PAGE_READY_PROBE_JS,
    PAGE_READY_TIMEOUT_SECONDS,
    PAGE_SETTLE_SECONDS,
    page_is_ready,
)
from .errors import WebExtractError, WebFetchError
from .url_policy import UrlRejected, resolve_and_check

logger = logging.getLogger(__name__)

#: 截图高度上限（CSS px）。1600 是"一屏岗位详情刚好够、又不至于让模型看图变慢"的经验值。
MAX_CAPTURE_HEIGHT = 1600
#: 截图宽度上限：超宽页面（1920+ 的双栏）截进来只会让模型更难读，直接裁到主区域宽度。
MAX_CAPTURE_WIDTH = 1600
#: 最小可接受宽度：再窄的容器多半是折叠的侧栏/A11y 隐藏节点，不是岗位正文。
MIN_CAPTURE_WIDTH = 320
#: 内容容器判据：宽高都小于这两个值的命中一律不认（那是图标容器/徽标行）。
MIN_CONTAINER_WIDTH = 240
MIN_CONTAINER_HEIGHT = 120
#: PNG 字节上限（4 MB）：服务商对 base64 图片大小普遍有硬限制，别等 400 再猜。
MAX_PNG_BYTES = 4 * 1024 * 1024
#: 缩图档位：先原尺寸，再逐档降到 40%。四档之内足够压到 4 MB 以下。
_SCALE_STEPS = (1.0, 0.75, 0.55, 0.4)
#: 页面正文少于此长度且没命中内容容器 → 判"没有岗位内容"（登录墙/空壳/已下架）。
MIN_PAGE_TEXT_CHARS = 30

#: 常见的岗位详情容器（描述/职责区）。顺序即优先级：越具体的越靠前。
#: 用 ``class*=`` 是因为这些站的类名都带哈希后缀（``job-detail__content-a1b2c3``）。
_CONTAINER_SELECTORS = (
    "[class*='job-detail']",
    "[class*='jobDetail']",
    "[class*='job-desc']",
    "[class*='job_desc']",
    "[class*='jobDescription']",
    "[class*='position-detail']",
    "[class*='positionDetail']",
    "[class*='jd-content']",
    "[class*='job-sec']",
    "#job-detail",
    ".job-detail",
    ".job-desc",
    "article",
    "main",
)


@dataclass(frozen=True)
class CaptureRegion:
    """一步截图的范围（CSS px，页面坐标系）；``matched`` 为空表示退回整页。"""

    x: float = 0.0
    y: float = 0.0
    width: float = MIN_CAPTURE_WIDTH
    height: float = 1.0
    matched: str = ""


@dataclass(frozen=True)
class JobCapture:
    """视觉重抓的截图产物：PNG 字节 + 它覆盖的尺寸 + 页面正文（供锚定用）。"""

    url: str
    text: str
    png: bytes
    width: int
    height: int
    region: CaptureRegion = field(default_factory=CaptureRegion)

    @property
    def byte_size(self) -> int:
        return len(self.png)

    def data_url(self) -> str:
        """``data:image/png;base64,…`` 形态：识别链路（``images/images`` 分支）只吃这个。"""
        encoded = base64.b64encode(self.png).decode("ascii")
        return f"data:image/png;base64,{encoded}"


def _default_manager(db: Any) -> Any:
    """默认浏览器管理器（与投递台共用一个实例，因此复用已登录/已授权的会话）。

    做成模块级函数是为了让测试能替换成假 manager：``capture_job_page`` 在调用时解析它，
    替换目标留在本模块命名空间里，不会因为别处改成直接 import 而静默失效。
    """
    from ..apply import get_browser_manager

    return get_browser_manager(db)


def _content_rect_js() -> str:
    """量出岗位内容容器在**页面坐标系**里的矩形；一个都命不中就退回整页。"""
    selectors = ", ".join(f'"{item}"' for item in _CONTAINER_SELECTORS)
    return (
        "(() => {"
        f" const selectors = [{selectors}];"
        " const doc = document.documentElement;"
        " const pageWidth = Math.max(doc ? doc.scrollWidth : 0, window.innerWidth || 0);"
        " const pageHeight = Math.max(doc ? doc.scrollHeight : 0, window.innerHeight || 0);"
        " for (const selector of selectors) {"
        "  let el = null;"
        "  try { el = document.querySelector(selector); } catch (err) { el = null; }"
        "  if (!el) { continue; }"
        "  const rect = el.getBoundingClientRect();"
        f"  if (rect && rect.width >= {MIN_CONTAINER_WIDTH} && rect.height >= {MIN_CONTAINER_HEIGHT}) {{"
        "   return {x: rect.x + (window.scrollX || 0), y: rect.y + (window.scrollY || 0),"
        "    width: rect.width, height: rect.height, selector: selector,"
        "    pageWidth: pageWidth, pageHeight: pageHeight};"
        "  }"
        " }"
        " return {x: 0, y: 0, width: pageWidth, height: pageHeight, selector: '',"
        "  pageWidth: pageWidth, pageHeight: pageHeight};"
        "})()"
    )


def _number(value: Any, fallback: float = 0.0) -> float:
    try:
        parsed = float(value or 0)
    except (TypeError, ValueError):
        return fallback
    return parsed if parsed == parsed else fallback  # 排除 NaN


def plan_region(rect: Any) -> CaptureRegion:
    """把页面量出的矩形收敛成可截图的区域（纯函数，便于单测）。

    - 负坐标夹到 0（``getBoundingClientRect`` 在滚动后会是负数）；
    - 宽度夹在 [``MIN_CAPTURE_WIDTH``, ``MAX_CAPTURE_WIDTH``]；
    - 高度截断到 ``MAX_CAPTURE_HEIGHT``——这是"不把整页一万像素塞给模型"的硬上限。
    """
    data: dict[str, Any] = rect if isinstance(rect, dict) else {}
    page_width = max(_number(data.get("pageWidth")), MIN_CAPTURE_WIDTH)
    page_height = max(_number(data.get("pageHeight")), 1.0)
    width = _number(data.get("width")) or page_width
    height = _number(data.get("height")) or page_height
    return CaptureRegion(
        x=max(_number(data.get("x")), 0.0),
        y=max(_number(data.get("y")), 0.0),
        width=min(max(width, MIN_CAPTURE_WIDTH), MAX_CAPTURE_WIDTH),
        height=min(max(height, 1.0), MAX_CAPTURE_HEIGHT),
        matched=str(data.get("selector") or "")[:120],
    )


def _capture_png(client: Any, region: CaptureRegion) -> tuple[bytes, int, int]:
    """截一次图；超过 ``MAX_PNG_BYTES`` 就按档位缩小重截。

    Returns:
        ``(png 字节, 实际像素宽, 实际像素高)``——像素尺寸按 ``clip.scale`` 折算后回报，
        用户看到的"截图 1280×1600"必须与实际发给模型的图一致。
    """
    last_size = 0
    for scale in _SCALE_STEPS:
        payload = {
            "format": "png",
            "captureBeyondViewport": True,
            "clip": {
                "x": region.x,
                "y": region.y,
                "width": region.width,
                "height": region.height,
                "scale": scale,
            },
        }
        raw = client.send("Page.captureScreenshot", payload, timeout=CDP_TIMEOUT_SECONDS)
        inline = raw.get("data") if isinstance(raw, dict) else None
        if not isinstance(inline, str) or not inline:
            raise WebFetchError("浏览器没有返回截图，请稍后重试")
        try:
            png = base64.b64decode(inline)
        except (binascii.Error, ValueError) as exc:
            raise WebFetchError("截图数据无法解析，请稍后重试") from exc
        last_size = len(png)
        if last_size <= MAX_PNG_BYTES:
            if scale < 1.0:
                logger.info("截图超过体积上限，已缩放到 %s 后重截（%s 字节）", scale, last_size)
            return (
                png,
                max(1, round(region.width * scale)),
                max(1, round(region.height * scale)),
            )
    raise WebFetchError(
        f"这一页截图约 {last_size // 1024} KB，缩小到 {int(_SCALE_STEPS[-1] * 100)}% 后仍超过 "
        f"{MAX_PNG_BYTES // (1024 * 1024)} MB 上限，无法交给模型识别；请改用文字预览"
    )


def _page_unavailable(_state: dict[str, Any]) -> Exception:
    """等待超时：给用户一条能自救的原因，而不是 CDP 的 "Runtime.evaluate" 超时。"""
    return WebExtractError("浏览器打开这个页面超时，页面可能太慢、要求登录或需要验证")


def _close_tab(manager: Any, tab_id: str) -> None:
    """关掉临时标签页（失败只记日志：留着比抛异常好，与 ``browser_engine`` 一致）。"""
    if not tab_id or manager is None:
        return
    try:
        closer = manager.client()
        closer.send("Target.closeTarget", {"targetId": tab_id})
        closer.close()
    except Exception:  # noqa: BLE001 - 清理失败不影响已经拿到的截图
        logger.debug("关闭视觉重抓的临时标签页失败", exc_info=True)


def capture_job_page(
    db: Any,
    url: str,
    *,
    manager_factory: Any = None,
    resolver: Any = None,
    ready_timeout: float = PAGE_READY_TIMEOUT_SECONDS,
    settle_seconds: float | None = None,
) -> JobCapture:
    """打开 ``url`` 并截取岗位内容区域（同步 IO，调用方必须放进线程池）。

    ``resolver`` 与 http / browser 两档同源：编排层传同一个解析器，三档才用同一套 SSRF
    判据；默认 ``None`` = 真实 DNS 解析。

    ``settle_seconds=None`` 表示"取模块里的默认静置时长"——**不把默认值绑进签名**，
    离线测试才能把等待关掉（否则每个用例白等 2 秒）。

    收尾一律 ``db.close()``：浏览器初始化要读投递配置（可能还要迁移 Cookie），读完就该
    归还 SQLite 连接——截图这几秒不该占着会话，同进程的其它请求不必排在它后面。
    """
    from ..browser.cdp_client.base import CdpError
    from ..browser.page_ready import ReadyWait, wait_for_page_state

    factory = manager_factory or _default_manager
    manager = None
    client = None
    tab_id = ""
    target = url
    try:
        # URL 校验放进 try 里：它在 finally 之前失败时也要把会话归还（错误映射由路由做）。
        target = resolve_and_check(url, resolver=resolver)
        manager = factory(db)
        if not manager.is_active():
            manager.start()
        client = manager.client()
        try:
            tab_id = client.new_tab("about:blank")
        except Exception:  # noqa: BLE001 - 开新标签失败就退回当前标签（宁可这样也不整次失败）
            logger.debug("视觉重抓新建标签页失败，回落到当前标签", exc_info=True)
            tab_id = ""
        navigated = client.navigate(target, timeout=CDP_TIMEOUT_SECONDS)
        if isinstance(navigated, dict) and navigated.get("errorText"):
            raise WebExtractError("浏览器打不开这个页面（地址可能失效或被站点拦截）")
        wait_for_page_state(
            lambda: client.evaluate(PAGE_READY_PROBE_JS, timeout=CDP_TIMEOUT_SECONDS),
            is_ready=page_is_ready,
            on_timeout=_page_unavailable,
            config=ReadyWait(timeout=ready_timeout),
        )
        if settle_seconds is None:
            settle_seconds = PAGE_SETTLE_SECONDS
        if settle_seconds > 0:
            # 首屏 XHR 常在"页面可用"之后才把岗位正文渲染出来（与 browser_engine 同口径）。
            time.sleep(settle_seconds)
        final_url = str(client.evaluate(FINAL_URL_JS, timeout=CDP_TIMEOUT_SECONDS) or target)
        # 浏览器内部的重定向不经过本进程：落地后必须重新校验一次，内网/本机一律拒绝。
        resolve_and_check(final_url, resolver=resolver)
        text = str(client.evaluate(INNER_TEXT_JS, timeout=CDP_TIMEOUT_SECONDS) or "")
        region = plan_region(client.evaluate(_content_rect_js(), timeout=CDP_TIMEOUT_SECONDS))
        if not region.matched and len(text.strip()) < MIN_PAGE_TEXT_CHARS:
            # 既没有岗位容器、正文也几乎为空：登录墙 / 空壳 SPA / 已下架页都是这个样子。
            # 先判再截，省掉一次无意义的截图（也避免把一张空白图发给模型）。
            raise WebExtractError(
                "这个页面没有可识别的岗位内容（可能是登录页、空页面或岗位已下架）；"
                "请先在该站点登录后重试，或改用文字预览"
            )
        png, width, height = _capture_png(client, region)
        return JobCapture(
            url=final_url,
            text=text,
            png=png,
            width=width,
            height=height,
            region=region,
        )
    except (WebFetchError, WebExtractError, UrlRejected):
        raise
    except CdpError as exc:
        logger.warning("视觉重抓的 CDP 调用失败：%s", target, exc_info=True)
        raise WebFetchError("浏览器截图失败，请确认投递浏览器仍在运行后重试") from exc
    except Exception as exc:  # noqa: BLE001 - 统一收敛成可展示原因
        logger.warning("视觉重抓失败：%s", target, exc_info=True)
        raise WebFetchError("视觉重抓失败，请稍后重试") from exc
    finally:
        if client is not None:
            try:
                client.close()
            except Exception:  # noqa: BLE001
                logger.debug("关闭视觉重抓的浏览器客户端失败", exc_info=True)
        _close_tab(manager, tab_id)
        if db is not None:
            db.close()


__all__ = [
    "CaptureRegion",
    "JobCapture",
    "MAX_CAPTURE_HEIGHT",
    "MAX_CAPTURE_WIDTH",
    "MAX_PNG_BYTES",
    "MIN_PAGE_TEXT_CHARS",
    "capture_job_page",
    "plan_region",
]
