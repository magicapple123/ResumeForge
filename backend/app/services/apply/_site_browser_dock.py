# SPDX-License-Identifier: Apache-2.0
"""「重新贴靠」的服务层（清单 #22）：把已运行的浏览器窗口挪回主窗口旁边。

为什么单独成文件：``services/apply/_site_browser.py`` 贴着 500 行预算。这里只依赖
它的两个东西（管理器单例与那把操作锁），单向 import，不会形成环。

窗口移动本身在 ``services/browser/window_dock.py``（Windows PowerShell / macOS
osascript，**不引入 koffi 等原生依赖**）；本模块负责"设置读什么、错误怎么变成可展示
的中文"，与其它 ``ApplyConflict`` 出口同一口径。
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from ...schemas.apply import BrowserDockBounds
from ..browser.window_dock import DockError, redock
from ..settings_assistant_turn import get_browser_dock_setting
from ._base import ApplyConflict
from ._site_browser import _browser_operation_lock, get_browser_manager

DISABLED_MESSAGE = "贴靠已在设置里关闭，请先打开「浏览器窗口贴靠」再对齐窗口。"


def dock_browser(db: Session, bounds: BrowserDockBounds) -> None:
    """把**已在运行**的专用浏览器窗口贴到 ``bounds`` 右侧；失败转 ApplyConflict。

    贴靠宽度取设置值；开关关掉时这个动作没有意义，直接拒绝并说明原因。失败原因原样转成
    409 的 detail——尤其 macOS 未授权辅助功能时不能静默。
    """
    setting = get_browser_dock_setting(db)
    if not setting.enabled:
        raise ApplyConflict(DISABLED_MESSAGE)
    manager = get_browser_manager(db)
    with _browser_operation_lock:
        try:
            redock(
                bounds.model_dump(),
                setting.width,
                profile_dir=str(manager.profile_dir),
                browser_path=manager.status().browser_path,
            )
        except DockError as exc:
            raise ApplyConflict(str(exc)) from exc


__all__ = ["DISABLED_MESSAGE", "dock_browser"]
