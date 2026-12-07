# SPDX-License-Identifier: Apache-2.0
"""Q10：``BrowserManager.start(background=...)`` 的窗口参数。

- ``background=True``：屏外坐标 + 最小化，**绝不出现 ``--headless``**（BOSS 对无头内核更敏感）；
- 不传 ``background``（现有调用方）：行为不变，并显式给一个屏幕内落点，避免用户点
  「打开 BOSS 登录」后窗口停在后台那次留下的屏外位置。
"""

from __future__ import annotations

from pathlib import Path

import httpx
from app.services.browser.browser_manager import BrowserManager


class FakeProcess:
    def __init__(self) -> None:
        self.pid = 4321
        self.returncode = None
        self.terminated = False
        self.killed = False

    def poll(self):
        return self.returncode

    def terminate(self) -> None:
        self.terminated = True
        self.returncode = 0

    def wait(self, timeout=None):  # noqa: ARG002 - 与 subprocess.Popen.wait 同签名
        return self.returncode

    def kill(self) -> None:
        self.killed = True
        self.returncode = -9


class FakePopen:
    def __init__(self) -> None:
        self.calls: list[tuple[list[str], dict]] = []
        self.processes: list[FakeProcess] = []

    def __call__(self, args, **kwargs):
        self.calls.append((list(args), dict(kwargs)))
        process = FakeProcess()
        self.processes.append(process)
        return process


def _transport(popen: FakePopen) -> httpx.MockTransport:
    """端口是否应答跟着假进程的存活走（与真实浏览器一致，否则 start 会判"已在运行"）。"""

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path != "/json/version":
            return httpx.Response(404)
        last = popen.processes[-1] if popen.processes else None
        answering = last is not None and last.returncode is None
        return httpx.Response(200 if answering else 503, json={"Browser": "Chrome"})

    return httpx.MockTransport(handler)


def _manager(tmp_path: Path) -> tuple[BrowserManager, FakePopen]:
    exe = tmp_path / "chrome.exe"
    exe.write_text("")
    popen = FakePopen()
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


def _arg(args: list[str], prefix: str) -> str | None:
    for item in args:
        if item.startswith(prefix):
            return item
    return None


def test_background_start_uses_offscreen_minimized_without_headless(tmp_path):
    manager, popen = _manager(tmp_path)

    manager.start(background=True)

    args, kwargs = popen.calls[0]
    assert kwargs["shell"] is False
    assert _arg(args, "--window-position=") == "--window-position=-32000,-32000"
    assert _arg(args, "--window-size=") == "--window-size=1280,900"
    assert "--start-minimized" in args
    assert "--headless" not in args
    assert all("headless" not in item for item in args)
    # 隐藏启动不改 profile / 调试端口。
    assert _arg(args, "--remote-debugging-port=") == "--remote-debugging-port=9333"
    assert any(item.startswith("--user-data-dir=") for item in args)


def test_default_start_is_unchanged_and_lands_on_screen(tmp_path):
    manager, popen = _manager(tmp_path)

    manager.start()

    args, _kwargs = popen.calls[0]
    assert _arg(args, "--window-position=") == "--window-position=120,120"
    assert "--start-minimized" not in args
    assert "--window-size=1280,900" not in args
    # 其余参数与改动前逐字一致。
    assert args[0].endswith("chrome.exe")
    assert "--no-first-run" in args
    assert "--no-default-browser-check" in args
    assert args[-1] == "about:blank"


def test_second_start_never_spawns_a_second_browser(tmp_path):
    manager, popen = _manager(tmp_path)
    manager.start(background=True)

    manager.start(background=True)

    assert len(popen.calls) == 1
