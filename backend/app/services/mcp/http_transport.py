# SPDX-License-Identifier: Apache-2.0
"""MCP 的 HTTP（streamable）传输（台账 #28 §2）。

一条会话的固定顺序：``initialize`` → ``notifications/initialized`` → ``tools/list`` →
``tools/call``。三个实现细节值得单独说明：

1. **``Mcp-Session-Id`` 必须回传**：streamable HTTP 的对端在 ``initialize`` 的响应头里
   给出会话 id，之后每个请求都要带上；丢掉它就等于每次都是新会话，``tools/call`` 会被
   以"未知会话"拒绝，而错误信息通常只说 400，很难看出是这个原因。
2. **重定向逐跳校验**：``follow_redirects=False`` 自己跟，每一跳都过
   ``ssrf.check_redirect``。交给 httpx 自动跟的话，一个公网 endpoint 只要 302 到
   ``169.254.169.254`` 就能把请求引到云元数据服务——这是 SSRF 守卫最容易被绕过的一环。
3. **SSE 边读边判**：``text/event-stream`` 的对端可能在发完响应后不关流（继续推通知），
   所以一旦收到 id 匹配的响应就立刻跳出并关闭连接；先 ``read()`` 整段会一直等到超时，
   表现成"调用失败但其实已经成功了"。
"""

from __future__ import annotations

from typing import Any
from urllib.parse import urljoin

import httpx

from . import ssrf
from ._types import (
    CLIENT_NAME,
    CLIENT_VERSION,
    DEFAULT_TIMEOUT_SECONDS,
    PROTOCOL_VERSION,
    McpHttpError,
    McpProtocolError,
    McpTransportError,
)
from .jsonrpc import (
    SseDecoder,
    build_notification,
    build_request,
    decode_body,
    extract_result,
    pick_response,
)

#: 会触发"重新校验目标再跟一跳"的状态码。
REDIRECT_STATUSES = frozenset({301, 302, 303, 307, 308})

#: 声明的能力：只做 tools（不声明 resources / prompts / sampling，见台账「遗留待定」）。
CLIENT_CAPABILITIES: dict[str, Any] = {"tools": {"listChanged": False}}


class _Redirect(Exception):
    """内部信号：命中一次重定向，需要校验目标后重发。"""

    def __init__(self, location: str) -> None:
        super().__init__(location)
        self.location = location


class HttpTransport:
    """一台 MCP 服务器的 HTTP 会话（同步；同步是为了能在 FastAPI 的线程池里直接跑）。"""

    def __init__(
        self,
        url: str,
        *,
        allow_loopback: bool = True,
        timeout: float = DEFAULT_TIMEOUT_SECONDS,
        client: httpx.Client | None = None,
    ) -> None:
        self._url = ssrf.check_server_url(url, allow_loopback=allow_loopback)
        self._allow_loopback = allow_loopback
        self._timeout = float(timeout)
        # 注入的 client 由调用方负责关闭（测试与"复用连接池"两种场景都用它）。
        self._external_client = client
        self._client: httpx.Client | None = client
        self._session_id = ""
        self._next_id = 0
        self._initialized = False

    # ===== 生命周期 =====

    def close(self) -> None:
        """关闭自建客户端（注入的客户端不动，归属权在调用方）。"""
        if self._external_client is None and self._client is not None:
            self._client.close()
        self._client = None

    def __enter__(self) -> HttpTransport:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    def _ensure_client(self) -> httpx.Client:
        if self._client is None:
            # 函数级导入：``net_client`` 与 ``net_proxy`` 在模块顶层互相引用（历史原因），
            # 在模块顶层导入它会让"谁的导入在前"决定成败。这里延迟到第一次真正建连。
            from ..net_client import build_client

            # 走统一工厂：``trust_env=False`` 与代理策略只在那里决定（见 net_client 注释）。
            self._client = build_client(
                url=self._url, follow_redirects=False, timeout=self._timeout
            )
        return self._client

    # ===== 单次请求 =====

    def _new_id(self) -> int:
        self._next_id += 1
        return self._next_id

    def _headers(self) -> dict[str, str]:
        headers = {
            "accept": "application/json, text/event-stream",
            "content-type": "application/json",
            "mcp-protocol-version": PROTOCOL_VERSION,
        }
        if self._session_id:
            headers["mcp-session-id"] = self._session_id
        return headers

    def _post_once(
        self, url: str, payload: dict[str, Any], request_id: int | None
    ) -> tuple[list[dict[str, Any]], str]:
        """发一次 POST，返回 ``(载荷列表, 新的 session id)``。"""
        client = self._ensure_client()
        try:
            with client.stream("POST", url, json=payload, headers=self._headers()) as response:
                status = response.status_code
                if status in REDIRECT_STATUSES:
                    raise _Redirect(response.headers.get("location") or "")
                if status >= 400:
                    detail = response.read().decode("utf-8", "replace")[:200]
                    raise McpHttpError(
                        f"MCP 服务返回 HTTP {status}：{detail or '没有响应体'}", status=status
                    )
                session_id = response.headers.get("mcp-session-id") or ""
                if request_id is None:
                    # 通知：对端通常回 202 且没有响应体，读完即走（不等待 id 匹配）。
                    response.read()
                    return [], session_id
                content_type = response.headers.get("content-type") or ""
                if "text/event-stream" in content_type.casefold():
                    return self._read_sse(response, request_id), session_id
                text = "".join(response.iter_text())
        except _Redirect:
            raise
        except httpx.HTTPError as exc:
            raise McpTransportError(f"MCP 请求失败：{exc}") from exc
        return decode_body(text, content_type), session_id

    @staticmethod
    def _read_sse(response: httpx.Response, request_id: int) -> list[dict[str, Any]]:
        """读 SSE 直到拿到 id 匹配的响应（对端不关流时靠这里提前收手）。"""
        decoder = SseDecoder()
        payloads: list[dict[str, Any]] = []
        for chunk in response.iter_text():
            payloads.extend(decoder.feed(chunk))
            if pick_response(payloads, request_id) is not None:
                break
        else:
            payloads.extend(decoder.close())
        return payloads

    def _post(self, payload: dict[str, Any], request_id: int | None) -> dict[str, Any] | None:
        """发请求并按需跟重定向（每一跳都过地址策略）。"""
        url = self._url
        for _hop in range(ssrf.MAX_REDIRECTS + 1):
            try:
                payloads, session_id = self._post_once(url, payload, request_id)
            except _Redirect as redirect:
                location = redirect.location.strip()
                if not location:
                    raise McpProtocolError("MCP 服务返回重定向但没有 Location") from redirect
                # 相对跳转先与当前地址拼成绝对地址，再走同一条判定（fail-closed）。
                target = urljoin(url, location)
                url = ssrf.check_redirect(target, allow_loopback=self._allow_loopback)
                continue
            if session_id:
                self._session_id = session_id
            if request_id is None:
                return None
            matched = pick_response(payloads, request_id)
            if matched is None:
                raise McpProtocolError("MCP 服务没有返回本次请求的响应")
            return matched
        raise McpHttpError("MCP 服务重定向次数过多", status=310)

    # ===== 会话流程 =====

    def initialize(self) -> dict[str, Any]:
        """握手；成功返回对端的 ``initialize`` 结果。"""
        request_id = self._new_id()
        payload = build_request(
            request_id,
            "initialize",
            {
                "protocolVersion": PROTOCOL_VERSION,
                "capabilities": CLIENT_CAPABILITIES,
                "clientInfo": {"name": CLIENT_NAME, "version": CLIENT_VERSION},
            },
        )
        response = self._post(payload, request_id)
        if response is None:  # pragma: no cover - request_id 非空时不会发生
            raise McpProtocolError("MCP 初始化没有响应")
        result = extract_result(response, expect_id=request_id)
        version = str(result.get("protocolVersion") or "")
        if version and version != PROTOCOL_VERSION:
            # 锁版本是为了让"对端不认这一版"明确失败，而不是在后续调用里表现成各种畸形错误。
            raise McpProtocolError(
                f"MCP 服务协议版本不兼容：期望 {PROTOCOL_VERSION}，对端是 {version}"
            )
        # 通知里不带 id，对端也不回响应（spec 要求这一条在 initialize 之后立刻发）。
        self._post(build_notification("notifications/initialized"), None)
        self._initialized = True
        return result

    def list_tools_page(
        self, cursor: str | None = None
    ) -> tuple[list[dict[str, Any]], str | None]:
        """单页 ``tools/list``；返回 ``(工具列表, 下一页游标)``，无下一页时游标为 None。

        分页游标透传给对端：工具数超过一页时，调用方（registry）按 ``nextCursor`` 继续翻页，
        不能只取第一页——否则大对端会静默少列工具（L-02a）。
        """
        request_id = self._new_id()
        params: dict[str, Any] = {"cursor": cursor} if cursor else {}
        response = self._post(build_request(request_id, "tools/list", params), request_id)
        if response is None:  # pragma: no cover
            raise McpProtocolError("MCP 工具列表没有响应")
        result = extract_result(response, expect_id=request_id)
        tools = result.get("tools")
        if not isinstance(tools, list):
            raise McpProtocolError("MCP 工具列表格式不对")
        raw_cursor = result.get("nextCursor")
        next_cursor = str(raw_cursor) if raw_cursor else None
        return [item for item in tools if isinstance(item, dict)], next_cursor

    def list_tools(self) -> list[dict[str, Any]]:
        """``tools/list`` 第一页；分页翻页循环在 registry（L-02a）。"""
        tools, _ = self.list_tools_page()
        return tools

    def call_tool(self, name: str, arguments: dict[str, Any] | None = None) -> dict[str, Any]:
        """``tools/call``；返回原始 result（文本抽取在 :mod:`.registry`）。"""
        request_id = self._new_id()
        response = self._post(
            build_request(
                request_id, "tools/call", {"name": name, "arguments": dict(arguments or {})}
            ),
            request_id,
        )
        if response is None:  # pragma: no cover
            raise McpProtocolError("MCP 工具调用没有响应")
        return extract_result(response, expect_id=request_id)

    def call_method(self, method: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
        """通用的一轮 ``method`` 调用（只做 tools 之外的自定义方法/排障用）。

        与三个具名方法共用同一套信封、session id 与重定向处理，不另写一遍。
        """
        request_id = self._new_id()
        response = self._post(build_request(request_id, method, params), request_id)
        if response is None:  # pragma: no cover
            raise McpProtocolError(f"MCP 方法 {method} 没有响应")
        return extract_result(response, expect_id=request_id)

    @property
    def initialized(self) -> bool:
        return self._initialized

    @property
    def url(self) -> str:
        return self._url


__all__ = ["CLIENT_CAPABILITIES", "REDIRECT_STATUSES", "HttpTransport"]
