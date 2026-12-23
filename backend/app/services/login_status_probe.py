# SPDX-License-Identifier: Apache-2.0
"""Navigate the dedicated browsers and wait for login evidence on the target page."""

from __future__ import annotations

import threading
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from typing import Any
from urllib.parse import urlsplit

from sqlalchemy.orm import Session

from .browser.browser_inputs import BrowserError, validated_browser_url
from .browser.page_ready import ReadyWait, wait_for_page_state

_READ_TIMEOUT = 2.0
_PROBE_WAIT = ReadyWait(timeout=8.0)
_BROWSER_LOCKS = {source: threading.Lock() for source in ("apply_browser", "webform_browser")}
_ERROR_MARKERS = (
    "access denied",
    "service unavailable",
    "internal server error",
    "bad gateway",
    "page not found",
    "页面不存在",
    "页面未找到",
    "服务暂不可用",
    "服务异常",
    "访问受限",
    "verify you are human",
    "安全验证",
)
#: 通用页面探针：站点无关，只取判定所需的文本 / 地址 / 密码框可见性。
#: BOSS 保活等复用方与 :mod:`app.services.login_status` 共用同一份脚本，
#: 不再各自写一遍探测逻辑（Q-23）。
PROBE_SCRIPT = """
(() => ({
  ready: document.readyState !== 'loading',
  href: location.href,
  responseStatus: performance.getEntriesByType('navigation')[0]?.responseStatus || 0,
  text: (document.body?.innerText || '').slice(0, 6000),
  hasPassword: Array.from(document.querySelectorAll('input[type="password"]'))
    .some(input => input.getClientRects().length > 0),
}))()
"""


class BrowserProbeBusy(RuntimeError):
    """A login-status action already owns this browser."""


class _ProbeTimeout(Exception):
    def __init__(self, state: dict[str, Any]) -> None:
        self.state = state


@contextmanager
def browser_operation(source: str) -> Iterator[None]:
    lock = _BROWSER_LOCKS[source]
    if not lock.acquire(blocking=False):
        raise BrowserProbeBusy("浏览器正在检测或打开登录页，请稍后再试")
    try:
        yield
    finally:
        lock.release()


@contextmanager
def open_apply_target(db: Session, url: str) -> Iterator[Any]:
    from .apply import get_browser_manager

    target = validated_browser_url(url)
    manager = get_browser_manager(db)
    manager.start()
    client = manager.client()
    try:
        result = client.navigate(target, timeout=10.0)
        if result.get("errorText") or result.get("isDownload"):
            raise BrowserError("无法打开网页，请检查地址或网络后重试")
        yield client
    finally:
        client.close()


def _same_site(href: str, target: str) -> bool:
    try:
        final = urlsplit(href)
        wanted = urlsplit(target)
    except ValueError:
        return False
    if final.scheme not in ("http", "https") or not final.hostname:
        return False
    if final.hostname == wanted.hostname:
        return True
    # BOSS uses a separate SSO host. Other cross-site redirects cannot prove this site's session.
    return bool(
        wanted.hostname
        and wanted.hostname.endswith(".zhipin.com")
        and final.hostname.endswith(".zhipin.com")
    )


def page_failure(state: dict[str, Any]) -> str:
    status = state.get("responseStatus")
    text = str(state.get("text") or "").strip().casefold()
    if isinstance(status, (int, float)) and status >= 400:
        return "探测页返回错误，请检查网页后再检测"
    if len(text) < 600 and (
        text in {"404", "403", "500", "502", "503", "not found"}
        or any(marker in text for marker in _ERROR_MARKERS)
    ):
        return "探测页显示错误或验证提示，请检查网页后再检测"
    return ""


def read_probe_state(
    client: Any,
    url: str,
    *,
    has_evidence: Callable[[dict[str, Any]], bool],
    config: ReadyWait | None = None,
    extra_script: str = "",
) -> dict[str, Any] | str:
    """Wait for stable login evidence, including content that renders after document load.

    ``config`` 可选覆盖等待预算（如保活按自己的超时调用）；缺省走模块内
    :data:`_PROBE_WAIT`。``extra_script`` 是站点专属可见标记探针（见
    :mod:`app.services.sites.login_markers`），结果合并进通用探针状态；未登记站点传空串。
    """
    previous_url = ""

    def read_once() -> Any:
        state = client.evaluate(PROBE_SCRIPT, timeout=_READ_TIMEOUT)
        if extra_script and isinstance(state, dict):
            extra = client.evaluate(extra_script, timeout=_READ_TIMEOUT)
            if isinstance(extra, dict):
                state = {**state, **extra}
        return state

    def is_ready(state: dict[str, Any]) -> bool:
        nonlocal previous_url
        href = str(state.get("href") or "")
        if not state.get("ready") or not _same_site(href, url):
            previous_url = ""
            return False
        if not (page_failure(state) or has_evidence(state)):
            previous_url = ""
            return False
        stable = href == previous_url
        previous_url = href
        return stable

    try:
        state = wait_for_page_state(
            read_once,
            is_ready=is_ready,
            on_timeout=_ProbeTimeout,
            config=config or _PROBE_WAIT,
        )
    except _ProbeTimeout as error:
        state = error.state
    href = str(state.get("href") or "")
    if not href or not state.get("ready"):
        return "探测页未就绪，请等页面打开后再检测"
    if not _same_site(href, url):
        return "探测页跳转到其他站点，无法判断原站点的登录状态"
    return page_failure(state) or state


__all__ = [
    "PROBE_SCRIPT",
    "BrowserProbeBusy",
    "browser_operation",
    "open_apply_target",
    "page_failure",
    "read_probe_state",
]
