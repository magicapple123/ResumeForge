# SPDX-License-Identifier: Apache-2.0
"""MCP 的本地 stdio 传输（台账 #28 §2）。

## 行分隔 JSON，**不是** LSP 的 Content-Length 帧

MCP 的 stdio 传输每行一条 JSON 消息（换行即消息边界）。照 LSP 的样子写 ``Content-Length``
头会让对端完全读不懂——这两套协议长得很像，但这是最容易搞混的一处，所以先说清楚。

## 四条必须守住的边界

1. **stderr 单独收进环形缓冲**，不并进 stdout：并进去会把 JSON 消息撕碎（第三方命令常在
   stderr 打启动日志）。崩溃/拒绝时把缓冲尾部一并报出来——没有它，用户只能看到"退出码
   1"，而真正的原因（缺依赖、参数错）都在 stderr 里。
2. **不自动重启**：进程挂了就记 ``last_error`` 并停下，让用户手动重连。自动重启会在
   后台无限拉起第三方进程（对端一崩溃就是忙循环），这是台账明确排除的行为。
3. **退出统一 terminate**：``close()`` 先 terminate、宽限后 kill；模块级 ``close_all()``
   挂在 ``atexit`` 上，保证应用退出时不留下孤儿进程。**不重试、不重启**。
4. **环境变量不继承进程里的密钥**：只透传一小撮"没有它起不来"的变量（PATH / SystemRoot /
   TEMP 等），其余一律由用户显式填写。stdio 命令是第三方程序，"默认继承环境"等于把模型
   Key、代理口令一起交出去。
"""

from __future__ import annotations

import atexit
import contextlib
import logging
import os
import queue
import subprocess
import sys
import threading
import time
from typing import Any

from ._types import (
    CLIENT_NAME,
    CLIENT_VERSION,
    PROTOCOL_VERSION,
    STDERR_TAIL_CHARS,
    STDIO_START_TIMEOUT_SECONDS,
    McpProtocolError,
    McpTransportError,
)
from .http_transport import CLIENT_CAPABILITIES
from .jsonrpc import (
    build_notification,
    build_request,
    dumps,
    extract_result,
    parse_json_line,
)

#: 允许从本进程透传给第三方命令的环境变量（其余**一律不继承**，见模块注释第 4 条）。
ENV_PASSTHROUGH: tuple[str, ...] = (
    "PATH",
    "PATHEXT",
    "SYSTEMROOT",
    "SYSTEMDRIVE",
    "WINDIR",
    "COMSPEC",
    "TEMP",
    "TMP",
    "HOME",
    "USERPROFILE",
    "APPDATA",
    "LOCALAPPDATA",
    "LANG",
    "LC_ALL",
    "PYTHONIOENCODING",
    "PYTHONUTF8",
    "NODE_PATH",
)

#: terminate 之后等子进程自行退出的宽限（秒），超时则 kill。
TERMINATE_GRACE_SECONDS = 3.0
#: 拆成模块常量便于测试 monkeypatch：Windows 走整树终结，其余平台走单进程两档（L-02b）。
_IS_WINDOWS = sys.platform == "win32"
#: 拼错误信息时等子进程交回退出码的上限（秒）：进程刚退出但还没被回收的那一小段窗口。
EXIT_PROBE_SECONDS = 0.5

logger = logging.getLogger(__name__)

#: 活着的 stdio 会话（按 ``id(transport)`` 索引）：``close_all()`` 用它统一收尾。
_LIVE: dict[int, StdioTransport] = {}
_LIVE_LOCK = threading.Lock()


def _run_taskkill_tree(pid: int) -> None:
    """``taskkill /T /F`` 终结整棵进程树（父 + 孙 + 曾孙），命令失败抛 OSError 由调用方兜底。

    拆成独立模块函数便于测试 monkeypatch；输出只记退出码，不把命令行写进日志（L-02b）。
    """
    result = subprocess.run(
        ["taskkill", "/PID", str(pid), "/T", "/F"],
        check=False,
        capture_output=True,
        timeout=5,
    )
    if result.returncode != 0:
        raise OSError(f"taskkill 退出码 {result.returncode}")


def build_env(user_env: dict[str, str] | None = None) -> dict[str, str]:
    """组装子进程环境：白名单透传 + 用户显式填写的键值（用户值优先）。"""
    env: dict[str, str] = {}
    for key in ENV_PASSTHROUGH:
        value = os.environ.get(key)
        if value is not None:
            env[key] = value
    for key, value in (user_env or {}).items():
        name = str(key).strip()
        if name:
            env[name] = str(value)
    # 对端若是 Python 写的，输出编码必须钉住：Windows 上默认 cp936 会让 JSON 里的非 ASCII
    # 字符直接抛 UnicodeEncodeError（用户看到的是"服务器没有任何响应"）。
    # 用「空值也当作未设置」判断：父进程若把变量导成空串，setdefault 会保住空串，
    # 子进程仍回落到 cp936，问题与不设置时完全一样。
    if not env.get("PYTHONIOENCODING"):
        env["PYTHONIOENCODING"] = "utf-8"
    if not env.get("PYTHONUTF8"):
        env["PYTHONUTF8"] = "1"
    return env


def describe_command(command: str, args: list[str]) -> str:
    """完整命令行（首次启用时原样展示给用户确认；命令白名单无法穷举，所以只做展示）。"""
    parts = [str(command).strip(), *[str(item) for item in args]]
    return " ".join(_quote(part) for part in parts if part)


def _quote(part: str) -> str:
    return f'"{part}"' if any(char in part for char in ' \t"') else part


def _now() -> float:
    """单调时钟（包一层便于测试替换）。"""
    return time.monotonic()


class StdioTransport:
    """一台 MCP 服务器的 stdio 会话（同步阻塞读写 + 两个读线程）。"""

    def __init__(
        self,
        command: str,
        args: list[str] | None = None,
        env: dict[str, str] | None = None,
        *,
        cwd: str | None = None,
        timeout: float = STDIO_START_TIMEOUT_SECONDS,
    ) -> None:
        self._command = str(command or "").strip()
        if not self._command:
            raise McpTransportError("stdio 传输缺少要执行的命令")
        self._args = [str(item) for item in (args or [])]
        self._env = build_env(env)
        self._cwd = cwd
        self._timeout = float(timeout)
        self._process: subprocess.Popen[str] | None = None
        self._lines: queue.Queue[str | None] = queue.Queue()
        self._stderr_tail = ""
        self._stderr_lock = threading.Lock()
        self._next_id = 0
        self._closed = False
        #: 子进程**自己**退出过（崩溃/被杀）：之后一律拒绝再启，绝不自动重启。
        self._crashed = False

    # ===== 生命周期 =====

    @property
    def command_line(self) -> str:
        return describe_command(self._command, self._args)

    def start(self) -> None:
        """启动子进程并挂上两个读取线程（已在运行则什么都不做）。

        **崩溃过的会话不会在这里被重新拉起**：自动重启会在后台无限拉起第三方进程
        （对端一崩就是忙循环），所以崩溃后唯一的路是用户显式重连（新建一个传输对象）。
        """
        if self._process is not None and self._process.poll() is None:
            return
        if self._crashed:
            raise McpTransportError(self._describe_exit())
        if self._closed:
            raise McpTransportError("stdio 会话已关闭，需要重新连接")
        try:
            self._process = subprocess.Popen(  # noqa: S603 - 命令来自用户显式配置
                [self._command, *self._args],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                env=self._env,
                cwd=self._cwd,
                text=True,
                encoding="utf-8",
                errors="replace",
                bufsize=1,
            )
        except OSError as exc:
            raise McpTransportError(f"无法启动 MCP 命令：{exc}") from exc
        assert self._process.stdout is not None  # noqa: S101 - PIPE 已显式指定
        assert self._process.stderr is not None  # noqa: S101
        threading.Thread(
            target=self._pump_stdout, args=(self._process.stdout,), daemon=True
        ).start()
        threading.Thread(
            target=self._pump_stderr, args=(self._process.stderr,), daemon=True
        ).start()
        with _LIVE_LOCK:
            _LIVE[id(self)] = self

    def _pump_stdout(self, stream: Any) -> None:
        try:
            for line in stream:
                self._lines.put(line)
        except (ValueError, OSError):
            pass
        finally:
            # 进程退出 → 队列里放一个哨兵，让等待方立刻醒来（而不是等到超时）。
            self._lines.put(None)

    def _pump_stderr(self, stream: Any) -> None:
        try:
            for line in stream:
                self._append_stderr(line)
        except (ValueError, OSError):
            pass

    def _append_stderr(self, chunk: str) -> None:
        with self._stderr_lock:
            self._stderr_tail = (self._stderr_tail + chunk)[-STDERR_TAIL_CHARS:]

    def stderr_tail(self) -> str:
        """stderr 的末尾一段（崩溃/拒绝时拼进错误信息给人看）。"""
        with self._stderr_lock:
            return self._stderr_tail

    def close(self) -> None:
        """统一收尾；重复调用无副作用。

        - 非 Windows：``terminate`` → 宽限 → ``kill`` 两档；
        - Windows：``taskkill /T /F`` 连根杀整棵进程树（含 ``npx → node`` 这类孙进程），
          任务命令失败或父进程未退出时，再退回单进程 terminate/kill 兜底（L-02b）。
        """
        process = self._process
        self._closed = True
        self._process = None
        with _LIVE_LOCK:
            _LIVE.pop(id(self), None)
        if process is None:
            return
        if process.poll() is None:
            if _IS_WINDOWS:
                self._stop_process_tree(process)
            else:
                self._graceful_stop(process)
        for stream in (process.stdin, process.stdout, process.stderr):
            try:
                if stream is not None:
                    stream.close()
            except OSError:
                pass

    def _graceful_stop(self, process: Any) -> None:
        """非 Windows：terminate → 宽限 → kill 两档；退出码写进调试日志。"""
        with contextlib.suppress(OSError):
            process.terminate()
        try:
            process.wait(timeout=TERMINATE_GRACE_SECONDS)
        except subprocess.TimeoutExpired:
            with contextlib.suppress(OSError):
                process.kill()
            try:
                process.wait(timeout=TERMINATE_GRACE_SECONDS)
            except subprocess.TimeoutExpired:
                # 还不退（句柄被别的进程持有）：如实记录，不再纠缠——绝不重启。
                self._append_stderr("\nMCP 子进程在 kill 之后仍未退出\n")
        logger.debug("MCP stdio 子进程退出码：%s", process.returncode)

    def _stop_process_tree(self, process: Any) -> None:
        """Windows：``taskkill /T /F`` 连根杀整棵进程树，含孙进程（L-02b）。

        命令不可用或父进程没跟着退出时，退回 :meth:`_graceful_stop` 单进程兜底。
        """
        tree_killed = False
        try:
            _run_taskkill_tree(process.pid)
            tree_killed = process.poll() is not None
        except (OSError, subprocess.TimeoutExpired):
            tree_killed = False
        if not tree_killed:
            self._graceful_stop(process)
            return
        with contextlib.suppress(subprocess.TimeoutExpired):
            process.wait(timeout=TERMINATE_GRACE_SECONDS)
        logger.debug("MCP stdio 子进程树已终止，退出码：%s", process.returncode)

    def __enter__(self) -> StdioTransport:
        self.start()
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    # ===== 读写 =====

    def is_alive(self) -> bool:
        """子进程是否还在运行（崩溃检测的唯一入口）。"""
        return self._process is not None and self._process.poll() is None

    def _describe_exit(self) -> str:
        process = self._process
        code: int | None = None
        if process is not None:
            # stdout 的泵线程看到 EOF 时进程可能还没被回收，``poll()`` 会短暂返回 None。
            # 这里等一小会儿拿真实退出码：错误信息里"退出码 3"比"进程不在运行"有用得多。
            try:
                code = process.wait(timeout=EXIT_PROBE_SECONDS)
            except (subprocess.TimeoutExpired, OSError):
                code = process.poll()
        tail = self.stderr_tail().strip()
        detail = f"退出码 {code}" if code is not None else "进程不在运行"
        suffix = f"：{tail}" if tail else ""
        return f"MCP 命令已退出（{detail}）{suffix}"

    def _write(self, payload: dict[str, Any]) -> None:
        self.start()
        assert self._process is not None  # noqa: S101 - start() 保证
        assert self._process.stdin is not None  # noqa: S101
        try:
            self._process.stdin.write(dumps(payload) + "\n")
            self._process.stdin.flush()
        except (BrokenPipeError, ValueError, OSError) as exc:
            self._crashed = True
            raise McpTransportError(self._describe_exit()) from exc

    def _read_message(self, deadline: float, expect_id: int | None) -> dict[str, Any] | None:
        """在 deadline 之前读到一条 id 匹配的响应；收到通知/非 JSON 行就跳过。"""
        while True:
            remaining = deadline - _now()
            if remaining <= 0:
                raise McpTransportError(f"MCP 命令 {self._timeout:g} 秒内没有响应")
            try:
                line = self._lines.get(timeout=remaining)
            except queue.Empty as exc:
                raise McpTransportError(f"MCP 命令 {self._timeout:g} 秒内没有响应") from exc
            if line is None:
                self._crashed = True
                raise McpTransportError(self._describe_exit())
            payload = parse_json_line(line)
            if payload is None:
                # 非 JSON 行（第三方命令的调试输出）不参与协议，跳过。
                continue
            if expect_id is None:
                return payload
            if payload.get("id") == expect_id:
                return payload

    def request(
        self, method: str, params: dict[str, Any] | None = None, *, notify: bool = False
    ) -> dict[str, Any] | None:
        """发一条请求（``notify=True`` 时是通知，不等响应）。"""
        if notify:
            self._write(build_notification(method, params))
            return None
        self._next_id += 1
        request_id = self._next_id
        self._write(build_request(request_id, method, params))
        return self._read_message(_now() + self._timeout, request_id)

    # ===== 会话流程 =====

    def initialize(self) -> dict[str, Any]:
        """握手（stdio 侧没有 session id 与重定向，比 HTTP 简单）。"""
        response = self.request(
            "initialize",
            {
                "protocolVersion": PROTOCOL_VERSION,
                "capabilities": CLIENT_CAPABILITIES,
                "clientInfo": {"name": CLIENT_NAME, "version": CLIENT_VERSION},
            },
        )
        if response is None:  # pragma: no cover - 非 notify 时不会发生
            raise McpProtocolError("MCP 初始化没有响应")
        result = extract_result(response)
        version = str(result.get("protocolVersion") or "")
        if version and version != PROTOCOL_VERSION:
            raise McpProtocolError(
                f"MCP 服务协议版本不兼容：期望 {PROTOCOL_VERSION}，对端是 {version}"
            )
        self.request("notifications/initialized", None, notify=True)
        return result

    def list_tools_page(
        self, cursor: str | None = None
    ) -> tuple[list[dict[str, Any]], str | None]:
        """单页 ``tools/list``；返回 ``(工具列表, 下一页游标)``，口径与 HTTP 传输一致（L-02a）。"""
        params: dict[str, Any] = {"cursor": cursor} if cursor else {}
        response = self.request("tools/list", params)
        if response is None:  # pragma: no cover
            raise McpProtocolError("MCP 工具列表没有响应")
        result = extract_result(response)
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
        response = self.request("tools/call", {"name": name, "arguments": dict(arguments or {})})
        if response is None:  # pragma: no cover
            raise McpProtocolError("MCP 工具调用没有响应")
        return extract_result(response)


def close_all() -> None:
    """关闭所有活着的 stdio 会话（应用退出时统一 terminate）。"""
    with _LIVE_LOCK:
        transports = list(_LIVE.values())
    for transport in transports:
        try:
            transport.close()
        except Exception:  # noqa: BLE001 - 退出路径上的清理不能抛
            continue


atexit.register(close_all)


__all__ = [
    "ENV_PASSTHROUGH",
    "TERMINATE_GRACE_SECONDS",
    "StdioTransport",
    "build_env",
    "close_all",
    "describe_command",
]
