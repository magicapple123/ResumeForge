# SPDX-License-Identifier: Apache-2.0
"""「重新贴靠」：把**已经在运行**的专用浏览器窗口挪回简历通主窗口旁边（清单 #22）。

为什么不用 CDP：``Browser.setWindowBounds`` 能跨平台挪窗口，但要求后端一直握着
browser 级 CDP 会话；这里只在用户点按钮时动一次窗口，用系统脚本更省心、也不用改
``browser_manager`` 的连接生命周期。

为什么不用 ``koffi`` 等 FFI：带 install 脚本的原生依赖会触发 pnpm 的
``ERR_PNPM_IGNORED_BUILDS`` 硬失败（项目规则：必须先登记 ``allowBuilds``），且要
为三平台各写一套窗口查找。系统脚本虽然每次 200–400ms，但按钮是用户主动点的，
不是拖动时的实时跟随（**自动跟随明确不做**，见 ``window_args.py`` 顶部说明）。

失败一律抛 :class:`DockError`，``detail`` 是可直接展示的中文——尤其 macOS 未授权
「辅助功能」时不能静默，否则用户只会看到按钮点了没反应。
"""

from __future__ import annotations

import os
import subprocess
import sys
from collections.abc import Mapping
from pathlib import Path
from typing import Any

from .window_args import dock_geometry

#: macOS 首次「重新贴靠」会撞上辅助功能授权；这段文案是给用户的唯一解释入口。
MAC_ACCESSIBILITY_HINT = (
    "未能贴靠浏览器窗口：macOS 需要「辅助功能」权限才能移动其它应用的窗口。"
    "请打开「系统设置 → 隐私与安全性 → 辅助功能」，勾选 ResumeForge 后重试。"
)
NO_WINDOW_MESSAGE = "没找到正在运行的专用浏览器窗口，请先在投递台打开浏览器再贴靠。"
UNSUPPORTED_MESSAGE = "当前系统暂不支持自动贴靠，请手动把浏览器窗口拖到简历通窗口右侧。"
FAILED_MESSAGE = "贴靠失败：系统拒绝了窗口位置调整，请手动拖动浏览器窗口。"

DOCK_TIMEOUT_SECONDS = 10


class DockError(RuntimeError):
    """窗口贴靠失败；``str(exc)`` 就是给用户看的提示。"""


def _win_script() -> str:
    """PowerShell 脚本（参数全走环境变量，避免把路径拼进脚本造成的引号问题）。

    只挑**命令行里带本应用 profile 目录**的浏览器进程，绝不按窗口标题猜：用户自己的
    Chrome 也开着时，按标题匹配会挪错窗口。

    ``RF_EXE`` 为空时**不按进程名过滤**（只按 profile 目录过滤）：上一次运行遗留的窗口
    只能从调试端口认出来，``status.browser_path`` 此时是空串，按默认 ``chrome.exe`` 过滤
    会漏掉实际在跑的 Edge/Brave。

    **取面积最大的无主窗口**：Chrome 的主窗口旁边常有「要恢复页面吗？」这类弹出气泡
    （同进程、同可见、也是顶层窗口），先命中就挪的话会把气泡拉成浏览器大小、主窗口不动。
    """
    return r"""
$ErrorActionPreference = "Stop"
Add-Type -Namespace RF -Name Win -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT rect);
[DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
public delegate bool EnumProc(IntPtr h, IntPtr param);
[DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr param);
'@
$profile = $env:RF_PROFILE
$exe = $env:RF_EXE
$all = if ($exe) {
    Get-CimInstance Win32_Process -Filter "Name='$exe'" -ErrorAction SilentlyContinue
} else {
    Get-CimInstance Win32_Process -ErrorAction SilentlyContinue
}
$targets = @($all |
    Where-Object { $_.CommandLine -and $_.CommandLine.Contains($profile) } |
    ForEach-Object { [uint32]$_.ProcessId })
if ($targets.Count -eq 0) { Write-Output "NO_WINDOW"; exit 2 }
$script:found = [IntPtr]::Zero
$script:area = 0
$script:pids = $targets
$callback = [RF.Win+EnumProc]{
    param($handle, $param)
    $windowPid = [uint32]0
    [void][RF.Win]::GetWindowThreadProcessId($handle, [ref]$windowPid)
    if (-not ($script:pids -contains $windowPid)) { return $true }
    if (-not [RF.Win]::IsWindowVisible($handle)) { return $true }
    # GW_OWNER(4)：有主窗口的是气泡/对话框，跳过。
    if ([RF.Win]::GetWindow($handle, 4) -ne [IntPtr]::Zero) { return $true }
    $rect = New-Object RF.Win+RECT
    if (-not [RF.Win]::GetWindowRect($handle, [ref]$rect)) { return $true }
    $area = ($rect.Right - $rect.Left) * ($rect.Bottom - $rect.Top)
    if ($area -gt $script:area) {
        $script:area = $area
        $script:found = $handle
    }
    return $true
}
[void][RF.Win]::EnumWindows($callback, [IntPtr]::Zero)
if ($script:found -eq [IntPtr]::Zero) { Write-Output "NO_WINDOW"; exit 2 }
if ([RF.Win]::IsIconic($script:found)) { [void][RF.Win]::ShowWindow($script:found, 9) }
# SWP_NOZORDER | SWP_NOACTIVATE：只挪位置不抢焦点、不插队。
$ok = [RF.Win]::SetWindowPos($script:found, [IntPtr]::Zero,
    [int]$env:RF_X, [int]$env:RF_Y, [int]$env:RF_W, [int]$env:RF_H, 0x0014)
if (-not $ok) { Write-Output "FAILED"; exit 3 }
Write-Output "OK"
"""


def _mac_script(app_name: str, x: int, y: int, width: int, height: int) -> list[str]:
    """osascript 参数表：System Events 设窗口位置与尺寸（需要辅助功能授权）。"""
    body = (
        f'tell application "System Events" to tell process "{app_name}"\n'
        f"set position of window 1 to {{{x}, {y}}}\n"
        f"set size of window 1 to {{{width}, {height}}}\n"
        "end tell"
    )
    return ["osascript", "-e", body]


def _app_name(browser_path: str) -> str:
    """macOS 上的进程名（Chromium 系取自 ``.app/Contents/MacOS/<name>`` 的二进制名）。"""
    stem = Path(browser_path).stem or Path(browser_path).name
    return stem or "Google Chrome"


def _run(
    command: list[str], *, env: dict[str, str] | None = None
) -> subprocess.CompletedProcess[str]:
    return subprocess.run(  # noqa: S603 - 固定脚本，参数经环境变量传入
        command,
        capture_output=True,
        text=True,
        timeout=DOCK_TIMEOUT_SECONDS,
        env=env,
        check=False,
        shell=False,
    )


def _redock_windows(rect: Mapping[str, int], *, profile_dir: str, browser_path: str) -> None:
    # 拿不到 exe（上一次运行遗留的窗口）就留空：脚本只按 profile 目录过滤进程。
    exe = Path(browser_path).name if browser_path else ""
    env = dict(os.environ)
    env.update(
        {
            "RF_PROFILE": profile_dir,
            "RF_EXE": exe,
            "RF_X": str(rect["x"]),
            "RF_Y": str(rect["y"]),
            "RF_W": str(rect["width"]),
            "RF_H": str(rect["height"]),
        }
    )
    try:
        # -NoProfile：不加载用户 profile（脚本可能被 alias 覆盖）；-NonInteractive：不弹交互框。
        result = _run(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", _win_script()],
            env=env,
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise DockError(FAILED_MESSAGE) from exc
    output = f"{result.stdout}\n{result.stderr}".upper()
    if result.returncode == 0 and "OK" in output:
        return
    if "NO_WINDOW" in output:
        raise DockError(NO_WINDOW_MESSAGE)
    raise DockError(FAILED_MESSAGE)


def _redock_macos(rect: Mapping[str, int], *, browser_path: str) -> None:
    command = _mac_script(
        _app_name(browser_path), rect["x"], rect["y"], rect["width"], rect["height"]
    )
    try:
        result = _run(command)
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise DockError(FAILED_MESSAGE) from exc
    if result.returncode == 0:
        return
    message = f"{result.stderr}{result.stdout}".lower()
    # -1719 / 1002 / "not allowed assistive access" 都是没授权辅助功能的表现。
    if any(token in message for token in ("-1719", "1002", "assistive", "not allowed")):
        raise DockError(MAC_ACCESSIBILITY_HINT)
    if any(token in message for token in ("can't get", "cannot get", "not found", "-1728")):
        raise DockError(NO_WINDOW_MESSAGE)
    raise DockError(FAILED_MESSAGE)


def redock(
    bounds: Mapping[str, Any] | Any,
    width: int,
    *,
    profile_dir: str,
    browser_path: str = "",
    platform: str | None = None,
) -> None:
    """把已在运行的浏览器窗口贴回主窗口旁边；失败抛 :class:`DockError`（中文文案）。"""
    rect = dock_geometry(bounds, width)
    current = platform or sys.platform
    if current.startswith("win"):
        _redock_windows(rect, profile_dir=profile_dir, browser_path=browser_path)
    elif current == "darwin":
        _redock_macos(rect, browser_path=browser_path)
    else:
        raise DockError(UNSUPPORTED_MESSAGE)


__all__ = [
    "DockError",
    "FAILED_MESSAGE",
    "MAC_ACCESSIBILITY_HINT",
    "NO_WINDOW_MESSAGE",
    "UNSUPPORTED_MESSAGE",
    "redock",
]
