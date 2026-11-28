# SPDX-License-Identifier: Apache-2.0
"""JSON-RPC 信封与 ``text/event-stream`` 解析（台账 #28 §2）。

SSE 这块是手写的，所以用例只钉**协议行为**：分片边界、多行 ``data:``、注释心跳、
CRLF、收尾缺空行、以及"一条流里混着无关通知"——最后一条是最容易写错的地方（把第一个
载荷当成响应，于是 ``tools/list`` 拿到一个空对象）。
"""

from __future__ import annotations

import json

import pytest
from app.services.mcp import jsonrpc
from app.services.mcp._types import McpProtocolError


def test_request_and_notification_envelopes():
    request = jsonrpc.build_request(7, "tools/list", {"cursor": None})
    assert request == {
        "jsonrpc": "2.0",
        "id": 7,
        "method": "tools/list",
        "params": {"cursor": None},
    }
    notification = jsonrpc.build_notification("notifications/initialized")
    assert notification == {"jsonrpc": "2.0", "method": "notifications/initialized"}
    assert "id" not in notification


def test_dumps_is_single_line_utf8_preserving():
    line = jsonrpc.dumps({"method": "tools/call", "params": {"text": "中文"}})
    assert "\n" not in line
    assert "中文" in line


def test_parse_json_line_skips_noise():
    assert jsonrpc.parse_json_line("") is None
    assert jsonrpc.parse_json_line("   ") is None
    assert jsonrpc.parse_json_line("not json") is None
    assert jsonrpc.parse_json_line("[1,2]") is None
    assert jsonrpc.parse_json_line('{"a":1}') == {"a": 1}


def test_extract_result_returns_result_object():
    payload = {"jsonrpc": "2.0", "id": 1, "result": {"tools": []}}
    assert jsonrpc.extract_result(payload, expect_id=1) == {"tools": []}


def test_extract_result_raises_on_error_object():
    payload = {"jsonrpc": "2.0", "id": 2, "error": {"code": -32601, "message": "no method"}}
    with pytest.raises(McpProtocolError) as excinfo:
        jsonrpc.extract_result(payload, expect_id=2)
    assert "-32601" in str(excinfo.value)
    assert "no method" in str(excinfo.value)


@pytest.mark.parametrize(
    "payload",
    (
        {"jsonrpc": "2.0", "id": 3},
        {"jsonrpc": "2.0", "id": 3, "result": "not-an-object"},
        {"jsonrpc": "2.0", "id": 99, "result": {}},
    ),
)
def test_extract_result_rejects_bad_shapes(payload):
    with pytest.raises(McpProtocolError):
        jsonrpc.extract_result(payload, expect_id=3)


def test_sse_decoder_handles_multiple_events_in_one_chunk():
    decoder = jsonrpc.SseDecoder()
    chunk = 'data: {"id":1}\n\ndata: {"id":2}\n\n'
    assert decoder.feed(chunk) == [{"id": 1}, {"id": 2}]
    assert decoder.close() == []


def test_sse_decoder_handles_split_chunks():
    decoder = jsonrpc.SseDecoder()
    assert decoder.feed("da") == []
    assert decoder.feed('ta: {"id"') == []
    assert decoder.feed(":5}\n") == []
    assert decoder.feed("\n") == [{"id": 5}]


def test_sse_decoder_joins_multiline_data():
    """SSE 的多行 ``data:`` 按规范用换行拼接——逐行解析会在"格式化过的 JSON"上失败。"""
    decoder = jsonrpc.SseDecoder()
    payloads = decoder.feed('data: {"a":\ndata: 1}\n\n')
    assert payloads == [{"a": 1}]


def test_sse_decoder_ignores_comments_and_other_fields():
    decoder = jsonrpc.SseDecoder()
    payloads = decoder.feed(': ping\n\nevent: message\nid: 3\nretry: 1000\n\ndata: {"ok":1}\n\n')
    assert payloads == [{"ok": 1}]


def test_sse_decoder_tolerates_crlf():
    decoder = jsonrpc.SseDecoder()
    assert decoder.feed('data: {"ok":true}\r\n\r\n') == [{"ok": True}]


def test_sse_decoder_flushes_unterminated_event_on_close():
    """不合规但常见的对端：最后一个事件后面没有空行。不兜住会被误判成超时。"""
    decoder = jsonrpc.SseDecoder()
    assert decoder.feed('data: {"last":1}\n') == []
    assert decoder.close() == [{"last": 1}]


def test_decode_body_json_and_sse():
    assert jsonrpc.decode_body('{"id":1,"result":{}}', "application/json") == [
        {"id": 1, "result": {}}
    ]
    sse = 'data: {"id":1,"result":{}}\n\n'
    assert jsonrpc.decode_body(sse, "text/event-stream") == [{"id": 1, "result": {}}]
    # 没有 Content-Type 时先试整段 JSON，再退回 SSE 解析。
    assert jsonrpc.decode_body('{"id":2}', "") == [{"id": 2}]
    assert jsonrpc.decode_body(sse, "") == [{"id": 1, "result": {}}]


def test_decode_body_rejects_unknown_content_type():
    with pytest.raises(McpProtocolError):
        jsonrpc.decode_body("x", "text/html")


def test_pick_response_skips_notifications():
    payloads = [
        {"jsonrpc": "2.0", "method": "notifications/message", "params": {}},
        {"jsonrpc": "2.0", "id": 4, "result": {"tools": []}},
    ]
    assert jsonrpc.pick_response(payloads, 4) == {
        "jsonrpc": "2.0",
        "id": 4,
        "result": {"tools": []},
    }
    assert jsonrpc.pick_response(payloads, 5) is None


def test_response_id_marks_notifications():
    assert jsonrpc.response_id({"jsonrpc": "2.0", "method": "x"}) is jsonrpc.NO_ID
    assert jsonrpc.response_id({"jsonrpc": "2.0", "id": 0}) == 0


def test_multi_event_stream_is_parseable_end_to_end():
    """把"心跳 + 无关通知 + 真响应"整段喂进解码器，能精确挑出 id=9 的那条。"""
    raw = (
        ": keep-alive\n\n"
        'data: {"jsonrpc":"2.0","method":"notifications/progress","params":{"p":1}}\n\n'
        'data: {"jsonrpc":"2.0","id":9,"result":{"ok":true}}\n\n'
    )
    decoder = jsonrpc.SseDecoder()
    payloads = [*decoder.feed(raw), *decoder.close()]
    matched = jsonrpc.pick_response(payloads, 9)
    assert matched is not None
    assert json.loads(json.dumps(matched["result"])) == {"ok": True}
