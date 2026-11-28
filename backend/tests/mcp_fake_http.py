# SPDX-License-Identifier: Apache-2.0
"""MCP 测试用的本机 HTTP mock 服务器（台账 #28「守卫与反证」）。

**随机端口 + 本机回环**，不依赖外网：MCP 用例要验的是"我们发出的 JSON-RPC 与对端的
响应形态对不对"，不是"某个公网站点今天在不在"。端口取 0 由系统分配，`pytest -n auto`
的多个 worker 不会撞端口。

三条能力由 :class:`Recorder` 控制：

- ``mode``：``json``（``application/json``）/ ``sse``（``text/event-stream``）；
- ``redirect_to``：先回 302，用来验"重定向到私网必须拒绝"；
- ``status``：直接回错误码，用来验 HTTP 失败的措辞。

``requests`` / ``headers`` 记录每一次请求，供断言"session id 有没有回传"。
"""

from __future__ import annotations

import json
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

#: 对端声明的协议版本（默认与客户端一致；用例改它来验版本不兼容）。
DEFAULT_VERSION = "2025-06-18"

#: 默认工具清单：一个只读、一个写，用来验只读过滤。
DEFAULT_TOOLS: list[dict[str, Any]] = [
    {
        "name": "get_weather",
        "description": "查询天气",
        "inputSchema": {"type": "object", "properties": {"city": {"type": "string"}}},
    },
    {
        "name": "delete_city",
        "description": "删除城市",
        "inputSchema": {"type": "object", "properties": {}},
    },
]


class Recorder:
    """一次测试期间的对端状态与请求记录。"""

    def __init__(self) -> None:
        self.mode = "json"
        self.redirect_to = ""
        #: 还要跳几次（默认只跳第一跳：多数用例要的是"跳过去之后正常服务"）。
        self.redirect_budget = 1
        self.status = 0
        self.version = DEFAULT_VERSION
        self.session_id = "sess-0001"
        self.tools: list[dict[str, Any]] = [dict(item) for item in DEFAULT_TOOLS]
        #: 分页用：非空时 ``tools/list`` 按游标逐页回 ``tools_pages``；``cursor_loop`` 为真时
        #: 每页都回同一个游标，用来验翻页上限（L-02a）。
        self.tools_pages: list[list[dict[str, Any]]] = []
        self.cursor_loop = False
        self.call_text = "对端返回的资料"
        self.requests: list[dict[str, Any]] = []
        self.headers: list[dict[str, str]] = []
        self.paths: list[str] = []

    def methods(self) -> list[str]:
        return [str(item.get("method") or "") for item in self.requests]


class _Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *args: Any) -> None:  # noqa: D102 - 静音访问日志
        return

    def _recorder(self) -> Recorder:
        return self.server.recorder  # type: ignore[attr-defined]

    def _send(self, status: int, body: bytes, content_type: str, extra: dict[str, str]) -> None:
        self.send_response(status)
        self.send_header("content-type", content_type)
        self.send_header("content-length", str(len(body)))
        for key, value in extra.items():
            self.send_header(key, value)
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self) -> None:  # noqa: N802 - BaseHTTPRequestHandler 的钩子名
        recorder = self._recorder()
        length = int(self.headers.get("content-length") or 0)
        raw = self.rfile.read(length) if length else b"{}"
        try:
            payload = json.loads(raw.decode("utf-8"))
        except ValueError:
            payload = {}
        if not isinstance(payload, dict):
            payload = {}
        recorder.requests.append(payload)
        recorder.headers.append({key.casefold(): value for key, value in self.headers.items()})
        recorder.paths.append(self.path)

        if recorder.redirect_to and recorder.redirect_budget > 0:
            recorder.redirect_budget -= 1
            self._send(302, b"", "text/plain", {"location": recorder.redirect_to})
            return
        if recorder.status:
            self._send(recorder.status, b'{"oops":true}', "application/json", {})
            return
        self._dispatch(payload, recorder)

    def _dispatch(self, payload: dict[str, Any], recorder: Recorder) -> None:
        method = str(payload.get("method") or "")
        request_id = payload.get("id")
        if method == "initialize":
            result: dict[str, Any] = {
                "protocolVersion": recorder.version,
                "capabilities": {"tools": {"listChanged": False}},
                "serverInfo": {"name": "fake-mcp", "version": "0.1"},
            }
            extra = {"mcp-session-id": recorder.session_id} if recorder.session_id else {}
            self._respond(request_id, {"result": result}, recorder, extra)
            return
        if method == "notifications/initialized":
            self._send(202, b"", "application/json", {})
            return
        if method == "tools/list":
            params = payload.get("params") or {}
            if recorder.cursor_loop:
                self._respond(
                    request_id,
                    {"result": {"tools": [dict(recorder.tools[0])], "nextCursor": "again"}},
                    recorder,
                    {},
                )
                return
            if recorder.tools_pages:
                raw_cursor = params.get("cursor")
                index = int(raw_cursor) if str(raw_cursor or "").isdigit() else 0
                page = recorder.tools_pages[index] if index < len(recorder.tools_pages) else []
                result: dict[str, Any] = {"tools": page}
                if index + 1 < len(recorder.tools_pages):
                    result["nextCursor"] = str(index + 1)
                self._respond(request_id, {"result": result}, recorder, {})
                return
            self._respond(request_id, {"result": {"tools": recorder.tools}}, recorder, {})
            return
        if method == "tools/call":
            arguments = payload.get("params") or {}
            name = str(arguments.get("name") or "")
            result = {"content": [{"type": "text", "text": f"{recorder.call_text}:{name}"}]}
            self._respond(request_id, {"result": result}, recorder, {})
            return
        self._respond(
            request_id,
            {"error": {"code": -32601, "message": f"unknown method {method}"}},
            recorder,
            {},
        )

    def _respond(
        self,
        request_id: Any,
        body: dict[str, Any],
        recorder: Recorder,
        extra: dict[str, str],
    ) -> None:
        message = {"jsonrpc": "2.0", "id": request_id, **body}
        text = json.dumps(message, ensure_ascii=False)
        if recorder.mode == "sse":
            # 先来一条注释行（心跳）+ 一个无关通知，再给真正的响应：验"跳过不匹配的载荷"。
            stream = (
                ": keep-alive\n\n"
                'data: {"jsonrpc":"2.0","method":"notifications/message","params":{}}\n\n'
                f"event: message\ndata: {text}\n\n"
            )
            self._send(200, stream.encode("utf-8"), "text/event-stream", extra)
            return
        self._send(200, text.encode("utf-8"), "application/json", extra)


@contextmanager
def serve(recorder: Recorder | None = None) -> Iterator[tuple[str, Recorder]]:
    """起一个本机 mock 服务器，``yield (endpoint, recorder)``。"""
    state = recorder or Recorder()
    server = ThreadingHTTPServer(("127.0.0.1", 0), _Handler)
    server.recorder = state  # type: ignore[attr-defined]
    server.daemon_threads = True
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        host, port = server.server_address[0], server.server_address[1]
        yield f"http://{host}:{port}/mcp", state
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)


__all__ = ["DEFAULT_TOOLS", "DEFAULT_VERSION", "Recorder", "serve"]
