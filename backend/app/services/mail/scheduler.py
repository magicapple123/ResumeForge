# SPDX-License-Identifier: Apache-2.0
"""邮件后台定时同步（可选、可关闭，默认 300 秒检查一次）。

**不在模块导入时起线程**：只能由应用 lifespan 调用 `start_scheduler()`（主 Agent
负责接入），测试/CLI 也能显式 start/stop。每轮检查都读 `mail_settings`：
自动同步关闭或间隔为 0 时什么都不做，所以用户关掉开关后线程仍在但零网络请求。

启动即补齐：`start_scheduler()` 起线程后立刻唤醒一次，线程第一轮按"上次同步时间
为空 / 已过间隔"立即补一轮（契约要求的"启动时立即补齐"）；此后按周期检查。
`trigger_sync_now()` 则忽略周期判断强制同步一次。
"""

from __future__ import annotations

import logging
import threading
from datetime import datetime, timedelta

from ...models.mail_sync import MAIL_SYNC_TRIGGER_SCHEDULED
from ...models.profile import utcnow
from .settings import get_mail_settings

logger = logging.getLogger(__name__)

DEFAULT_CHECK_SECONDS = 300
_JOIN_TIMEOUT_SECONDS = 5.0

_lock = threading.Lock()
_thread: threading.Thread | None = None
_stop_event = threading.Event()
_wake_event = threading.Event()
_force_next = False
_last_run_at: datetime | None = None
_last_error = ""
_last_run_ids: list[int] = []
#: 识别规则版本迁移每进程只跑一次（启动补齐时执行；测试可 reset）。
_recognition_migrated = False
#: 测试注入点：不改变生产默认值。
_session_factory = None
_sync_starter = None


def _get_session():
    if _session_factory is not None:
        return _session_factory()
    from ... import database as app_database

    return app_database.SessionLocal()


def _start_sync(db) -> list[int]:
    if _sync_starter is not None:
        return list(_sync_starter(db) or [])
    from .sync import start_sync

    return start_sync(db, trigger=MAIL_SYNC_TRIGGER_SCHEDULED, full=False)


def start_scheduler(check_seconds: int | None = None) -> None:
    """启动后台线程（幂等）。重复调用不会起第二个线程。"""
    global _thread
    interval = int(check_seconds or DEFAULT_CHECK_SECONDS)
    interval = max(5, min(interval, 86_400))
    with _lock:
        if _thread is not None and _thread.is_alive():
            return
        _stop_event.clear()
        _wake_event.clear()
        _thread = threading.Thread(
            target=_loop,
            args=(interval,),
            name="resumeforge-mail-sync-scheduler",
            daemon=True,
        )
        _thread.start()
    # 启动即补齐：唤醒一次让第一轮立刻检查"上次同步时间/是否到期"，而不是空等一个周期。
    _wake_event.set()
    logger.info("邮件定时同步已启动 check_seconds=%s", interval)


def stop_scheduler() -> None:
    """停止后台线程并等待退出（幂等）。"""
    global _thread
    _stop_event.set()
    _wake_event.set()
    with _lock:
        thread, _thread = _thread, None
    if thread is not None and thread.is_alive():
        thread.join(timeout=_JOIN_TIMEOUT_SECONDS)
    logger.info("邮件定时同步已停止")


def trigger_sync_now() -> None:
    """请求后台线程立刻同步一次（忽略周期判断；设置页保存后可调用）。"""
    global _force_next
    _force_next = True
    _wake_event.set()


def wake_scheduler() -> None:
    """唤醒后台线程按最新设置重算等待时机（只唤醒、不强制同步）。"""
    _wake_event.set()


def _next_wait_seconds(
    settings: dict | None,
    last_run_at: datetime | None,
    now: datetime,
    check_seconds: float,
) -> float:
    """距下一次到期的等待秒数；关闭/未配置时退化为固定检查间隔。"""
    if settings is None:
        return check_seconds
    enabled = bool(settings.get("auto_sync_enabled"))
    interval_minutes = int(settings.get("sync_interval_minutes") or 0)
    if not enabled or interval_minutes <= 0:
        return check_seconds
    interval_seconds = interval_minutes * 60
    if last_run_at is None:
        return min(check_seconds, interval_seconds)
    remaining = (last_run_at + timedelta(seconds=interval_seconds) - now).total_seconds()
    if remaining <= 0:
        return 1.0
    return min(check_seconds, max(1.0, remaining))


def scheduler_status() -> dict:
    with _lock:
        running = _thread is not None and _thread.is_alive()
    return {
        "running": running,
        "last_run_at": _last_run_at.isoformat(timespec="seconds") if _last_run_at else None,
        "last_run_ids": list(_last_run_ids),
        "last_error": _last_error,
    }


def _loop(check_seconds: int) -> None:
    # 第一轮由 start_scheduler 的初始唤醒触发（启动补齐）；之后每轮按最新设置
    # 算出的 next_due 精确等待（check_seconds 只是等待上限，兜底防卡死）。
    force = False
    while not _stop_event.is_set():
        settings: dict | None = None
        session = None
        try:
            session = _get_session()
            settings = get_mail_settings(session)
        except Exception:  # noqa: BLE001 - 读设置失败不影响调度线程存活
            logger.warning("邮件调度读取设置失败，按默认检查间隔等待", exc_info=True)
        finally:
            if session is not None:
                session.close()
        wait = _next_wait_seconds(settings, _last_run_at, utcnow(), check_seconds)
        _wake_event.wait(wait)
        _wake_event.clear()
        if _stop_event.is_set():
            return
        force = force or _force_next
        _run_once(force=force)
        force = False


def _run_once(*, force: bool = False) -> None:
    global _force_next, _last_run_at, _last_error, _last_run_ids
    _force_next = False
    session = None
    try:
        session = _get_session()
        _migrate_recognition_once(session)
        settings = get_mail_settings(session)
        if (
            not settings.get("auto_sync_enabled")
            or int(settings.get("sync_interval_minutes") or 0) <= 0
        ):
            return
        interval_seconds = int(settings["sync_interval_minutes"]) * 60
        if not force and _last_run_at is not None:
            elapsed = (utcnow() - _last_run_at).total_seconds()
            if elapsed < interval_seconds:
                return
        _last_run_ids = _start_sync(session)
        _last_run_at = utcnow()
        _last_error = ""
        logger.info("邮件定时同步触发 runs=%s", len(_last_run_ids))
    except Exception as exc:  # noqa: BLE001 - 调度线程绝不能因单轮失败退出
        _last_error = " ".join(str(exc).split())[:200]
        logger.warning("邮件定时同步失败", exc_info=True)
    finally:
        if session is not None:
            session.close()


def _migrate_recognition_once(session) -> None:
    """启动时按规则版本号给已有邮件补一次重识别（每进程一次；失败不阻断调度）。"""
    global _recognition_migrated
    if _recognition_migrated:
        return
    _recognition_migrated = True
    try:
        from .recognition import migrate_recognition_rules

        result = migrate_recognition_rules(session)
        if result.get("changed") or result.get("previous_version"):
            logger.info(
                "邮件识别规则版本迁移 previous=%s changed=%s",
                result.get("previous_version"),
                result.get("changed"),
            )
    except Exception:  # noqa: BLE001 - 迁移失败不阻断后续同步/调度
        logger.warning("邮件识别规则版本迁移失败", exc_info=True)


def reset_for_tests() -> None:
    """清空模块级状态（测试用；不负责停线程）。"""
    global _force_next, _last_run_at, _last_error, _last_run_ids, _recognition_migrated
    _recognition_migrated = False
    _force_next = False
    _last_run_at = None
    _last_error = ""
    _last_run_ids = []
    _stop_event.clear()
    _wake_event.clear()


__all__ = [
    "DEFAULT_CHECK_SECONDS",
    "reset_for_tests",
    "scheduler_status",
    "start_scheduler",
    "stop_scheduler",
    "trigger_sync_now",
    "wake_scheduler",
]
