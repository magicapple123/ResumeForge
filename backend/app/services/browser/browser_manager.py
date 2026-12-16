# SPDX-License-Identifier: Apache-2.0
"""投递专用浏览器管理器：定位、拉起、健康检查、只关闭自己拉起的那个进程。**本文件已贴 500 行预算，新增内容请放 browser_manager_i18n。**

为什么必须另起一个"专用浏览器"（而不是连用户日常浏览器）：
Chrome 自 136 起**禁止在默认用户数据目录上开启远程调试**，``--remote-debugging-port``
在默认 ``user-data-dir`` 下会被静默忽略。所以后端用**独立的** ``user-data-dir``
（``backend/data/browser-profile/``，已进 ``.gitignore``）拉起一个专用窗口：首次使用时
用户在这个窗口里扫码登录一次，之后登录态以 Chromium 自己的方式持久化在里目录里，应用
**既不读取也不解析**它。

安全与稳健约定：
- 参数一律用**列表**传递、``shell=False``，绝不拼命令行字符串（防注入与路径空格问题）。
- 浏览器由用户显式选择：``auto``（优先 Chrome、未装回退 Edge）/ ``chrome`` / ``edge`` /
  ``custom``（自定义路径）。**明确选了 Chrome 却启动 Edge 是比报错更坏的行为**，所以
  ``chrome`` / ``edge`` 只找对应的那个，找不到就给可展示的中文提示；``custom`` 要求路径真实存在。
- ``stop()`` 只终止**本管理器持有的进程句柄**，不会去按 PID 找进程，避免误杀用户自己的浏览器。
- **"在不在跑"看调试端口，不看进程句柄**（见 :meth:`BrowserManager.is_running`）；"是不是本
  进程拉起的"是另一个独立事实（``BrowserStatus.owned``），只用来决定"关闭浏览器"能不能按。
"""

from __future__ import annotations

import logging
import os
import subprocess
import time
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx

from ...config import DATA_DIR, DEFAULT_BROWSER_PORT
from ...schemas.apply.base import BrowserState
from .browser_discovery import (
    _CHROME_RELATIVE,
    _EDGE_RELATIVE,
    browser_display_name,
    find_browser,
)
from .browser_hooks import BrowserLifecycleHook, notify_running, notify_stopping
from .browser_inputs import BrowserError, validated_browser_url
from .browser_manager_i18n import EXISTING_PROFILE_MSG, STARTUP_TIMEOUT_MSG, login_hint
from .browser_manager_i18n import LOGIN_HINT as _LOGIN_HINT
from .browser_shutdown import request_browser_close, shutdown_browser
from .cdp_client import DEFAULT_HOST, WebsocketCdpClient
from .port_probe import find_profile_browser_processes
from .profile_identity import prepare_profile_dir, profile_dir_or_root
from .window_args import window_position_args

logger = logging.getLogger(__name__)

# 端口默认值的唯一来源是 config.DEFAULT_BROWSER_PORT；此处保留 DEFAULT_PORT 名字兼容现有引用。
DEFAULT_PORT = DEFAULT_BROWSER_PORT
# 浏览器冷启动到调试端口可用的等待上限。20s 在真机上不够稳：2026-10-26 网申专用浏览器实测
# stop 后立即 start，Chrome 冷启动 16.3 / 19.1 / 18.5s 已贴到 20s 上限，偶发被判超时并回
# 「浏览器已启动但调试端口未就绪」——正是用户报障的文案形态。Chrome 仍在启动时不该报失败：
# 等待是幂等的，失败重来却要用户再点一次。45s 覆盖冷启动 + 安全软件扫描的常见尾延迟。
READY_TIMEOUT_SECONDS = 45.0
READY_POLL_INTERVAL = 0.4
PROFILE_DIR_NAME = "browser-profile"

BROWSER_CHOICE_AUTO = "auto"
BROWSER_CHOICE_CHROME = "chrome"
BROWSER_CHOICE_EDGE = "edge"
BROWSER_CHOICE_CUSTOM = "custom"
BROWSER_CHOICES = (
    BROWSER_CHOICE_AUTO,
    BROWSER_CHOICE_CHROME,
    BROWSER_CHOICE_EDGE,
    BROWSER_CHOICE_CUSTOM,
)

# ``BrowserStatus.state`` 的取值之一：调试端口在答，采集/投递都能用。
# 定义成常量是因为调用方要拿它做判断（例如"浏览器在跑才去读登录态清单"），
# 而字符串字面量散在各处时，改一处就会漏一处。
BROWSER_STATE_RUNNING: BrowserState = "running"


@dataclass(frozen=True)
class BrowserStatus:
    """浏览器状态快照。"""

    # 与 `BrowserStatusOut.state` 同一个 Literal：这个值会原样下发给前端，
    # 两边各写一份字符串迟早对不上。
    state: BrowserState
    port: int
    profile_dir: str
    browser_path: str
    browser_name: str = ""
    logged_in_hint: str = _LOGIN_HINT
    # 这个浏览器是不是**本进程**拉起的。为 False 表示它是上一次运行时打开的窗口：
    # 状态照样是"运行中"（调试端口在答），但 ``stop()`` 关不掉它——本管理器只终止自己
    # 持有的进程句柄，绝不按 PID 去猜进程（那会误杀用户自己的浏览器）。
    owned: bool = False


def default_profile_dir(browser_id: str | None = None) -> Path:
    """（投递专用浏览器的）profile 根目录，或某个浏览器身份的子目录。

    必须用 ``config.DATA_DIR``（跟随 ``RF_DATA_DIR``），不能用 ``BACKEND_DIR/"data"``：
    打包形态下 BACKEND_DIR 在安装目录（``resources/payload/backend``）内，登录态会被
    下一次 NSIS 升级连同安装目录一起删掉（ADR-0004 的核心不变量：用户数据不落 payload）。
    控制台/开发形态没有 RF_DATA_DIR，DATA_DIR 仍是 ``backend/data``，行为不变。

    不传 ``browser_id`` 时返回的是**共享根目录**——B2 之前所有浏览器都用它，升级时这一段
    内容会被 :func:`profile_identity.adopt_legacy_profile` 一次性搬到
    ``<根目录>/<browser-id>``。保留无参调用是因为 ``sample_recorder`` / 数据统计等
    只关心"profile 放在随数据目录走的哪个位置"。
    """
    root = DATA_DIR / PROFILE_DIR_NAME
    return root if not browser_id else root / browser_id


class BrowserManager:
    """管理"投递专用浏览器"的进程与调试通道。"""

    def __init__(
        self,
        *,
        profile_dir: Path | None = None,
        profile_root: Path | None = None,
        port: int = DEFAULT_PORT,
        browser_path: str | Path | None = None,
        browser_choice: str = BROWSER_CHOICE_AUTO,
        host: str = DEFAULT_HOST,
        http_transport: httpx.BaseTransport | None = None,
        popen: Callable[..., Any] | None = None,
        env: Mapping[str, str] | None = None,
        client_factory: Callable[..., WebsocketCdpClient] | None = None,
        ready_timeout: float = READY_TIMEOUT_SECONDS,
        ready_poll_interval: float = READY_POLL_INTERVAL,
    ) -> None:
        # ``profile_dir`` = 调用方显式指定的目录（离线测试/特殊调试），不按身份分；
        # ``profile_root`` = 按浏览器身份分子目录的**根**（生产路径）。
        self._profile_dir = Path(profile_dir) if profile_dir else None
        self._profile_root = Path(profile_root) if profile_root else default_profile_dir()
        self._resolved_profile_dir: Path | None = None
        self._hooks: tuple[BrowserLifecycleHook, ...] = ()
        self._port = port
        self._browser_path = Path(browser_path) if browser_path else None
        self._browser_choice = (
            browser_choice if browser_choice in BROWSER_CHOICES else BROWSER_CHOICE_AUTO
        )
        self._host = host
        self._http_transport = http_transport
        self._popen = popen or subprocess.Popen
        self._env = env if env is not None else os.environ
        self._client_factory = client_factory or WebsocketCdpClient
        self._ready_timeout = ready_timeout
        self._ready_poll_interval = ready_poll_interval
        self._process: Any | None = None
        self._pid: int | None = None
        self._started_at: float | None = None

    # ===== 浏览器可执行文件定位 =====

    def set_hooks(self, hooks: Sequence[BrowserLifecycleHook]) -> None:
        """挂上生命周期挂钩（L1 会话续期 / K2 保活），以最后一次调用为准。

        单独一个方法而不是构造参数：投递台挂两个、网申只挂 L1，由调用方决定；这样
        ``BrowserManager(...)`` 的签名对既有调用点也不变。
        """
        self._hooks = tuple(hooks)

    @property
    def profile_dir(self) -> Path:
        """当前 profile 目录（按浏览器身份分；``auto`` 未解析前退回共享根目录）。"""
        if self._profile_dir is not None:
            return self._profile_dir
        if self._resolved_profile_dir is not None:
            return self._resolved_profile_dir
        return profile_dir_or_root(
            self._profile_root,
            choice=self._browser_choice,
            browser_path=self._browser_path,
        )

    @property
    def port(self) -> int:
        return self._port

    def _locate_browser(self) -> Path:
        """按用户的选择定位浏览器可执行文件。

        - ``custom``（或显式给了 ``browser_path``）：必须是真实存在的文件，否则中文提示；
        - ``chrome`` / ``edge``：只找对应的那个，找不到就报错——**绝不静默回退到另一个**；
        - ``auto``：优先 Chrome，未装回退 Edge，都找不到才报错。
        """
        # 显式给了自定义路径就一律用它（兼容旧调用：只传 browser_path、不传 choice）。
        if self._browser_choice == BROWSER_CHOICE_CUSTOM or self._browser_path is not None:
            path = self._browser_path
            if path is None or not path.is_file():
                raise BrowserError(
                    f"自定义的浏览器路径不存在或不是文件：{path or '（空）'}；"
                    "请检查路径，或在投递设置里改用「自动 / Chrome / Edge」。"
                )
            return path

        if self._browser_choice == BROWSER_CHOICE_CHROME:
            located = find_browser(self._env, _CHROME_RELATIVE, ("chrome", "google-chrome"))
            if located is None:
                raise BrowserError(
                    "没有找到 Google Chrome：请先安装 Chrome，或在投递设置里改用「自动」"
                    "（会自动回退 Edge）或「自定义路径」。"
                )
            return located

        if self._browser_choice == BROWSER_CHOICE_EDGE:
            located = find_browser(self._env, _EDGE_RELATIVE, ("msedge",))
            if located is None:
                raise BrowserError(
                    "没有找到 Microsoft Edge：请先安装 Edge，或在投递设置里改用「自动」或"
                    "「自定义路径」。"
                )
            return located

        located = find_browser(self._env, _CHROME_RELATIVE, ("chrome", "google-chrome"))
        if located is None:
            located = find_browser(self._env, _EDGE_RELATIVE, ("msedge",))
        if located is None:
            raise BrowserError(
                "未找到可用的浏览器，请先安装 Google Chrome 或 Microsoft Edge 后重试"
            )
        return located

    # ===== 健康检查 =====

    def _probe_ready(self) -> bool:
        """调试端口是否已经就绪（能拿到 /json/version 就说明可以下命令了）。

        ## 两个都不是"随手写的"参数

        - ``trust_env=False``：默认客户端会去读环境里的代理设置。**本机回环不该走代理**，
          实测这一项就让一次探测从 0.44s 降到 0.13s。用户机器上真配了 ``HTTP_PROXY`` 时
          差别更大，而且那种情况下探测会**真的失败**——界面会把正在跑的浏览器报成"未启动"。
        - ``timeout`` 压到 0.6s：这个探测**每次状态查询都要跑一次**（前端每 1.5 秒问一回），
          而它只是个"端口通不通"的判断。原来给 1.0s，意味着最坏情况一次状态查询要等 1 秒。

        这两件事加起来曾经把 ``/browser/status`` 拖到 **2 秒**——而前端固定 1.5 秒轮询，
        于是每个响应都被当成过期丢掉，界面永远停在"未启动 + 转圈"。修的是这一头，前端那边
        也改成了自定步（见 ``useBrowserStatus``），两边都不依赖对方"够快"。
        """
        try:
            with httpx.Client(
                transport=self._http_transport, timeout=0.6, trust_env=False
            ) as client:
                response = client.get(f"http://{self._host}:{self._port}/json/version")
                return response.status_code == 200
        except httpx.HTTPError:
            return False

    def _handle_alive(self) -> bool:
        """本管理器拉起的那次启动是否还没退出。

        **只说明"启动过且没退出"**，既不表示能通话，也不表示浏览器还在——句柄只属于
        拉起它的那个后端进程，而浏览器是有意活得比后端久的。
        """
        return self._process is not None and self._process.poll() is None

    def is_running(self) -> bool:
        """现在能不能给浏览器下命令——唯一判据是**调试端口**。

        判据**不能**是 ``self._process``。浏览器是独立的 OS 进程，应用退出时也**不会**去关它
        （登录态持久化在专用 user-data-dir 里，下次启动直接沿用），所以后端一重启句柄就没了；
        按句柄判断会把正在运行的浏览器报成"未启动"。更麻烦的是这时点"启动浏览器"也救不回来：
        同一个 user-data-dir 的第二次启动会被 Chromium **转交给已在运行的实例后立刻退出**，
        句柄依然是死的。端口是唯一外部可观测的真实状态。
        """
        return self._probe_ready()

    def is_active(self) -> bool:
        """是否已经有一个专用浏览器（可用的，或本进程刚拉起、还在启动中的）。

        只在启动那几秒与 :meth:`is_running` 有区别：进程已拉起但调试端口尚未就绪时，
        ``is_running()`` 已经是 False 了。``start()`` 用它防重复拉起。
        """
        return self.is_running() or self._handle_alive()

    def status(self) -> BrowserStatus:
        """探测浏览器运行状态：在不在跑看调试端口，句柄只决定 owned（是否本进程拉起）。"""
        browser_path = str(self._browser_path) if self._browser_path else ""
        browser_name = browser_display_name(self._browser_path)
        owned = self._handle_alive()
        if not owned:
            # 句柄不可用**不代表浏览器没了**（见 is_running 的说明），这里只清掉死句柄；
            # 到底是"运行中"还是"未启动"由端口决定。
            self._reset_process()
        if self._probe_ready():
            state = BROWSER_STATE_RUNNING
        elif owned:
            state = "starting"
        else:
            state = "stopped"
        return BrowserStatus(
            state,
            self._port,
            str(self.profile_dir),
            browser_path,
            browser_name,
            owned=owned,
        )

    # ===== 启动 / 停止 =====

    def start(
        self,
        url: str | None = None,
        *,
        background: bool = False,
        bounds: dict[str, Any] | None = None,
        dock: dict[str, Any] | None = None,
    ) -> BrowserStatus:
        """拉起专用浏览器。

        ``url`` 是启动后要打开的页面，**由调用方决定**：投递要站点入口页（用户在那上面扫码登录），
        官网采集什么站点页面都不要（只要一个能渲染 JS 的浏览器，采集自己会导航）；传 ``None`` 停在
        ``about:blank``。``background=True`` 时窗口移出屏幕并最小化（后台保活用）；``bounds`` /
        ``dock`` 是 #22 的贴靠输入（主窗口矩形 + 开关与宽度），二者都有才贴靠。

        对**已经在运行的实例**是 no-op（只返回状态、不导航）：窗口里有用户自己开的标签页，不该被
        重新启动的调用动到——「换个入口再启一次」不会生效，要导航请用 ``open_url``。
        """
        target_url = validated_browser_url(url)
        # 已经是"有浏览器"（端口在答，或本进程刚拉起还在启动）就不再拉第二个。
        if self.is_active():
            # 已经在跑（含上次运行遗留的窗口）也要挂上挂钩：否则续期/保活要等到下一次
            # "启动浏览器"才生效，而用户重启应用后往往不会再点一次；启动中则等真正起来再挂。
            if self.is_running():
                notify_running(self._hooks, self)
            return self.status()
        browser = self._locate_browser()
        # profile 按浏览器身份分目录，并把旧的共享目录一次性归属过来（B2）。
        prepared = prepare_profile_dir(
            self._profile_root,
            explicit=self._profile_dir,
            choice=self._browser_choice,
            browser_path=self._browser_path,
            resolved_path=browser,
        )
        self._resolved_profile_dir = prepared.path
        # 同 profile 已有窗口：第二次启动会被 Chromium 转交后立刻退出，句柄仍是死的。
        if find_profile_browser_processes(str(self._resolved_profile_dir)):
            raise BrowserError(EXISTING_PROFILE_MSG)
        # 参数用列表传递、shell=False：不经过 shell，路径含空格也不会被拆开。
        args = [
            str(browser),
            f"--remote-debugging-port={self._port}",
            "--remote-debugging-address=127.0.0.1",
            f"--user-data-dir={self._resolved_profile_dir}",
            "--no-first-run",
            "--no-default-browser-check",
            "--new-window",
            *window_position_args(background, bounds=bounds, dock=dock),
            "about:blank",
        ]
        self._launch(args, browser)
        # 进程立刻退出（被转交 / 崩溃）：清理后短等重试一次；第二次仍早退再判失败。
        if self._process is not None and self._process.poll() is not None:
            self.stop()
            time.sleep(0.25)
            self._launch(args, browser)
        if not self._wait_until_ready():
            self.stop()
            raise BrowserError(STARTUP_TIMEOUT_MSG)
        # 挂钩在"端口已就绪"之后、入口导航之前挂上：入口页打不开时浏览器仍然可用，
        # 登录态续期不该因为一次导航失败就整段不生效。
        notify_running(self._hooks, self)
        if target_url != "about:blank":
            try:
                # A URL is CDP data, never an executable/option argument; reuse the initial tab.
                self.open_url(target_url)
            except Exception as exc:  # noqa: BLE001 - keep an already-started browser usable
                logger.warning("浏览器入口导航失败 error_type=%s", type(exc).__name__)
                raise BrowserError(
                    "浏览器已启动，但入口网页暂时无法打开；请检查网络后重试打开网页"
                ) from exc
        return self.status()

    def _wait_until_ready(self) -> bool:
        deadline = time.monotonic() + self._ready_timeout
        while time.monotonic() < deadline:
            if self._probe_ready():
                return True
            if self._process is not None and self._process.poll() is not None:
                return False
            time.sleep(self._ready_poll_interval)
        return False

    def _launch(self, args: list[str], browser: Path) -> None:
        try:
            self._process = self._popen(args, shell=False)
        except OSError as exc:
            self._reset_process()
            logger.warning("浏览器进程启动失败 error_type=%s", type(exc).__name__)
            raise BrowserError("启动浏览器失败，请检查浏览器路径或系统权限") from exc
        self._pid = getattr(self._process, "pid", None)
        self._started_at = time.time()
        self._browser_path = browser
        logger.info("投递专用浏览器已拉起 pid=%s port=%s", self._pid, self._port)

    def _reset_process(self) -> None:
        self._process = None
        self._pid = None
        self._started_at = None

    def stop(self) -> None:
        """关闭**本管理器拉起的**浏览器进程；没有拉起过就什么都不做。

        没有句柄时静默返回是**故意的**：后端重启后句柄就没了，而绝不按 PID 猜进程——那会
        误杀用户自己的浏览器；调用方要靠 :attr:`BrowserStatus.owned` 让用户自己关窗口。
        顺序是「挂钩收尾（停续期线程 → 最后一次续期）→ CDP Browser.close → 等 →
        terminate/kill」：续期必须排在 Browser.close **之前**，那时调试端口还能用；
        Windows 上 terminate() 是 TerminateProcess，浏览器没机会 flush Cookie，
        "登录后立刻关闭"就会偶发丢登录态。原因与 5 秒预算见 :mod:`browser_shutdown`。
        """
        # 挂钩放在最早：它要在 CDP Browser.close 之前把最后一次续期发出去。
        notify_stopping(self._hooks, self)
        if (process := self._process) is None:
            return
        try:
            outcome = shutdown_browser(
                process,
                port_alive=self._probe_ready,
                request_close=lambda: request_browser_close(
                    client_factory=self._client_factory,
                    host=self._host,
                    port=self._port,
                    http_transport=self._http_transport,
                ),
            )
            logger.info("投递专用浏览器已关闭 way=%s", outcome)
        except Exception as exc:  # noqa: BLE001 - 关闭失败也要复位，不能卡住进程状态
            logger.warning("关闭投递专用浏览器时出错：%s", type(exc).__name__)
        finally:
            self._reset_process()

    # ===== CDP 客户端 =====

    def _require_running(self) -> None:
        """准入检查：端口不通就别往下走，并把"还没起来"和"没启动"分开说。

        两者对用户是**不同的动作**：前者只需等几秒，后者要去点"启动浏览器"（或
        关掉那个抢占了调试端口的程序）。合成一句会把用户指向错的下一步。
        """
        if self.is_running():
            return
        if self._handle_alive():
            raise BrowserError("投递专用浏览器还在启动中，请稍候几秒再试")
        raise BrowserError("请先启动投递专用浏览器，再进行采集或投递")

    def open_url(self, url: str) -> None:
        """在已打开的专用浏览器里导航到 ``url``。

        复用当前标签页（``Page.navigate``）而不是新开一个：用户反复点"打开招聘网站"
        时不该越堆越多标签页，启动时开的那个页就是落脚点。
        """
        target_url = validated_browser_url(url)
        self._require_running()
        client = self.client()
        try:
            result = client.navigate(target_url)
            if (
                isinstance(result, dict)
                and result.get("errorText")
                and not result.get("isDownload")
            ):
                raise BrowserError("无法打开网页，请检查地址或网络后重试")
        finally:
            client.close()

    def client(self, *, target_id: str | None = None) -> WebsocketCdpClient:
        """取当前 CDP 客户端，可选地绑定到指定标签页。"""
        self._require_running()
        kwargs: dict[str, Any] = {"http_transport": self._http_transport}
        if target_id:
            kwargs["target_id"] = target_id
        return self._client_factory(self._host, self._port, **kwargs)

    def client_for_target(self, target_id: str) -> WebsocketCdpClient:
        """创建一个只操作指定页面目标的客户端。"""
        wanted = str(target_id or "").strip()
        if not wanted:
            raise BrowserError("目标标签页无效，请重新选择网申页面")
        return self.client(target_id=wanted)

    def list_page_targets(self) -> list[dict[str, Any]]:
        """读取当前浏览器里的页面目标，不建立页面 WebSocket。"""
        client = self.client()
        try:
            return [
                target
                for target in client.list_targets()
                if target.get("type") == "page" and target.get("id")
            ]
        finally:
            client.close()


__all__ = [
    "BROWSER_CHOICE_AUTO",
    "BROWSER_CHOICE_CHROME",
    "BROWSER_CHOICE_CUSTOM",
    "BROWSER_CHOICE_EDGE",
    "BROWSER_CHOICES",
    "BROWSER_STATE_RUNNING",
    "BrowserError",
    "BrowserManager",
    "BrowserStatus",
    "DEFAULT_PORT",
    "browser_display_name",
    "default_profile_dir",
    "login_hint",
]
