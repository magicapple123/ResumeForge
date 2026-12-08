# SPDX-License-Identifier: Apache-2.0
"""#22 浏览器贴靠：``dock_args`` 几何、启动参数选择、重新贴靠的错误文案与端到端接线。

四类断言：

1. **几何**：右侧贴靠（``x = host.x + host.width + 8``）、越界翻左、两侧都放不下贴工作区
   右缘、宽度夹到 480–1600；
2. **开关**：``enabled=false`` 时不出任何 ``--window-size`` / 贴靠坐标，回到 ``120,120``；
   后台保活永远留在屏外（贴靠不能破坏"不抢焦点"）；
3. **管理器**：``BrowserManager.start(bounds=…, dock=…)`` 把贴靠参数真正传给 Popen；
4. **重新贴靠**：Windows 找不到窗口 / macOS 未授权辅助功能都要是可读中文，不静默。
"""

from __future__ import annotations

import subprocess
from pathlib import Path

import httpx
import pytest
from app.services.browser import window_dock
from app.services.browser.browser_manager import BrowserManager
from app.services.browser.window_args import dock_args, dock_geometry, window_position_args

HOST = {"x": 100, "y": 100, "width": 900, "height": 800}
WORK_AREA = {"work_x": 0, "work_y": 0, "work_width": 1920, "work_height": 1040}
PROFILE = r"D:\ResumeForge\backend\data\browser-profile\chrome"


def _size(args: list[str]) -> tuple[int, int]:
    for item in args:
        if item.startswith("--window-size="):
            left, top = item.split("=", 1)[1].split(",")
            return int(left), int(top)
    raise AssertionError("缺少 --window-size")


def _position(args: list[str]) -> tuple[int, int]:
    for item in args:
        if item.startswith("--window-position="):
            left, top = item.split("=", 1)[1].split(",")
            return int(left), int(top)
    raise AssertionError("缺少 --window-position")


def test_dock_args_places_browser_right_of_host():
    args = dock_args({**HOST, **WORK_AREA}, 720)

    assert _position(args) == (100 + 900 + 8, 100)
    assert _size(args) == (720, 800)


def test_dock_args_flips_to_left_when_right_side_overflows():
    # 右侧 1100 + 700 + 8 = 1808，再放 720 就超出 1920 → 翻到左侧 1100 - 720 - 8。
    args = dock_args({"x": 1100, "y": 60, "width": 700, "height": 700, **WORK_AREA}, 720)

    assert _position(args) == (1100 - 720 - 8, 60)
    assert _size(args) == (720, 700)


def test_dock_args_pins_to_work_area_right_edge_when_both_sides_overflow():
    # 主窗口铺满整屏：右侧放不下、左侧为负 → 贴工作区右缘（允许压住主窗口）。
    args = dock_args({"x": 0, "y": 0, "width": 1920, "height": 1040, **WORK_AREA}, 720)

    assert _position(args) == (1920 - 720, 0)
    assert _size(args) == (720, 1040)


def test_dock_args_clamps_width_into_settings_range():
    assert _size(dock_args({**HOST, **WORK_AREA}, 200))[0] == 480
    assert _size(dock_args({**HOST, **WORK_AREA}, 5000))[0] == 1600


def test_dock_args_keeps_window_inside_work_area_vertically():
    # 主窗口被拖到工作区上方之外时，贴靠窗口的标题栏不能跟着跑到屏幕外。
    args = dock_args({"x": 100, "y": -30, "width": 900, "height": 800, **WORK_AREA}, 720)

    assert _position(args) == (1008, 0)


def test_dock_geometry_requires_all_fields():
    with pytest.raises(ValueError):
        dock_geometry({"x": 10, "y": 10, "width": 100}, 720)


def test_window_args_skip_dock_when_setting_disabled():
    args = window_position_args(False, bounds=HOST, dock={"enabled": False, "width": 720})

    assert args == ["--window-position=120,120"]
    assert all("--window-size=" not in item for item in args)


def test_window_args_fall_back_to_foreground_without_bounds():
    assert window_position_args(False, dock={"enabled": True, "width": 720}) == [
        "--window-position=120,120"
    ]
    assert window_position_args(False) == ["--window-position=120,120"]


def test_window_args_background_ignores_dock():
    args = window_position_args(True, bounds=HOST, dock={"enabled": True, "width": 720})

    assert "--window-position=-32000,-32000" in args
    assert "--start-minimized" in args
    assert "--window-position=1008,100" not in args


# ===== 管理器：贴靠参数真的进了 Popen 参数表 =====


class _FakeProcess:
    pid = 4321
    returncode = None

    def poll(self):
        return self.returncode

    def terminate(self) -> None:
        self.returncode = 0

    def wait(self, timeout=None):  # noqa: ARG002 - 与 subprocess.Popen.wait 同签名
        return self.returncode

    def kill(self) -> None:
        self.returncode = -9


class _FakePopen:
    def __init__(self) -> None:
        self.calls: list[tuple[list[str], dict]] = []
        self.processes: list[_FakeProcess] = []

    def __call__(self, args, **kwargs):
        self.calls.append((list(args), dict(kwargs)))
        process = _FakeProcess()
        self.processes.append(process)
        return process


def _transport(popen: _FakePopen) -> httpx.MockTransport:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path != "/json/version":
            return httpx.Response(404)
        last = popen.processes[-1] if popen.processes else None
        answering = last is not None and last.returncode is None
        return httpx.Response(200 if answering else 503, json={"Browser": "Chrome"})

    return httpx.MockTransport(handler)


def _manager(tmp_path: Path) -> tuple[BrowserManager, _FakePopen]:
    exe = tmp_path / "chrome.exe"
    exe.write_text("")
    popen = _FakePopen()
    manager = BrowserManager(
        profile_dir=tmp_path / "profile",
        port=9333,
        browser_path=exe,
        popen=popen,
        http_transport=_transport(popen),
        ready_timeout=0.3,
        ready_poll_interval=0.01,
    )
    return manager, popen


def test_browser_manager_start_uses_dock_args(tmp_path):
    manager, popen = _manager(tmp_path)

    manager.start(bounds=HOST, dock={"enabled": True, "width": 720})

    args, _kwargs = popen.calls[0]
    assert "--window-position=1008,100" in args
    assert "--window-size=720,800" in args
    assert "--headless" not in args


def test_browser_manager_start_without_bounds_keeps_foreground(tmp_path):
    manager, popen = _manager(tmp_path)

    manager.start(dock={"enabled": True, "width": 720})

    args, _kwargs = popen.calls[0]
    assert "--window-position=120,120" in args


# ===== 重新贴靠：系统脚本的失败必须可读 =====


def _completed(
    returncode: int, stdout: str = "", stderr: str = ""
) -> subprocess.CompletedProcess[str]:
    return subprocess.CompletedProcess(args=[], returncode=returncode, stdout=stdout, stderr=stderr)


def test_redock_windows_reports_missing_window(monkeypatch):
    monkeypatch.setattr(window_dock, "_run", lambda *a, **k: _completed(2, "NO_WINDOW"))

    with pytest.raises(window_dock.DockError) as excinfo:
        window_dock.redock(HOST, 720, profile_dir="p", platform="win32")
    assert str(excinfo.value) == window_dock.NO_WINDOW_MESSAGE


def test_redock_windows_success_is_silent(monkeypatch):
    monkeypatch.setattr(window_dock, "_run", lambda *a, **k: _completed(0, "OK"))

    window_dock.redock(HOST, 720, profile_dir="p", platform="win32")


def test_redock_windows_without_browser_path_does_not_guess_exe(monkeypatch):
    """遗留窗口的 ``browser_path`` 是空串：不能猜成 chrome.exe，否则 Edge/Brave 一律漏掉。"""
    captured: dict = {}

    def fake_run(command, *, env=None):
        captured["env"] = env or {}
        return _completed(0, "OK")

    monkeypatch.setattr(window_dock, "_run", fake_run)
    window_dock.redock(HOST, 720, profile_dir=PROFILE, platform="win32")

    assert captured["env"]["RF_EXE"] == ""
    assert captured["env"]["RF_PROFILE"] == PROFILE


def test_win_script_skips_owned_popup_windows():
    """Chrome 的「要恢复页面吗？」气泡同进程同可见：必须排除有主窗口的那些，只挪主窗口。"""
    script = window_dock._win_script()

    assert "GetWindow($handle, 4)" in script
    assert "-gt $script:area" in script


def test_redock_macos_explains_accessibility_permission(monkeypatch):
    stderr = "execution error: Not allowed assistive access. (-1719)"
    monkeypatch.setattr(window_dock, "_run", lambda *a, **k: _completed(1, stderr=stderr))

    with pytest.raises(window_dock.DockError) as excinfo:
        window_dock.redock(HOST, 720, profile_dir="p", platform="darwin")
    assert "隐私与安全性" in str(excinfo.value)
    assert "辅助功能" in str(excinfo.value)


def test_redock_on_unsupported_platform_is_readable():
    with pytest.raises(window_dock.DockError) as excinfo:
        window_dock.redock(HOST, 720, profile_dir="p", platform="linux")
    assert str(excinfo.value) == window_dock.UNSUPPORTED_MESSAGE


# ===== 端点接线：bounds 传到服务层，失败返回 409 的中文 detail =====

BOUNDS_JSON = {
    "x": 100,
    "y": 100,
    "width": 1200,
    "height": 800,
    "work_x": 0,
    "work_y": 0,
    "work_width": 1920,
    "work_height": 1040,
}


def test_browser_start_route_forwards_bounds(client, monkeypatch):
    from app.api import apply_browser_routes
    from app.schemas.apply import BrowserStatusOut

    captured: dict = {}

    def fake_start(db, *, open_entry=True, bounds=None):
        captured.update(open_entry=open_entry, bounds=bounds)
        return BrowserStatusOut(state="stopped")

    monkeypatch.setattr(apply_browser_routes.apply_service, "start_browser", fake_start)
    response = client.post(
        "/api/apply/browser/start?open_entry=false", json={"bounds": BOUNDS_JSON}
    )

    assert response.status_code == 200
    assert captured["open_entry"] is False
    assert captured["bounds"].x == 100
    assert captured["bounds"].work_width == 1920


def test_browser_start_route_without_body_still_works(client, monkeypatch):
    from app.api import apply_browser_routes
    from app.schemas.apply import BrowserStatusOut

    captured: dict = {}

    def fake_start(db, *, open_entry=True, bounds=None):
        captured["bounds"] = bounds
        return BrowserStatusOut(state="stopped")

    monkeypatch.setattr(apply_browser_routes.apply_service, "start_browser", fake_start)
    response = client.post("/api/apply/browser/start")

    assert response.status_code == 200
    assert captured["bounds"] is None


def test_browser_dock_route_returns_204(client, monkeypatch):
    from app.api import apply_browser_routes

    calls: list = []
    monkeypatch.setattr(
        apply_browser_routes.apply_service, "dock_browser", lambda db, bounds: calls.append(bounds)
    )
    response = client.post("/api/apply/browser/dock", json={"bounds": BOUNDS_JSON})

    assert response.status_code == 204
    assert calls and calls[0].width == 1200


def test_browser_dock_route_surfaces_readable_error(client, monkeypatch):
    from app.api import apply_browser_routes
    from app.services.apply._base import ApplyConflict

    def failing_dock(db, bounds):
        raise ApplyConflict(window_dock.MAC_ACCESSIBILITY_HINT)

    monkeypatch.setattr(apply_browser_routes.apply_service, "dock_browser", failing_dock)
    response = client.post("/api/apply/browser/dock", json={"bounds": BOUNDS_JSON})

    assert response.status_code == 409
    assert "隐私与安全性" in response.json()["detail"]


def test_dock_browser_rejects_when_setting_disabled(db_session):
    from app.schemas.apply import BrowserDockBounds
    from app.schemas.setting import BrowserDockSetting
    from app.services.apply._base import ApplyConflict
    from app.services.apply._site_browser_dock import DISABLED_MESSAGE, dock_browser
    from app.services.settings_assistant_turn import save_browser_dock_setting

    save_browser_dock_setting(db_session, BrowserDockSetting(enabled=False, width=720))
    with pytest.raises(ApplyConflict) as excinfo:
        dock_browser(db_session, BrowserDockBounds(**BOUNDS_JSON))
    assert str(excinfo.value) == DISABLED_MESSAGE
