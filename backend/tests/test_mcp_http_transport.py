# SPDX-License-Identifier: Apache-2.0
"""HTTP 传输（streamable）对本机 mock 服务器的端到端用例（台账 #28「守卫与反证」）。

全部走 ``127.0.0.1`` 的随机端口，不碰外网。钉五件事：

1. 普通 ``application/json`` 响应能把工具列出来并调用成功；
2. ``text/event-stream`` 响应同样能（且流里混着心跳与无关通知时也能）；
3. ``Mcp-Session-Id`` 在后续请求里被回传——丢了它就是"每次都是新会话"，
   对端通常只回一个 400，很难看出原因；
4. 302 到私网**拒绝**（SSRF 最容易被绕过的一环），302 到回环放行；
5. 非 2xx 与协议版本不兼容各自有明确措辞。
"""

from __future__ import annotations

import pytest
from app.services.mcp._types import (
    McpBlockedUrlError,
    McpHttpError,
    McpProtocolError,
)
from app.services.mcp.http_transport import HttpTransport
from tests.mcp_fake_http import Recorder, serve


def _transport(url: str) -> HttpTransport:
    return HttpTransport(url, allow_loopback=True, timeout=10.0)


def test_initialize_lists_and_calls_over_json():
    with serve() as (url, recorder):
        with _transport(url) as transport:
            info = transport.initialize()
            assert info["protocolVersion"] == recorder.version
            assert info["serverInfo"]["name"] == "fake-mcp"
            tools = transport.list_tools()
            assert [item["name"] for item in tools] == ["get_weather", "delete_city"]
            result = transport.call_tool("get_weather", {"city": "杭州"})
            assert result["content"][0]["text"] == "对端返回的资料:get_weather"

        assert recorder.methods() == [
            "initialize",
            "notifications/initialized",
            "tools/list",
            "tools/call",
        ]
        assert recorder.requests[-1]["params"] == {
            "name": "get_weather",
            "arguments": {"city": "杭州"},
        }


def test_session_id_is_echoed_on_follow_up_requests():
    with serve() as (url, recorder):
        with _transport(url) as transport:
            transport.initialize()
            transport.list_tools()
        # 第一条 initialize 不带，后面每条都带。
        assert "mcp-session-id" not in recorder.headers[0]
        assert recorder.headers[2].get("mcp-session-id") == "sess-0001"


def test_sse_response_mode_works_end_to_end():
    recorder = Recorder()
    recorder.mode = "sse"
    with serve(recorder) as (url, _state), _transport(url) as transport:
        transport.initialize()
        tools = transport.list_tools()
        assert len(tools) == 2
        result = transport.call_tool("delete_city")
        assert "delete_city" in result["content"][0]["text"]


def test_redirect_to_private_network_is_blocked():
    recorder = Recorder()
    recorder.redirect_to = "http://10.0.0.5/mcp"
    with serve(recorder) as (url, _state):
        with _transport(url) as transport, pytest.raises(McpBlockedUrlError) as excinfo:
            transport.initialize()
        assert excinfo.value.reason == "private"
        # 只发了第一条：被拒之后不再继续打目标地址。
        assert len(recorder.requests) == 1


def test_redirect_to_metadata_address_is_blocked():
    recorder = Recorder()
    recorder.redirect_to = "http://169.254.169.254/latest/meta-data/"
    with serve(recorder) as (url, _state):
        with _transport(url) as transport, pytest.raises(McpBlockedUrlError) as excinfo:
            transport.initialize()
        assert excinfo.value.reason == "link-local"


def test_redirect_to_loopback_is_followed():
    """同机换端口是合法部署（反代/多实例），逐跳校验不能把这类跳转一起拒掉。"""
    with serve() as (url, recorder):
        recorder.redirect_to = url
        with _transport(url) as transport:
            transport.initialize()
            tools = transport.list_tools()
        assert [item["name"] for item in tools] == ["get_weather", "delete_city"]


def test_redirect_loop_ends_with_http_error():
    """自己跳自己：逐跳校验都会放行，因此必须有次数上限收手（否则就是死循环）。"""
    with serve() as (url, recorder):
        recorder.redirect_to = url
        recorder.redirect_budget = 50
        with _transport(url) as transport, pytest.raises(McpHttpError) as excinfo:
            transport.initialize()
        assert "重定向" in excinfo.value.message


def test_http_error_is_reported_with_status():
    recorder = Recorder()
    recorder.status = 503
    with serve(recorder) as (url, _state):
        with _transport(url) as transport, pytest.raises(McpHttpError) as excinfo:
            transport.initialize()
        assert excinfo.value.status == 503
        assert "503" in excinfo.value.message


def test_incompatible_protocol_version_is_rejected():
    recorder = Recorder()
    recorder.version = "2024-11-05"
    with serve(recorder) as (url, _state):
        with _transport(url) as transport, pytest.raises(McpProtocolError) as excinfo:
            transport.initialize()
        assert "2024-11-05" in excinfo.value.message


def test_unknown_method_surfaces_remote_error():
    with serve() as (url, _state):
        with _transport(url) as transport:
            transport.initialize()
            with pytest.raises(McpProtocolError) as excinfo:
                transport.call_method("tools/unknown")
        assert "unknown method" in excinfo.value.message


def test_private_endpoint_is_refused_before_any_request():
    with pytest.raises(McpBlockedUrlError):
        _transport("http://192.168.1.20:8123/mcp")
