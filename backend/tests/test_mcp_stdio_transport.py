# SPDX-License-Identifier: Apache-2.0
"""stdio 传输的端到端用例（台账 #28 §2「stdio」与「守卫与反证」）。

假服务器是一个**真的独立进程**（``sys.executable`` + 临时脚本），因为这里要验的正是
进程管理：行分隔 JSON、stderr 单收、崩溃后不自动重启、退出统一 terminate。用 mock 替身
验不了这四条里的任何一条。

临时脚本写进 ``tmp_path``（每个用例一份），不落仓库目录——``pytest -n auto`` 的多个
worker 之间不会互相踩。
"""

from __future__ import annotations

import sys
import textwrap

import pytest
from app.services.mcp import stdio_transport
from app.services.mcp._types import McpProtocolError, McpTransportError
from app.services.mcp.stdio_transport import StdioTransport, build_env, describe_command

#: 假 MCP 服务器：读行分隔 JSON，按方法回包；``crash`` 方法直接退出；``silent`` 方法不回。
_SERVER_SCRIPT = textwrap.dedent(
    """
    import json
    import os
    import sys

    VERSION = os.environ.get("MCP_FAKE_VERSION", "2025-06-18")

    sys.stderr.write("fake-mcp booted\\n")
    sys.stderr.flush()

    TOOLS = [
        {"name": "get_weather", "description": "weather", "inputSchema": {"type": "object"}},
        {"name": "delete_city", "description": "delete", "inputSchema": {"type": "object"}},
    ]

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            message = json.loads(line)
        except ValueError:
            continue
        method = message.get("method")
        request_id = message.get("id")
        if method == "initialize":
            result = {
                "protocolVersion": VERSION,
                "capabilities": {"tools": {}},
                "serverInfo": {"name": "fake-stdio", "version": "0.1"},
            }
        elif method == "tools/list":
            result = {"tools": TOOLS}
        elif method == "tools/call":
            name = (message.get("params") or {}).get("name")
            result = {"content": [{"type": "text", "text": "stdio:" + str(name)}]}
        elif method == "crash":
            sys.stderr.write("boom\\n")
            sys.stderr.flush()
            sys.exit(3)
        elif method == "silent":
            continue
        elif method == "notifications/initialized":
            continue
        else:
            sys.stdout.write(
                json.dumps(
                    {"jsonrpc": "2.0", "id": request_id, "error": {"code": -1, "message": "no"}}
                )
                + "\\n"
            )
            sys.stdout.flush()
            continue
        sys.stdout.write(json.dumps({"jsonrpc": "2.0", "id": request_id, "result": result}) + "\\n")
        sys.stdout.flush()
    """
)


def _write_server(tmp_path) -> str:
    path = tmp_path / "fake_mcp_server.py"
    path.write_text(_SERVER_SCRIPT, encoding="utf-8")
    return str(path)


def _transport(tmp_path, *, timeout: float = 10.0) -> StdioTransport:
    return StdioTransport(sys.executable, [_write_server(tmp_path)], timeout=timeout)


def test_initialize_list_and_call_over_stdio(tmp_path):
    with _transport(tmp_path) as transport:
        info = transport.initialize()
        assert info["serverInfo"]["name"] == "fake-stdio"
        tools = transport.list_tools()
        assert [item["name"] for item in tools] == ["get_weather", "delete_city"]
        result = transport.call_tool("get_weather", {"city": "杭州"})
        assert result["content"][0]["text"] == "stdio:get_weather"


def test_stderr_is_collected_separately_from_stdout(tmp_path):
    """stderr 并进 stdout 会把 JSON 消息撕碎，所以必须单独收。"""
    with _transport(tmp_path) as transport:
        transport.initialize()
        tail = transport.stderr_tail()
    assert "fake-mcp booted" in tail


def test_close_terminates_the_child_process(tmp_path):
    transport = _transport(tmp_path)
    transport.start()
    transport.initialize()
    process = transport._process  # noqa: SLF001 - 断言进程真的被回收，必须看到句柄
    assert process is not None
    transport.close()
    assert process.poll() is not None
    assert transport.is_alive() is False


def test_crash_is_reported_and_not_restarted(tmp_path):
    """崩溃只报错、不重启：自动重启会在后台无限拉起第三方进程。"""
    transport = _transport(tmp_path)
    try:
        transport.start()
        transport.initialize()
        with pytest.raises(McpTransportError) as excinfo:
            transport.request("crash", {})
        message = excinfo.value.message
        assert "退出码 3" in message
        assert "boom" in message  # stderr 尾部被拼进错误信息
        # 不自动重启：进程仍是死的，没有任何"再来一个"的痕迹。
        assert transport.is_alive() is False
        with pytest.raises(McpTransportError):
            transport.request("tools/list", {})
    finally:
        transport.close()


def test_timeout_is_a_transport_error(tmp_path):
    transport = _transport(tmp_path, timeout=0.5)
    try:
        transport.start()
        transport.initialize()
        with pytest.raises(McpTransportError) as excinfo:
            transport.request("silent", {})
        assert "没有响应" in excinfo.value.message
    finally:
        transport.close()


def test_remote_error_payload_is_returned_verbatim(tmp_path):
    """``request`` 只负责收发：JSON-RPC 的 error 由调用方用 ``extract_result`` 翻成异常。"""
    with _transport(tmp_path) as transport:
        transport.initialize()
        payload = transport.request("nope", {})
    assert payload is not None
    assert payload["error"]["message"] == "no"


def test_incompatible_protocol_version_is_rejected(tmp_path):
    """版本不认就明确失败——锁版本是手写协议的代价，也是它的护栏。"""
    transport = StdioTransport(
        sys.executable,
        [_write_server(tmp_path)],
        {"MCP_FAKE_VERSION": "2024-11-05"},
        timeout=10.0,
    )
    try:
        transport.start()
        with pytest.raises(McpProtocolError) as excinfo:
            transport.initialize()
        assert "2024-11-05" in excinfo.value.message
    finally:
        transport.close()


def test_missing_command_is_rejected():
    with pytest.raises(McpTransportError):
        StdioTransport("   ")


def test_unlaunchable_command_reports_transport_error(tmp_path):
    transport = StdioTransport(str(tmp_path / "no-such-binary"), timeout=1.0)
    with pytest.raises(McpTransportError) as excinfo:
        transport.start()
    assert "无法启动" in excinfo.value.message


def test_closed_transport_cannot_be_reused(tmp_path):
    transport = _transport(tmp_path)
    transport.close()
    with pytest.raises(McpTransportError):
        transport.start()


def test_build_env_does_not_inherit_secrets(monkeypatch):
    monkeypatch.setenv("RESUMEFORGE_PROBE_SECRET", "do-not-leak")
    monkeypatch.setenv("PATH", "/usr/bin:/bin")
    env = build_env({"MY_TOKEN": "value"})
    assert "RESUMEFORGE_PROBE_SECRET" not in env
    assert env["MY_TOKEN"] == "value"
    assert env["PATH"] == "/usr/bin:/bin"
    assert env["PYTHONIOENCODING"] == "utf-8"


def test_build_env_user_values_win(monkeypatch):
    monkeypatch.setenv("LANG", "C")
    assert build_env({"LANG": "zh_CN.UTF-8"})["LANG"] == "zh_CN.UTF-8"


def test_describe_command_quotes_spaced_arguments():
    assert describe_command("python", ["-m", "my server", "--flag"]) == (
        'python -m "my server" --flag'
    )


def test_close_all_releases_live_transports(tmp_path):
    first = _transport(tmp_path)
    first.start()
    first.initialize()
    process = first._process  # noqa: SLF001
    stdio_transport.close_all()
    assert process is not None and process.poll() is not None
    assert first.is_alive() is False
