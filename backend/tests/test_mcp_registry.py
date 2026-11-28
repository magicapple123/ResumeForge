# SPDX-License-Identifier: Apache-2.0
"""注册表服务：配置校验、连接测试、下发选择与调用授权（台账 #28 §1/§3）。

这一层是 MCP 的**授权唯一实现**，所以用例按"哪一道闸把人拦住了"分组：

- 配置闸：名字/传输/地址不合规一律 ``ValueError``（API 翻 400）；
- 下发闸：未启用 → 空；白名单 ∩ 只读双保险；``mcp__`` 前缀与内置工具不撞名；
- 调用闸：未启用 / 不在白名单 / 只读模式下是写工具 → ``McpNotAllowedError``（fail-closed，
  不依赖调用方先前的过滤）；
- 结果闸：复用 ``tool_result_max_chars`` 限长，且返回值始终被标成"不可信资料"。
"""

from __future__ import annotations

import logging

import pytest
from app.services import assistant_limits
from app.services.mcp import registry, tool_names
from app.services.mcp._types import McpError, McpNotAllowedError
from tests.mcp_fake_http import Recorder, serve

READ_TOOL = "get_weather"
WRITE_TOOL = "delete_city"


def _http_draft(url: str, **overrides) -> registry.ServerDraft:
    payload = {
        "name": "demo",
        "transport": "http",
        "url": url,
        "enabled": True,
        "read_only": True,
    }
    payload.update(overrides)
    return registry.ServerDraft(**payload)


# ===== 配置闸 =====


def test_create_rejects_duplicate_name(db_session):
    draft = registry.ServerDraft(name="dup", transport="stdio", command="python")
    registry.create_server(db_session, draft)
    with pytest.raises(ValueError) as excinfo:
        registry.create_server(db_session, draft)
    assert "已被占用" in str(excinfo.value)


def test_create_rejects_private_endpoint(db_session):
    with pytest.raises(McpError) as excinfo:
        registry.create_server(db_session, _http_draft("http://10.1.2.3:8123/mcp"))
    assert "内网" in excinfo.value.message


def test_create_allows_loopback_endpoint(db_session):
    server = registry.create_server(db_session, _http_draft("http://127.0.0.1:8123/mcp"))
    assert server.url == "http://127.0.0.1:8123/mcp"
    assert server.enabled is True
    assert server.allowed_tools_json == "[]"


def test_stdio_requires_command(db_session):
    with pytest.raises(ValueError) as excinfo:
        registry.create_server(db_session, registry.ServerDraft(name="x", transport="stdio"))
    assert "命令" in str(excinfo.value)


def test_stdio_stores_args_and_env_without_url(db_session):
    server = registry.create_server(
        db_session,
        registry.ServerDraft(
            name="local",
            transport="stdio",
            command="npx",
            args=["-y", "server"],
            env={"TOKEN": "t"},
        ),
    )
    assert registry.decode_args(server.args_json) == ["-y", "server"]
    assert registry.decode_env(server.env_json) == {"TOKEN": "t"}
    assert server.url == ""


def test_unknown_transport_is_rejected(db_session):
    with pytest.raises(ValueError):
        registry.create_server(db_session, registry.ServerDraft(name="x", transport="grpc"))


def test_update_with_rename_clears_whitelist(db_session):
    server = registry.create_server(db_session, _http_draft("http://127.0.0.1:8123/mcp"))
    registry.save_allowed_tools(db_session, server, [{"name": READ_TOOL, "read_only": True}])
    assert registry.stored_tools(server)

    updated = registry.update_server(
        db_session, server, _http_draft("http://127.0.0.1:8123/mcp", name="renamed")
    )
    assert updated.name == "renamed"
    assert updated.allowed_tools_json == "[]"


def test_update_without_rename_keeps_whitelist(db_session):
    server = registry.create_server(db_session, _http_draft("http://127.0.0.1:8123/mcp"))
    registry.save_allowed_tools(db_session, server, [{"name": READ_TOOL, "read_only": True}])
    updated = registry.update_server(
        db_session, server, _http_draft("http://127.0.0.1:8123/mcp", enabled=False)
    )
    assert updated.enabled is False
    assert [item["name"] for item in registry.stored_tools(updated)] == [READ_TOOL]


def test_delete_removes_the_row(db_session):
    server = registry.create_server(db_session, _http_draft("http://127.0.0.1:8123/mcp"))
    server_id = server.id
    registry.delete_server(db_session, server)
    assert registry.get_server(db_session, server_id) is None


def test_broken_json_is_tolerated(db_session):
    server = registry.create_server(db_session, _http_draft("http://127.0.0.1:8123/mcp"))
    server.args_json = "{not json"
    server.env_json = "[]"
    server.allowed_tools_json = '{"a":1}'
    assert registry.decode_args(server.args_json) == []
    assert registry.decode_env(server.env_json) == {}
    assert registry.stored_tools(server) == []


# ===== 连接测试 =====


def test_probe_records_tools_and_success(db_session):
    with serve() as (url, _recorder):
        server = registry.create_server(db_session, _http_draft(url))
        result = registry.probe_server(db_session, server)

    assert result.protocol_version == "2025-06-18"
    assert [item.name for item in result.tools] == [READ_TOOL]
    assert result.hidden_write_tools == 1
    assert server.last_ok_at is not None
    assert server.last_error == ""


def test_probe_without_read_only_lists_write_tools_too(db_session):
    with serve() as (url, _recorder):
        server = registry.create_server(db_session, _http_draft(url, read_only=False))
        result = registry.probe_server(db_session, server)
    assert {item.name for item in result.tools} == {READ_TOOL, WRITE_TOOL}
    assert result.hidden_write_tools == 0


def test_probe_failure_is_recorded(db_session):
    recorder = Recorder()
    recorder.status = 500
    with serve(recorder) as (url, _state):
        server = registry.create_server(db_session, _http_draft(url))
        with pytest.raises(McpError):
            registry.probe_server(db_session, server)
    assert "500" in server.last_error
    assert server.last_ok_at is None


def test_probe_privately_redirected_endpoint_is_recorded(db_session):
    recorder = Recorder()
    recorder.redirect_to = "http://169.254.169.254/latest/meta-data/"
    with serve(recorder) as (url, _state):
        server = registry.create_server(db_session, _http_draft(url))
        with pytest.raises(McpError) as excinfo:
            registry.probe_server(db_session, server)
    assert "链路本地" in server.last_error
    assert "链路本地" in excinfo.value.message


# ===== 分页（L-02a） =====


def _page_tool(name: str) -> dict:
    return {"name": name, "description": name, "inputSchema": {"type": "object"}}


def test_probe_follows_next_cursor_through_all_pages(db_session):
    """游标链三页：工具全量落库，不重复不漏。"""
    recorder = Recorder()
    recorder.tools_pages = [
        [_page_tool("get_alpha")],
        [_page_tool("list_beta")],
        [_page_tool("read_gamma")],
    ]
    with serve(recorder) as (url, state):
        server = registry.create_server(db_session, _http_draft(url, read_only=False))
        result = registry.probe_server(db_session, server)
    assert [item.name for item in result.tools] == ["get_alpha", "list_beta", "read_gamma"]
    list_calls = [req for req in state.requests if req.get("method") == "tools/list"]
    assert len(list_calls) == 3
    # 第二、三次请求把游标带回去了。
    assert list_calls[1]["params"]["cursor"] == "1"
    assert list_calls[2]["params"]["cursor"] == "2"


def test_probe_stops_at_page_limit_and_warns(db_session, caplog):
    """对端一直回 nextCursor：到上限收手，不再请求，并记 warning（不静默截断）。"""
    recorder = Recorder()
    recorder.cursor_loop = True
    with serve(recorder) as (url, state):
        server = registry.create_server(db_session, _http_draft(url, read_only=False))
        with caplog.at_level(logging.WARNING, logger="app.services.mcp.registry"):
            registry.probe_server(db_session, server)
    list_calls = [req for req in state.requests if req.get("method") == "tools/list"]
    assert len(list_calls) == registry.MAX_TOOL_LIST_PAGES
    assert any("分页达到上限" in record.message for record in caplog.records)


# ===== 下发闸 =====


def _install_tools(db_session, server, tools):
    registry.save_allowed_tools(db_session, server, tools)
    return server


def test_disabled_server_publishes_no_tools(db_session):
    server = registry.create_server(db_session, _http_draft("http://127.0.0.1:8123/mcp"))
    _install_tools(db_session, server, [{"name": READ_TOOL, "read_only": True}])
    registry.update_server(
        db_session, server, _http_draft("http://127.0.0.1:8123/mcp", enabled=False)
    )
    assert registry.visible_tool_payloads(server) == []
    assert registry.tool_definitions(db_session) == []


def test_empty_whitelist_publishes_nothing(db_session):
    registry.create_server(db_session, _http_draft("http://127.0.0.1:8123/mcp"))
    assert registry.tool_definitions(db_session) == []


def test_whitelisted_read_tool_is_published_with_prefix(db_session):
    server = registry.create_server(db_session, _http_draft("http://127.0.0.1:8123/mcp"))
    _install_tools(
        db_session,
        server,
        [{"name": READ_TOOL, "description": "天气", "input_schema": {"type": "object"}}],
    )
    definitions = registry.tool_definitions(db_session)
    assert [item["function"]["name"] for item in definitions] == ["mcp__demo__get_weather"]
    assert definitions[0]["function"]["parameters"] == {"type": "object"}


def test_write_tool_is_hidden_while_read_only(db_session):
    server = registry.create_server(db_session, _http_draft("http://127.0.0.1:8123/mcp"))
    _install_tools(
        db_session,
        server,
        [{"name": READ_TOOL, "read_only": True}, {"name": WRITE_TOOL, "read_only": False}],
    )
    names = [item["function"]["name"] for item in registry.tool_definitions(db_session)]
    assert names == ["mcp__demo__get_weather"]


def test_write_tool_is_published_when_read_only_off(db_session):
    server = registry.create_server(db_session, _http_draft("http://127.0.0.1:8123/mcp"))
    _install_tools(
        db_session,
        server,
        [{"name": WRITE_TOOL, "read_only": False}],
    )
    # 保存时启发式把"声明只读"纠正为 False；此时 read_only=True 的服务器仍不下发。
    assert registry.tool_definitions(db_session) == []

    registry.update_server(
        db_session, server, _http_draft("http://127.0.0.1:8123/mcp", read_only=False)
    )
    assert [item["function"]["name"] for item in registry.tool_definitions(db_session)] == [
        "mcp__demo__delete_city"
    ]


def test_save_allowed_tools_forces_write_flag_from_heuristic(db_session):
    """声明与名字启发式冲突时以启发式为安全侧（宁可少下发）。"""
    server = registry.create_server(db_session, _http_draft("http://127.0.0.1:8123/mcp"))
    registry.save_allowed_tools(db_session, server, [{"name": WRITE_TOOL, "read_only": True}])
    stored = registry.stored_tools(server)
    assert stored[0]["read_only"] is False


def test_save_allowed_tools_dedupes_and_caps(db_session):
    server = registry.create_server(db_session, _http_draft("http://127.0.0.1:8123/mcp"))
    many = [{"name": f"get_tool_{index}", "read_only": True} for index in range(200)]
    registry.save_allowed_tools(db_session, server, [*many, *many])
    stored = registry.stored_tools(server)
    assert len(stored) == registry.MAX_ALLOWED_TOOLS
    assert len({item["name"] for item in stored}) == registry.MAX_ALLOWED_TOOLS


def test_mcp_tool_names_never_collide_with_builtin_tools(db_session):
    """``mcp__`` 前缀的存在理由：内置工具名里没有连续下划线，因此永不可能撞名。"""
    from app.services.assistant_tools import _registry

    server = registry.create_server(db_session, _http_draft("http://127.0.0.1:8123/mcp"))
    _install_tools(db_session, server, [{"name": READ_TOOL, "read_only": True}])
    mcp_names = {item["function"]["name"] for item in registry.tool_definitions(db_session)}
    assert mcp_names
    assert mcp_names.isdisjoint(set(_registry.tool_names()))


# ===== 调用闸 =====


def test_call_rejects_names_that_are_not_mcp_tools(db_session):
    with pytest.raises(McpNotAllowedError):
        registry.call_tool(db_session, "web_search", {})


def test_call_rejects_unknown_server(db_session):
    with pytest.raises(McpNotAllowedError):
        registry.call_tool(db_session, "mcp__ghost__get_weather", {})


def test_call_rejects_disabled_server(db_session):
    server = registry.create_server(db_session, _http_draft("http://127.0.0.1:8123/mcp"))
    _install_tools(db_session, server, [{"name": READ_TOOL, "read_only": True}])
    registry.update_server(
        db_session, server, _http_draft("http://127.0.0.1:8123/mcp", enabled=False)
    )
    with pytest.raises(McpNotAllowedError) as excinfo:
        registry.call_tool(db_session, "mcp__demo__get_weather", {})
    assert "未启用" in excinfo.value.message


def test_call_rejects_tool_outside_whitelist(db_session):
    server = registry.create_server(db_session, _http_draft("http://127.0.0.1:8123/mcp"))
    _install_tools(db_session, server, [{"name": READ_TOOL, "read_only": True}])
    with pytest.raises(McpNotAllowedError) as excinfo:
        registry.call_tool(db_session, "mcp__demo__delete_city", {})
    assert "白名单" in excinfo.value.message


def test_call_rejects_write_tool_in_read_only_mode(db_session):
    server = registry.create_server(db_session, _http_draft("http://127.0.0.1:8123/mcp"))
    _install_tools(db_session, server, [{"name": WRITE_TOOL, "read_only": False}])
    with pytest.raises(McpNotAllowedError) as excinfo:
        registry.call_tool(db_session, "mcp__demo__delete_city", {})
    assert "只读" in excinfo.value.message


def test_call_success_marks_result_untrusted(db_session):
    with serve() as (url, recorder):
        server = registry.create_server(db_session, _http_draft(url))
        _install_tools(db_session, server, [{"name": READ_TOOL, "read_only": True}])
        result = registry.call_tool(db_session, "mcp__demo__get_weather", {"city": "杭州"})

    assert result.untrusted is True
    assert result.is_error is False
    assert result.server_name == "demo"
    assert result.tool_name == READ_TOOL
    assert registry.UNTRUSTED_NOTICE in result.text
    assert "对端返回的资料:get_weather" in result.text
    assert recorder.requests[-1]["params"] == {"name": READ_TOOL, "arguments": {"city": "杭州"}}
    assert server.last_ok_at is not None


def test_call_result_is_truncated_to_the_shared_setting(db_session):
    recorder = Recorder()
    recorder.call_text = "长" * 200
    assistant_limits.save_tool_result_max_chars(db_session, 40)
    try:
        with serve(recorder) as (url, _state):
            server = registry.create_server(db_session, _http_draft(url))
            _install_tools(db_session, server, [{"name": READ_TOOL, "read_only": True}])
            result = registry.call_tool(db_session, "mcp__demo__get_weather", {})
    finally:
        assistant_limits.save_tool_result_max_chars(db_session, 0)

    assert result.truncated is True
    assert "已截断" in result.text
    assert len(result.text) < result.raw_chars
    assert result.raw_chars > 40


def test_call_does_not_truncate_when_limit_is_zero(db_session):
    recorder = Recorder()
    recorder.call_text = "长" * 200
    with serve(recorder) as (url, _state):
        server = registry.create_server(db_session, _http_draft(url))
        _install_tools(db_session, server, [{"name": READ_TOOL, "read_only": True}])
        result = registry.call_tool(db_session, "mcp__demo__get_weather", {})
    assert result.truncated is False


def test_call_failure_is_recorded_on_the_server(db_session):
    with serve() as (url, recorder):
        server = registry.create_server(db_session, _http_draft(url))
        _install_tools(db_session, server, [{"name": READ_TOOL, "read_only": True}])
        recorder.status = 502
        with pytest.raises(McpError):
            registry.call_tool(db_session, "mcp__demo__get_weather", {})
    assert "502" in server.last_error


def test_visible_tool_names_use_full_prefix_for_every_server(db_session):
    server = registry.create_server(db_session, _http_draft("http://127.0.0.1:8123/mcp"))
    _install_tools(db_session, server, [{"name": READ_TOOL, "read_only": True}])
    payloads = registry.visible_tool_payloads(server)
    assert [item["name"] for item in payloads] == [READ_TOOL]
    assert tool_names.tool_full_name(server.name, payloads[0]["name"]).startswith("mcp__")
