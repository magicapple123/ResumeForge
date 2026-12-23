# SPDX-License-Identifier: Apache-2.0
"""设置 KV 与后台调度：默认值、校验、开关关闭时零同步。"""

from __future__ import annotations

import json
from datetime import datetime

import pytest
from app.models.setting import AppSetting
from app.services.mail import scheduler
from app.services.mail.settings import (
    MAIL_SETTINGS_KEY,
    MailSettingsError,
    get_ai_classify_enabled,
    get_assistant_scope,
    get_draft_preferences,
    get_mail_settings,
    save_assistant_scope,
    save_draft_preferences,
    save_mail_settings,
)


def _store_raw_settings(db_session, payload: dict) -> None:
    db_session.add(AppSetting(key=MAIL_SETTINGS_KEY, value=json.dumps(payload)))
    db_session.commit()


def test_defaults_when_no_settings(db_session):
    settings = get_mail_settings(db_session)
    assert settings["sync_interval_minutes"] == 5
    assert settings["auto_sync_enabled"] is True
    assert settings["first_sync_days"] == 90
    assert settings["ai_classify_enabled"] is False
    assert settings["draft_preferences"]["tone"] == ""
    assert get_assistant_scope(db_session) == {
        "enabled": False,
        "scope": "job",
        "account_ids": [],
        "thread_id": None,
    }


def test_save_and_read_settings(db_session):
    saved = save_mail_settings(
        db_session,
        {"sync_interval_minutes": 1, "first_sync_days": 30, "ai_classify_enabled": True},
    )
    assert saved["sync_interval_minutes"] == 1
    assert saved["first_sync_days"] == 30
    assert saved["ai_classify_enabled"] is True
    assert get_ai_classify_enabled(db_session) is True
    assert get_mail_settings(db_session)["updated_at"]


def test_invalid_interval_and_days_rejected(db_session):
    with pytest.raises(MailSettingsError):
        save_mail_settings(db_session, {"sync_interval_minutes": 3})
    with pytest.raises(MailSettingsError):
        save_mail_settings(db_session, {"first_sync_days": 0})


def test_interval_zero_disables_auto_sync(db_session):
    saved = save_mail_settings(db_session, {"sync_interval_minutes": 0})
    assert saved["sync_interval_minutes"] == 0
    assert saved["auto_sync_enabled"] is False


def test_historical_contradictory_record_self_heals_to_enabled(db_session):
    """历史矛盾记录（间隔 15 却存关闭标志）读取时自愈为开启。"""
    _store_raw_settings(db_session, {"sync_interval_minutes": 15, "auto_sync_enabled": False})
    settings = get_mail_settings(db_session)
    assert settings["sync_interval_minutes"] == 15
    assert settings["auto_sync_enabled"] is True


def test_save_positive_interval_without_explicit_flag_enables(db_session):
    saved = save_mail_settings(db_session, {"sync_interval_minutes": 5})
    assert saved["sync_interval_minutes"] == 5
    assert saved["auto_sync_enabled"] is True


def test_save_explicit_false_with_positive_interval_stays_off(db_session):
    saved = save_mail_settings(
        db_session, {"sync_interval_minutes": 5, "auto_sync_enabled": False}
    )
    assert saved["auto_sync_enabled"] is False


def test_explicit_close_record_is_not_self_healed(db_session):
    """显式关闭的记录带标记，读取时不被自愈逻辑重新打开。"""
    _store_raw_settings(
        db_session,
        {"sync_interval_minutes": 15, "auto_sync_enabled": False, "auto_sync_explicit": True},
    )
    settings = get_mail_settings(db_session)
    assert settings["auto_sync_enabled"] is False


def test_wake_scheduler_only_wakes_force_flag_unchanged():
    scheduler.reset_for_tests()
    scheduler._force_next = True
    scheduler.wake_scheduler()
    assert scheduler._wake_event.is_set() is True
    assert scheduler._force_next is True
    scheduler.reset_for_tests()


def test_next_wait_seconds_computed_from_next_due():
    now = datetime(2026, 12, 24, 10, 0, 0)
    enabled = {"auto_sync_enabled": True, "sync_interval_minutes": 15}
    last = datetime(2026, 12, 24, 9, 50, 0)  # 10 分钟前 → 剩余 5 分钟
    assert scheduler._next_wait_seconds(enabled, last, now, check_seconds=300) == 5 * 60
    # 已到期：1 秒兜底。
    past = datetime(2026, 12, 24, 9, 0, 0)
    assert scheduler._next_wait_seconds(enabled, past, now, 300) == 1.0
    # 关闭：退化为固定检查间隔。
    disabled = {"auto_sync_enabled": False, "sync_interval_minutes": 15}
    assert scheduler._next_wait_seconds(disabled, last, now, 300) == 300
    # 没有历史运行：取 min(上限, 间隔)。
    assert scheduler._next_wait_seconds(enabled, None, now, 300) == 300
    # 读设置失败（None）：固定上限兜底。
    assert scheduler._next_wait_seconds(None, None, now, 300) == 300


def test_draft_preferences_saved_and_truncated(db_session):
    prefs = save_draft_preferences(
        db_session,
        {"tone": "正式", "length": "短", "language": "zh-CN", "instruction": "x" * 3000},
    )
    assert prefs["tone"] == "正式"
    assert len(prefs["instruction"]) == 2000
    assert get_draft_preferences(db_session)["language"] == "zh-CN"


def test_assistant_scope_saved_with_validation(db_session):
    saved = save_assistant_scope(
        db_session, {"enabled": True, "scope": "accounts", "account_ids": [2, 2, 1]}
    )
    assert saved["enabled"] is True
    assert saved["scope"] == "accounts"
    assert saved["account_ids"] == [2, 1]
    with pytest.raises(MailSettingsError):
        save_assistant_scope(db_session, {"enabled": True, "scope": "everything"})


def test_scheduler_start_stop_and_status():
    scheduler.reset_for_tests()
    scheduler.start_scheduler(check_seconds=3600)
    try:
        assert scheduler.scheduler_status()["running"] is True
    finally:
        scheduler.stop_scheduler()
    assert scheduler.scheduler_status()["running"] is False


class _SessionProxy:
    """把 `_run_once` 的 session 生命周期与 conftest 的 db_session 隔开。"""

    def __init__(self, session):
        self._session = session

    def __getattr__(self, name):
        return getattr(self._session, name)

    def close(self):
        return None


def test_run_once_skips_when_disabled(db_session, monkeypatch):
    scheduler.reset_for_tests()
    started: list[dict] = []
    monkeypatch.setattr(scheduler, "_session_factory", lambda: _SessionProxy(db_session))
    monkeypatch.setattr(scheduler, "_sync_starter", lambda db: started.append({}) or [])
    save_mail_settings(db_session, {"sync_interval_minutes": 0})
    scheduler._run_once(force=True)
    assert started == []
    assert scheduler.scheduler_status()["last_run_at"] is None


def test_run_once_triggers_sync_when_enabled(db_session, monkeypatch):
    scheduler.reset_for_tests()
    started: list[str] = []
    monkeypatch.setattr(scheduler, "_session_factory", lambda: _SessionProxy(db_session))
    monkeypatch.setattr(scheduler, "_sync_starter", lambda db: started.append("sync") or [11, 12])
    save_mail_settings(db_session, {"sync_interval_minutes": 1})
    scheduler._run_once(force=True)
    assert started == ["sync"]
    status = scheduler.scheduler_status()
    assert status["last_run_at"] is not None
    assert status["last_run_ids"] == [11, 12]


def test_trigger_sync_now_sets_force_flag():
    scheduler.reset_for_tests()
    scheduler.trigger_sync_now()
    assert scheduler._force_next is True
    scheduler.reset_for_tests()


def test_first_run_without_force_syncs_startup_catch_up(db_session, monkeypatch):
    scheduler.reset_for_tests()
    started: list[str] = []
    monkeypatch.setattr(scheduler, "_session_factory", lambda: _SessionProxy(db_session))
    monkeypatch.setattr(scheduler, "_sync_starter", lambda db: started.append("startup") or [1])
    save_mail_settings(db_session, {"sync_interval_minutes": 5})
    # 没有 last_run_at：第一轮（非强制）就是"启动补齐"
    scheduler._run_once(force=False)
    assert started == ["startup"]
    # 间隔内第二轮不重复同步
    scheduler._run_once(force=False)
    assert started == ["startup"]
    # 强制触发忽略间隔
    scheduler._run_once(force=True)
    assert started == ["startup", "startup"]
    scheduler.reset_for_tests()


def test_start_scheduler_wakes_for_startup_catch_up(monkeypatch):
    scheduler.reset_for_tests()
    calls: list[str] = []
    monkeypatch.setattr(scheduler, "_run_once", lambda *, force=False: calls.append("run"))
    scheduler.start_scheduler(check_seconds=3600)
    try:
        import time

        deadline = time.time() + 5
        while time.time() < deadline and not calls:
            time.sleep(0.02)
        assert calls, "start_scheduler 应唤醒线程做一次启动补齐检查"
    finally:
        scheduler.stop_scheduler()
        scheduler.reset_for_tests()


def test_startup_runs_recognition_migration_once_even_when_sync_disabled(db_session, monkeypatch):
    scheduler.reset_for_tests()
    calls: list[int] = []
    from app.services.mail import recognition as recognition_module

    monkeypatch.setattr(
        recognition_module,
        "migrate_recognition_rules",
        lambda session, **kwargs: calls.append(1) or {"changed": 0},
    )
    monkeypatch.setattr(scheduler, "_session_factory", lambda: _SessionProxy(db_session))
    save_mail_settings(db_session, {"sync_interval_minutes": 0})
    scheduler._run_once(force=True)
    scheduler._run_once(force=True)
    assert len(calls) == 1, "识别规则版本迁移只在启动时执行一次（即使自动同步关闭）"
    scheduler.reset_for_tests()
