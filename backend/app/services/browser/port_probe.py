# SPDX-License-Identifier: Apache-2.0
"""投递浏览器调试端口的**三分类探测**与避让扫描（#1）。

为什么单独成模块：``browser_manager.py`` 已贴 500 行生产代码预算，端口探测 / PID 与
进程名查询 / 同 profile 进程查找都是纯工具逻辑，与"定位浏览器、拉起进程、健康检查、
只关自己拉起的进程"那套管理职责无关，拆出来后管理器只保留调用点。

## 三分类（``PortProbeResult.state``）

- ``free``：回环端口连不上——可以直接用；
- ``cdp``：端口在答 CDP ``/json/version``——是一个可用的调试浏览器，**复用**而不是再拉一个；
- ``occupied``：端口能连上但不是 CDP（别的程序占着）——显式配置命中时必须快速失败，
  文案要带上端口与占用程序名（取不到名字就留空，不猜 PID）。

探测全部走回环、短超时；PID / 进程名 / 同 profile 进程列表都是**尽力而为**：进程已退出、
非本机或权限不足时返回空，绝不为凑文案去猜。跨平台分支只在被调用时执行，测试可注入
``inspect`` 替身绕开真实网络与系统命令。
"""

from __future__ import annotations

import logging
import os
import socket
import subprocess
import sys
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal

import httpx

from .cdp_client import DEFAULT_HOST

logger = logging.getLogger(__name__)

PortState = Literal["free", "cdp", "occupied"]

#: CDP 版本探测与 TCP 连接探测的超时（秒）。状态轮询每次都要跑一次，不能给长超时。
CDP_TIMEOUT_SECONDS = 0.3
CONNECT_TIMEOUT_SECONDS = 0.3
#: 避让扫描区间（闭区间），与 ``config.APPLY_BROWSER_PORT_RANGE`` 同源。
AUTO_PORT_LOW = 9000
AUTO_PORT_HIGH = 9299


@dataclass(frozen=True)
class PortProbeResult:
    """一次端口探测的结论。``process_name`` 取不到时为 ``None``（不是"未知程序"占位串）。"""

    state: PortState
    process_name: str | None = None
    detail: str = ""


def _decode_console(raw: bytes) -> str:
    """解码 Windows 控制台输出：先 UTF-8，失败按 ANSI 代码页（mbcs，中文机器 cp936）。

    ``PYTHONUTF8=1`` / UTF-8 模式会让 ``subprocess.run(text=True)`` 按 UTF-8 解 ``tasklist``
    的 GBK 输出，直接抛 UnicodeDecodeError——占用进程名因此丢失（实机文案少了 lghub_agent.exe）。
    """
    if not raw:
        return ""
    encodings = ("utf-8", "mbcs") if os.name == "nt" else ("utf-8",)
    for encoding in encodings:
        try:
            return raw.decode(encoding)
        except (UnicodeDecodeError, LookupError):
            continue
    return raw.decode("utf-8", errors="replace")


def _run_text(args: list[str], *, timeout: float = 2.0, env: dict[str, str] | None = None) -> str:
    """跑一条只读查询命令并返回解码后的 stdout（所有超时/异常仍由调用方捕获）。"""
    result = subprocess.run(
        args,
        capture_output=True,
        timeout=timeout,
        shell=False,
        check=False,
        env=env,
    )
    return _decode_console(result.stdout)


def _cdp_answers(port: int, *, host: str, transport: httpx.BaseTransport | None) -> bool:
    """端口上是否在答 CDP ``/json/version``。

    ``trust_env=False``：回环不该走环境里的代理（与 ``BrowserManager._probe_ready`` 同一口径）。
    """
    try:
        with httpx.Client(
            transport=transport, timeout=CDP_TIMEOUT_SECONDS, trust_env=False
        ) as client:
            response = client.get(f"http://{host}:{port}/json/version")
            return response.status_code == 200
    except httpx.HTTPError:
        return False


def _tcp_connects(port: int, *, host: str) -> bool:
    """端口能否建立 TCP 连接（不区分是谁在听）。"""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(CONNECT_TIMEOUT_SECONDS)
        return sock.connect_ex((host, port)) == 0


def _pid_for_port(port: int, *, host: str) -> int | None:
    """监听 ``host:port`` 的进程 PID；取不到返回 ``None``（尽力而为）。"""
    try:
        if sys.platform == "win32":
            return _pid_for_port_windows(port)
        if sys.platform.startswith("linux"):
            return _pid_for_port_linux(port)
        if sys.platform == "darwin":
            return _pid_for_port_macos(port)
    except Exception:  # noqa: BLE001 - 探测失败按"取不到"处理，不能拖垮启动链路
        logger.debug("查询端口 %s 的占用进程失败", port, exc_info=True)
    return None


def _pid_for_port_windows(port: int) -> int | None:
    output = _run_text(["netstat", "-ano", "-p", "tcp"])
    suffix = f":{port}"
    for line in output.splitlines():
        parts = line.split()
        if len(parts) < 5 or parts[0] != "TCP":
            continue
        local = parts[1]
        if not local.endswith(suffix) or parts[3] != "LISTENING":
            continue
        try:
            return int(parts[-1])
        except ValueError:
            continue
    return None


def _parse_proc_net_tcp(path: str, port: int) -> int | None:
    try:
        with open(path, encoding="utf-8") as handle:
            next(handle)  # 表头
            for line in handle:
                fields = line.split()
                if len(fields) < 4 or fields[3] != "0A":  # 0A = LISTEN
                    continue
                _, hex_addr = fields[1].rsplit(":", 1)
                if int(hex_addr, 16) == port:
                    return int(fields[9])
    except OSError:
        return None
    return None


def _pid_for_port_linux(port: int) -> int | None:
    for path in ("/proc/net/tcp", "/proc/net/tcp6"):
        pid = _parse_proc_net_tcp(path, port)
        if pid is not None:
            return pid
    return None


def _pid_for_port_macos(port: int) -> int | None:
    output = _run_text(["lsof", "-nP", "-iTCP:" + str(port), "-sTCP:LISTEN", "-t"])
    for line in output.splitlines():
        line = line.strip()
        if line.isdigit():
            return int(line)
    return None


def _process_name(pid: int | None) -> str | None:
    """PID 的可执行名；取不到返回 ``None``。"""
    if pid is None:
        return None
    try:
        if sys.platform == "win32":
            return _process_name_windows(pid)
        if sys.platform.startswith("linux"):
            return _process_name_linux(pid)
        if sys.platform == "darwin":
            return _process_name_macos(pid)
    except Exception:  # noqa: BLE001 - 名字只是文案补充，失败不影响分类
        logger.debug("查询进程 %s 的名称失败", pid, exc_info=True)
    return None


def _process_name_windows(pid: int) -> str | None:
    output = _run_text(["tasklist", "/FI", f"PID eq {pid}", "/FO", "CSV", "/NH"])
    for line in output.splitlines():
        fields = [field.strip().strip('"') for field in line.split(",")]
        if len(fields) >= 2 and fields[1] == str(pid):
            return fields[0] or None
    return None


def _process_name_linux(pid: int) -> str | None:
    try:
        with open(f"/proc/{pid}/comm", encoding="utf-8") as handle:
            return handle.read().strip() or None
    except OSError:
        return None


def _process_name_macos(pid: int) -> str | None:
    name = _run_text(["ps", "-p", str(pid), "-o", "comm="]).strip()
    return name or None


def inspect_port(
    port: int,
    *,
    host: str = DEFAULT_HOST,
    transport: httpx.BaseTransport | None = None,
) -> PortProbeResult:
    """探测一个回环调试端口：``free`` / ``cdp`` / ``occupied``。

    顺序是先认 CDP（能下命令的浏览器），再认"连上但不是 CDP"（被占用），最后才是空闲。
    进程名只在 ``occupied`` / ``cdp`` 分支作为补充信息，取不到留空。
    """
    if _cdp_answers(port, host=host, transport=transport):
        return PortProbeResult(
            state="cdp", process_name=_process_name(_pid_for_port(port, host=host))
        )
    if _tcp_connects(port, host=host):
        pid = _pid_for_port(port, host=host)
        return PortProbeResult(state="occupied", process_name=_process_name(pid))
    return PortProbeResult(state="free")


def find_free_or_cdp_port(
    start: int,
    *,
    low: int = AUTO_PORT_LOW,
    high: int = AUTO_PORT_HIGH,
    inspect: Callable[[int], PortProbeResult] = inspect_port,
) -> tuple[int, PortProbeResult] | None:
    """从 ``start`` 起在 ``[low, high]`` 内环形扫描，找第一个非 ``occupied`` 的端口。

    ``cdp`` 也算可用（复用已在跑的调试浏览器）；全部被占用时返回 ``None``，由调用方给
    明确报错，而不是静默回退到随机端口。
    """
    for offset in range(high - low + 1):
        port = low + ((start - low + offset) % (high - low + 1))
        result = inspect(port)
        if result.state != "occupied":
            return port, result
    return None


def find_profile_browser_processes(user_data_dir: str) -> list[int]:
    """命令行里带这个 ``user-data-dir`` 的浏览器进程 PID（同 profile 已有窗口的判据）。

    与 ``window_dock`` 同一思路：按 profile 目录匹配，绝不按窗口标题猜。查不到/失败返回
    空列表——空 = 没有同 profile 进程，按正常启动走。
    """
    if not user_data_dir:
        return []
    needle = os.path.normpath(user_data_dir)
    try:
        if sys.platform == "win32":
            return _profile_pids_windows(needle)
        if sys.platform.startswith("linux"):
            return _profile_pids_linux(needle)
        if sys.platform == "darwin":
            return _profile_pids_macos(needle)
    except Exception:  # noqa: BLE001 - 查不到不等于有冲突，退回空列表继续启动
        logger.debug("查找同 profile 进程失败 dir=%s", user_data_dir, exc_info=True)
    return []


def _profile_pids_windows(needle: str) -> list[int]:
    script = (
        "Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | "
        "Where-Object { $_.CommandLine -and $_.CommandLine.Contains($env:RF_PROFILE) } | "
        "ForEach-Object { [uint32]$_.ProcessId }"
    )
    env = dict(os.environ)
    env["RF_PROFILE"] = needle
    output = _run_text(["powershell", "-NoProfile", "-NonInteractive", "-Command", script], env=env)
    pids: list[int] = []
    for line in output.splitlines():
        line = line.strip()
        if line.isdigit():
            pids.append(int(line))
    return pids


def _profile_pids_linux(needle: str) -> list[int]:
    pids: list[int] = []
    proc_root = "/proc"
    for entry in os.listdir(proc_root):
        if not entry.isdigit():
            continue
        try:
            with open(f"{proc_root}/{entry}/cmdline", encoding="utf-8") as handle:
                cmdline = handle.read().replace("\x00", " ")
        except OSError:
            continue
        if needle in cmdline:
            pids.append(int(entry))
    return pids


def _profile_pids_macos(needle: str) -> list[int]:
    output = _run_text(["ps", "-eo", "pid,args"])
    pids: list[int] = []
    for line in output.splitlines()[1:]:
        if needle in line:
            head = line.strip().split(None, 1)[0]
            if head.isdigit():
                pids.append(int(head))
    return pids


__all__ = [
    "AUTO_PORT_HIGH",
    "AUTO_PORT_LOW",
    "PortProbeResult",
    "PortState",
    "find_free_or_cdp_port",
    "find_profile_browser_processes",
    "inspect_port",
]
