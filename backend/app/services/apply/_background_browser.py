# SPDX-License-Identifier: Apache-2.0
"""后台（隐藏）拉起投递浏览器的共享入口（ISSUE-007 C）。

调度器此前在 ``login_keepalive`` 里直接 ``manager.start(background=True)``，绕过手动路径
的端口解析 / 占用检查与 ``_browser_operation_lock``。这里把后台启动收敛到一处，
手动启动（``_site_browser.start_browser``）与自动拉起共用同一套前置检查，避免两个模块
各写一份端口避让与锁。
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from ..browser.browser_manager import BrowserError, BrowserManager
from . import _site_browser
from ._base import ApplyConflict
from ._site_browser import _browser_operation_lock
from .port_resolution import occupied_message, resolve_browser_port


def start_browser_background(
    db: Session, *, manager: BrowserManager | None = None
) -> tuple[BrowserManager, bool]:
    """后台拉起投递浏览器；与手动启动共用端口解析 / 占用检查 / 互斥锁。

    已在运行则直接复用（``started_by_us=False``，调用方绝不关闭）；启动失败转
    :class:`ApplyConflict`，由调用方记录脱敏原因并按需进入退避。
    """
    with _browser_operation_lock:
        # 注入 manager（测试替身/调用方自带实例）时不做端口解析：自动分支会持久化
        # 端口文件到 DATA_DIR，测试里并无真实浏览器要起，不该落盘污染数据目录。
        if manager is None:
            resolution = resolve_browser_port(db)
            if resolution.explicit and resolution.probe.state == "occupied":
                raise ApplyConflict(occupied_message(resolution.port, resolution.probe))
            manager = _site_browser.get_browser_manager(db)
        if manager.is_running():
            return manager, False
        try:
            manager.start(background=True)
        except BrowserError as exc:
            raise ApplyConflict(f"后台启动投递浏览器失败：{exc}") from exc
        return manager, True


__all__ = ["start_browser_background"]
