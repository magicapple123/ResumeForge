# SPDX-License-Identifier: Apache-2.0
"""stdio 传输的端到端用例（台账 #28 §2「stdio」与「守卫与反证」）。

假服务器是一个**真的独立进程**（``sys.executable`` + 临时脚本），因为这里要验的正是
进程管理：行分隔 JSON、stderr 单收、崩溃后不自动重启、退出统一 terminate。用 mock 替身
验不了这四条里的任何一条。

临时脚本写进 ``tmp_path``（每个用例一份），不落仓库目录——``pytest -n auto`` 的多个
worker 之间不会互相踩。
"""

from __future__ import annotations

import subprocess
import sys
import textwrap
import time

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


def _wait_for_stderr(transport: StdioTransport, needle: str, timeout: float = 5.0) -> str:
    """等读取线程把这一行收进 tail；超时就返回现状，交给断言精确报错。

    stderr 由 start() 挂的独立线程异步消费，initialize() 只等 stdout 的 initialize 响应。
    CI 的高负载 worker 上，响应可能先于 stderr 线程读到启动日志到达——2026-11-30 的
    Backend 3.13 就因此偶发红（`assert 'fake-mcp booted' in ''`）。这里只补到达窗口，
    不断言放宽：没出现仍以同一条 `needle in tail` 失败。
    """
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        tail = transport.stderr_tail()
        if needle in tail:
            return tail
        time.sleep(0.02)
    return transport.stderr_tail()


def test_stderr_is_collected_separately_from_stdout(tmp_path):
    """stderr 并进 stdout 会把 JSON 消息撕碎，所以必须单独收。"""
    with _transport(tmp_path) as transport:
        transport.initialize()
        tail = _wait_for_stderr(transport, "fake-mcp booted")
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


# ===== Windows 整树终结（L-02b） =====


class _FakeGrandchild:
    """孙进程替身：树杀后应由父侧连带标记为已死。"""

    def __init__(self, pid: int) -> None:
        self.pid = pid
        self.dead = False


class _FakeProc:
    """假进程树：``wait`` 第一次抛超时（模拟父进程不肯退），第二次回收。"""

    def __init__(self, pid: int = 4321, *, fail_first_wait: bool = True) -> None:
        self.pid = pid
        self.fail_first_wait = fail_first_wait
        self.returncode: int | None = None
        self.terminated = False
        self.killed = False
        self.wait_timeouts = 0
        self.grandchildren = [_FakeGrandchild(pid + 1)]

    def poll(self):
        return self.returncode

    def terminate(self) -> None:
        self.terminated = True

    def kill(self) -> None:
        self.killed = True

    def wait(self, timeout=None):
        self.wait_timeouts += 1
        if self.fail_first_wait and self.wait_timeouts == 1:
            raise subprocess.TimeoutExpired("fake", timeout=timeout)
        self.returncode = 0
        for child in self.grandchildren:
            child.dead = True
        return 0

    stdin = stdout = stderr = None


def _transport_with_fake(proc: _FakeProc) -> StdioTransport:
    transport = StdioTransport("python", ["-c", "x"])
    transport._process = proc  # noqa: SLF001
    return transport


def test_close_windows_kills_process_tree(monkeypatch):
    """Windows：走 taskkill 整树路径，孙进程连带清掉，不再退回单进程 terminate/kill。"""
    monkeypatch.setattr(stdio_transport, "_IS_WINDOWS", True)
    killed_pids: list[int] = []
    proc = _FakeProc(fail_first_wait=False)

    def fake_taskkill(pid: int) -> None:
        killed_pids.append(pid)
        proc.returncode = 0

    monkeypatch.setattr(stdio_transport, "_run_taskkill_tree", fake_taskkill)
    _transport_with_fake(proc).close()

    assert killed_pids == [proc.pid]
    assert proc.terminated is False
    assert proc.killed is False
    assert all(child.dead for child in proc.grandchildren)


def test_close_windows_tree_kill_failure_falls_back_to_graceful(monkeypatch):
    """taskkill 不可用：退回 terminate→kill 两档兜底，不把进程留在后台。"""
    monkeypatch.setattr(stdio_transport, "_IS_WINDOWS", True)

    def boom(pid: int) -> None:
        raise OSError("taskkill 不可用")

    monkeypatch.setattr(stdio_transport, "_run_taskkill_tree", boom)
    proc = _FakeProc()
    _transport_with_fake(proc).close()

    assert proc.terminated is True
    assert proc.killed is True
    assert all(child.dead for child in proc.grandchildren)


def test_close_non_windows_skips_taskkill(monkeypatch):
    """非 Windows：不调用 taskkill，保持原有两档终止。"""
    monkeypatch.setattr(stdio_transport, "_IS_WINDOWS", False)
    killed_pids: list[int] = []
    monkeypatch.setattr(
        stdio_transport, "_run_taskkill_tree", lambda pid: killed_pids.append(pid)
    )
    proc = _FakeProc()
    _transport_with_fake(proc).close()

    assert killed_pids == []
    assert proc.terminated is True


def test_taskkill_tree_invokes_tree_flag(monkeypatch):
    """真实命令行必须带 ``/T``（整树）与 ``/F``（强制），PID 正确。"""
    captured: dict[str, object] = {}

    class _Result:
        returncode = 0

    def fake_run(argv, check, capture_output, timeout):
        captured["argv"] = list(argv)
        return _Result()

    monkeypatch.setattr(stdio_transport.subprocess, "run", fake_run)
    stdio_transport._run_taskkill_tree(999)
    assert captured["argv"] == ["taskkill", "/PID", "999", "/T", "/F"]
