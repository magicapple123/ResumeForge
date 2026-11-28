# SPDX-License-Identifier: Apache-2.0
"""JSON-RPC 2.0 信封与 ``text/event-stream`` 解析（手写，不引 ``mcp`` SDK）。

## 为什么手写

``mcp`` SDK 会带进 pydantic / anyio / httpx-sse 一串依赖，而本应用只用它的 **tools
子集**（``initialize`` / ``notifications/initialized`` / ``tools/list`` / ``tools/call``）。
协议本身是 40 行能说清的 JSON-RPC 2.0：请求带 ``id``、通知不带、响应带 ``result`` 或
``error``。代价是版本兼容要自己维护——所以版本锁在 ``_types.PROTOCOL_VERSION`` 一处。

## SSE 只解析到"能取出 JSON"为止

streamable HTTP 的响应可能是 ``application/json``，也可能是 ``text/event-stream``。后者
不需要完整的 EventSource 实现：按空行切事件、把 ``data:`` 行拼起来、忽略注释与其他字段
（``event:`` / ``id:`` / ``retry:``）。多行 ``data:`` 必须按 SSE 规范用换行拼接——把每行
单独当 JSON 解析会在"JSON 被格式化过"的对端上失败，而那种对端是合法实现。

## 错误一律抛 :class:`McpProtocolError`

"对端应了但不是 MCP"必须与"连不上"区分开（见 ``_types`` 模块注释）。JSON-RPC 的
``error`` 对象里 ``code`` / ``message`` 会原样带出来，方便用户判断是自己 endpoint 填错
还是对端拒绝了这个工具。
"""

from __future__ import annotations

import json
from collections.abc import Iterable
from typing import Any

from ._types import McpProtocolError

#: JSON-RPC 里"通知"没有 id；本模块用这个哨兵而不是 None 判断（id 合法值可以是 0）。
NO_ID = object()


def build_request(
    request_id: int | str, method: str, params: dict[str, Any] | None = None
) -> dict[str, Any]:
    """构造一条 JSON-RPC 请求（有 id，期待响应）。"""
    payload: dict[str, Any] = {"jsonrpc": "2.0", "id": request_id, "method": str(method)}
    if params is not None:
        payload["params"] = params
    return payload


def build_notification(method: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
    """构造一条 JSON-RPC 通知（无 id，不期待响应）。"""
    payload: dict[str, Any] = {"jsonrpc": "2.0", "method": str(method)}
    if params is not None:
        payload["params"] = params
    return payload


def dumps(payload: dict[str, Any]) -> str:
    """序列化成一行（stdio 用行分隔 JSON，**不是** LSP 的 Content-Length 帧）。"""
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":"))


def parse_json_line(line: str) -> dict[str, Any] | None:
    """把一行文本解析成 JSON 对象；空行/非 JSON/非对象一律返回 None（跳过而不是炸）。"""
    text = (line or "").strip()
    if not text:
        return None
    try:
        payload = json.loads(text)
    except (ValueError, TypeError):
        return None
    return payload if isinstance(payload, dict) else None


def extract_result(payload: dict[str, Any], *, expect_id: int | str | None = None) -> dict:
    """从响应信封里取 ``result``；``error`` 或结构不对时抛 :class:`McpProtocolError`。"""
    if not isinstance(payload, dict):
        raise McpProtocolError("MCP 响应不是 JSON 对象")
    error = payload.get("error")
    if isinstance(error, dict):
        code = error.get("code")
        message = str(error.get("message") or "").strip()
        raise McpProtocolError(f"MCP 返回错误（{code}）：{message or '没有说明'}")
    if "result" not in payload:
        raise McpProtocolError("MCP 响应里没有 result")
    if expect_id is not None and payload.get("id") not in (expect_id, None):
        raise McpProtocolError("MCP 响应的 id 与请求不匹配")
    result = payload["result"]
    if not isinstance(result, dict):
        raise McpProtocolError("MCP 响应的 result 不是对象")
    return result


def response_id(payload: dict[str, Any]) -> Any:
    """响应的 id；通知（无 id）返回 :data:`NO_ID`。"""
    return payload.get("id", NO_ID)


class SseDecoder:
    """增量式 ``text/event-stream`` 解码器：喂文本分片，取出其中的 JSON 载荷。

    一次 :meth:`feed` 可能吐出 0..n 个载荷（一个网络分片里可能含多个事件，也可能连一个
    事件都没写完）。:meth:`close` 处理"流结束时没有收尾空行"的对端——那是不合规但常见
    的实现，不兜住会让一次成功的调用被误判成超时。
    """

    def __init__(self) -> None:
        self._buffer = ""
        self._data_lines: list[str] = []

    def feed(self, chunk: str) -> list[dict[str, Any]]:
        """喂一个文本分片，返回已经完整的事件载荷。"""
        if not chunk:
            return []
        self._buffer += chunk
        payloads: list[dict[str, Any]] = []
        while True:
            index = self._buffer.find("\n")
            if index < 0:
                break
            line = self._buffer[:index]
            self._buffer = self._buffer[index + 1 :]
            payload = self._consume_line(line.rstrip("\r"))
            if payload is not None:
                payloads.append(payload)
        return payloads

    def close(self) -> list[dict[str, Any]]:
        """流结束时收尾：处理残留行与未以空行结束的事件。"""
        payloads: list[dict[str, Any]] = []
        if self._buffer.strip():
            payload = self._consume_line(self._buffer.rstrip("\r"))
            if payload is not None:
                payloads.append(payload)
        self._buffer = ""
        trailing = self._flush_event()
        if trailing is not None:
            payloads.append(trailing)
        return payloads

    def _consume_line(self, line: str) -> dict[str, Any] | None:
        if not line.strip():
            return self._flush_event()
        if line.startswith(":"):
            # 注释行（部分实现对端用它做心跳）：不参与事件，也不清空已累积的 data。
            return None
        field, _, value = line.partition(":")
        name = field.strip()
        if name != "data":
            return None
        self._data_lines.append(value[1:] if value.startswith(" ") else value)
        return None

    def _flush_event(self) -> dict[str, Any] | None:
        if not self._data_lines:
            return None
        raw = "\n".join(self._data_lines)
        self._data_lines = []
        return parse_json_line(raw)


def decode_body(body: str, content_type: str) -> list[dict[str, Any]]:
    """按 Content-Type 解出响应载荷（JSON 或 SSE）。

    ``content_type`` 缺省时按"先试整段 JSON，再按 SSE 解"处理：一些实现对端不回
    Content-Type，直接当 SSE 解会把合法 JSON 撕成碎片。
    """
    text = body or ""
    lowered = (content_type or "").casefold()
    if "text/event-stream" in lowered:
        decoder = SseDecoder()
        return [*decoder.feed(text), *decoder.close()]
    if "json" in lowered or not lowered:
        single = parse_json_line(text)
        if single is not None:
            return [single]
        decoder = SseDecoder()
        return [*decoder.feed(text), *decoder.close()]
    raise McpProtocolError(f"MCP 响应类型不支持：{content_type}")


def pick_response(
    payloads: Iterable[dict[str, Any]], request_id: int | str
) -> dict[str, Any] | None:
    """从一批载荷里挑出 id 匹配的那条响应（通知/别的事件直接跳过）。"""
    for payload in payloads:
        if response_id(payload) == request_id:
            return payload
    return None


__all__ = [
    "NO_ID",
    "SseDecoder",
    "build_notification",
    "build_request",
    "decode_body",
    "dumps",
    "extract_result",
    "parse_json_line",
    "pick_response",
    "response_id",
]
