# SPDX-License-Identifier: Apache-2.0
"""Q10：到期自动拉起**隐藏**投递浏览器做一次 BOSS 保活（仅应用运行时有效）。

## 为什么需要它（K2 不够用）

``boss_keepalive.BossKeepalive`` 是挂在浏览器生命周期上的：**只有投递浏览器已经在跑**
才每 6 小时检查一次。可用户大多数时候不会一直开着浏览器——应用开着、浏览器早关了，
到期也没人保活。这个调度器补的就是这一段：每 6 小时看一次，到期且开关打开时，
**后台拉起**（屏外 + 最小化，不抢焦点）投递浏览器访问一次 BOSS 首页，完成后关闭。

## 四条安全边界

1. **不打扰从没用过的人**：只有存在上一次保活记录（``last_at`` 非空）才自动拉起。
   从未登录/从未保活过的安装（包括测试库）只记一条 ``not-enrolled`` 日志，
   绝不凭空弹出浏览器。
2. **浏览器已在跑就交给 K2 hook**，避免同一天双重访问（那是真正的风险，不是省事）。
3. **与手动动作共用非阻塞锁**：抢不到锁就跳过本轮，不排队、不重试轰炸。
4. **任何异常只记日志**：后台线程死掉不能影响应用；``stop()`` 的 join 有上限，不阻断退出。
"""

from __future__ import annotations

import logging
import threading
from collections.abc import Callable
from datetime import datetime
from typing import Any

from sqlalchemy.orm import Session

from ..browser import boss_keepalive
from . import login_keepalive

logger = logging.getLogger(__name__)

#: 检查频率：与 K2 hook 一致。
CHECK_INTERVAL_SECONDS = 6 * 3600.0
#: 停止线程时 join 的上限；超时只记日志（线程是 daemon，进程退出会收掉）。
_JOIN_SECONDS = 5.0


class LoginKeepaliveScheduler:
    """到期检查线程。``events`` 是给断言/排障用的有序事件表，不参与业务判断。"""

    def __init__(
        self,
        *,
        interval_seconds: float = CHECK_INTERVAL_SECONDS,
        clock: Callable[[], datetime] = datetime.now,
        session_factory: Callable[[], Any] | None = None,
        manager_getter: Callable[[Session], Any] | None = None,
        keepalive_runner: Callable[[Session, str], Any] | None = None,
    ) -> None:
        self._interval = max(1.0, float(interval_seconds))
        self._clock = clock
        self._session_factory = session_factory
        self._manager_getter = manager_getter
        self._keepalive = keepalive_runner
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._lock = threading.Lock()
        self.events: list[str] = []

    @property
    def running(self) -> bool:
        return self._thread is not None and self._thread.is_alive()

    # ===== 生命周期 =====

    def start(self) -> None:
        """幂等启动；**绝不抛异常**（启动失败只记日志，应用照常接收请求）。"""
        try:
            with self._lock:
                if self.running:
                    return
                self._stop.clear()
                self._thread = threading.Thread(
                    target=self._loop, name="rf-login-keepalive", daemon=True
                )
                self._thread.start()
            self._record("thread-started")
        except Exception:  # noqa: BLE001 - 调度器起不来不能阻断应用启动
            logger.warning("启动登录保活调度器失败", exc_info=True)

    def stop(self) -> None:
        """停止并 join（有上限）；**绝不抛异常**，不阻断应用退出。"""
        try:
            self._stop.set()
            thread = self._thread
            if (
                thread is not None
                and thread.is_alive()
                and thread is not threading.current_thread()
            ):
                thread.join(timeout=_JOIN_SECONDS)
            self._thread = None
            self._record("thread-stopped")
        except Exception:  # noqa: BLE001 - 退出路径必须继续清理其它资源
            logger.warning("停止登录保活调度器失败", exc_info=True)

    def _record(self, event: str) -> None:
        with self._lock:
            self.events.append(event)
            del self.events[:-64]

    def _loop(self) -> None:
        # 先查一次再等 6 小时：本地应用常常只开一小会儿，等满一个周期就永远轮不到。
        # 未"入册"（从没保活过）的安装在 check_once 里就被挡掉，不会凭空拉起浏览器。
        while not self._stop.is_set():
            try:
                self.check_once()
            except Exception:  # noqa: BLE001 - 后台线程绝不能因一次异常退出
                logger.warning("登录保活自动检查失败", exc_info=True)
            if self._stop.wait(self._interval):
                break

    # ===== 一次检查 =====

    def check_once(self, db: Session | None = None) -> str:
        """检查一次，返回判定：``disabled`` / ``auto-launch-off`` / ``not-enrolled`` /
        ``not-due`` / ``backoff`` / ``busy`` / ``browser-running`` / ``ran`` / ``error``。"""
        if db is not None:
            return self._check(db)
        factory = self._session_factory or _default_session
        try:
            with factory() as session:
                return self._check(session)
        except Exception:  # noqa: BLE001 - 打不开库只记日志
            logger.warning("登录保活自动检查无法读取设置", exc_info=True)
            return "error"

    def _check(self, db: Session) -> str:
        state = boss_keepalive.read_state(db)
        if not state.enabled:
            return self._done("disabled")
        if not login_keepalive.read_auto_launch(db):
            return self._done("auto-launch-off")
        if not (state.last_at or "").strip():
            # 从没保活过 = 用户没登录过，或还没点过一次「立即保活」。不打扰。
            return self._done("not-enrolled")
        if not state.is_due(now=self._clock()):
            return self._done("not-due")
        if login_keepalive.launch_backoff_active(db, now=self._clock()):
            # 上一次自动拉起失败退避期内：跳过本轮，不反复拉起（ISSUE-007 C）。
            return self._done("backoff")
        if login_keepalive.keepalive_in_progress():
            return self._done("busy")
        getter = self._manager_getter or _default_manager
        if getter(db).is_running():
            # 已经在跑：交给挂在浏览器上的 K2 hook，避免同一天双重访问。
            return self._done("browser-running")
        runner = self._keepalive or _default_keepalive
        try:
            runner(db, "auto")
        except Exception:  # noqa: BLE001 - 保活失败只记录，不影响投递
            logger.info("登录保活自动执行失败", exc_info=True)
            return self._done("error")
        return self._done("ran")

    def _done(self, outcome: str) -> str:
        self._record(outcome)
        logger.info("登录保活自动检查 outcome=%s", outcome)
        return outcome


def _default_session() -> Any:
    from ...database import SessionLocal

    return SessionLocal()


def _default_manager(db: Session) -> Any:
    from ._site_browser import get_browser_manager

    return get_browser_manager(db)


def _default_keepalive(db: Session, trigger: str) -> Any:
    return login_keepalive.keepalive_now(db, trigger=trigger)


_SCHEDULER = LoginKeepaliveScheduler()


def get_scheduler() -> LoginKeepaliveScheduler:
    """进程内单例（证据/排障用；测试可直接构造自己的实例）。"""
    return _SCHEDULER


def start_scheduler() -> None:
    """由 ``application.lifespan`` 调用；失败只记日志。"""
    _SCHEDULER.start()


def stop_scheduler() -> None:
    """由应用退出路径调用；失败只记日志。"""
    _SCHEDULER.stop()


__all__ = [
    "CHECK_INTERVAL_SECONDS",
    "LoginKeepaliveScheduler",
    "get_scheduler",
    "start_scheduler",
    "stop_scheduler",
]
