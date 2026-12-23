# SPDX-License-Identifier: Apache-2.0
"""Q10 登录保活调度器：只在"到期 + 自动拉起 + 已入册 + 未在跑 + 不忙"时执行。

单测直接调 ``check_once(db)``，把"调度线程"与"判定逻辑"分开验：

- 未入册（从没保活过）绝不拉起浏览器——这是测试环境与"装了但没用过"的安装不被打扰的闸门；
- 浏览器已在跑交给 K2 hook，避免同一天双重访问；
- 锁被手动保活占用时跳过本轮（不排队、不重试）；
- 线程 start/stop 幂等且不抛异常。
"""

from __future__ import annotations

from datetime import datetime, timedelta

import pytest
from app.services.apply import login_keepalive
from app.services.apply.login_keepalive_scheduler import LoginKeepaliveScheduler
from app.services.browser import boss_keepalive


class FakeManager:
    def __init__(self, *, running: bool = False) -> None:
        self.running = running
        self.start_calls: list[dict] = []

    def is_running(self) -> bool:
        return self.running

    def start(self, url=None, *, background: bool = False) -> None:
        self.start_calls.append({"url": url, "background": background})
        self.running = True

    def stop(self) -> None:
        self.running = False


def _scheduler(manager: FakeManager | None = None):
    calls: list[tuple[object, str]] = []

    def runner(db, trigger: str) -> None:
        calls.append((db, trigger))

    scheduler = LoginKeepaliveScheduler(
        interval_seconds=3600,
        manager_getter=lambda _db: manager or FakeManager(),
        keepalive_runner=runner,
    )
    return scheduler, calls


def _enroll(db, *, hours_ago: float, result: str = "ok") -> None:
    """造一次历史保活：``last_at`` 决定是否到期，也代表"用户用过这个功能"。"""
    boss_keepalive.write_result(db, result, now=datetime.now() - timedelta(hours=hours_ago))


def test_disabled_does_nothing(db_session):
    boss_keepalive.write_enabled(db_session, False)
    scheduler, calls = _scheduler()

    assert scheduler.check_once(db_session) == "disabled"
    assert calls == []


def test_auto_launch_off_does_nothing(db_session):
    _enroll(db_session, hours_ago=48)
    login_keepalive.write_state(db_session, auto_launch=False)
    scheduler, calls = _scheduler()

    assert scheduler.check_once(db_session) == "auto-launch-off"
    assert calls == []


def test_never_used_is_not_enrolled_and_never_launches(db_session):
    scheduler, calls = _scheduler()

    assert scheduler.check_once(db_session) == "not-enrolled"
    assert calls == []


def test_not_due_skips(db_session):
    _enroll(db_session, hours_ago=1)
    scheduler, calls = _scheduler()

    assert scheduler.check_once(db_session) == "not-due"
    assert calls == []


def test_due_launches_with_auto_trigger(db_session):
    _enroll(db_session, hours_ago=48)
    scheduler, calls = _scheduler(FakeManager(running=False))

    assert scheduler.check_once(db_session) == "ran"
    assert calls == [(db_session, "auto")]


def test_running_browser_is_left_to_the_hook(db_session):
    _enroll(db_session, hours_ago=48)
    scheduler, calls = _scheduler(FakeManager(running=True))

    assert scheduler.check_once(db_session) == "browser-running"
    assert calls == []


def test_busy_lock_skips_without_queueing(db_session):
    _enroll(db_session, hours_ago=48)
    scheduler, calls = _scheduler(FakeManager(running=False))
    lock = login_keepalive._LOCK
    assert lock.acquire(blocking=False)
    try:
        assert scheduler.check_once(db_session) == "busy"
    finally:
        lock.release()
    assert calls == []


def test_backoff_skips_until_expired(db_session):
    _enroll(db_session, hours_ago=48)
    # 手动写入一段尚未到期的拉起失败退避。
    login_keepalive._set_launch_backoff(db_session, now=datetime.now())
    scheduler, calls = _scheduler(FakeManager(running=False))

    assert scheduler.check_once(db_session) == "backoff"
    assert calls == []


def test_expired_backoff_does_not_block(db_session):
    _enroll(db_session, hours_ago=48)
    # 直接写入一段已经过期的退避时刻。
    past = (datetime.now() - timedelta(minutes=1)).isoformat(timespec="seconds")
    login_keepalive._write(db_session, login_keepalive.KEY_LAUNCH_BACKOFF_UNTIL, past)
    db_session.commit()
    scheduler, calls = _scheduler(FakeManager(running=False))

    assert scheduler.check_once(db_session) == "ran"
    assert calls == [(db_session, "auto")]


def test_runner_failure_is_swallowed(db_session):
    _enroll(db_session, hours_ago=48)

    def boom(_db, _trigger: str) -> None:
        raise RuntimeError("cdp down")

    scheduler = LoginKeepaliveScheduler(
        interval_seconds=3600,
        manager_getter=lambda _db: FakeManager(running=False),
        keepalive_runner=boom,
    )

    assert scheduler.check_once(db_session) == "error"


def test_thread_start_is_idempotent_and_stop_is_safe():
    def broken_session_factory():
        raise RuntimeError("db closed")

    scheduler = LoginKeepaliveScheduler(
        interval_seconds=3600, session_factory=broken_session_factory
    )
    scheduler.start()
    try:
        assert scheduler.running is True
        scheduler.start()  # 幂等：不会起第二个线程
        assert scheduler.running is True
    finally:
        scheduler.stop()
    assert scheduler.running is False
    scheduler.stop()  # 未启动 / 已停止都能安全再调一次


def test_captcha_backoff_blocks_until_three_days(db_session):
    _enroll(db_session, hours_ago=24, result=boss_keepalive.RESULT_CAPTCHA)
    scheduler, calls = _scheduler(FakeManager(running=False))

    assert scheduler.check_once(db_session) == "not-due"
    assert calls == []


def test_failed_visit_is_still_throttled_24h(db_session):
    _enroll(db_session, hours_ago=12, result=boss_keepalive.RESULT_ERROR)
    scheduler, calls = _scheduler(FakeManager(running=False))

    assert scheduler.check_once(db_session) == "not-due"
    assert calls == []


@pytest.mark.parametrize("hours_ago", [25, 72])
def test_due_after_full_interval(db_session, hours_ago):
    _enroll(db_session, hours_ago=hours_ago)
    scheduler, calls = _scheduler(FakeManager(running=False))

    assert scheduler.check_once(db_session) == "ran"
    assert calls == [(db_session, "auto")]
