# SPDX-License-Identifier: Apache-2.0
"""Q10 登录保持服务：状态形状、四个开关、隐藏拉起、历史、凭据天数、409 锁。

三条不可退让的口径：

1. **响应里绝不出现 Cookie / token 值**：只回剩余天数；``value`` 字段连序列化都不该出现。
2. **``started_by_us=False`` 时一个 ``stop`` 都不发**——用户自己开的浏览器不能被误关。
3. **成功 / 需登录 / 验证码 / 失败都写历史**；手动与自动共用非阻塞锁，抢不到就是 409。
"""

from __future__ import annotations

import json
import time
from datetime import datetime, timedelta
from typing import Any

import pytest
from app.services.apply import login_keepalive
from app.services.browser import boss_keepalive
from app.services.browser.browser_inputs import BrowserError

NOW_TS = 1_700_000_000.0


@pytest.fixture(autouse=True)
def _isolate_browser_port_file(tmp_path, monkeypatch):
    """端口解析的自动分支会把避让结果写进 DATA_DIR；测试里改到 tmp_path，别污染仓库 data/。"""
    from app.services.apply import port_resolution

    monkeypatch.setattr(port_resolution.config, "DATA_DIR", tmp_path)


def _cookie(
    name: str,
    *,
    days: float = 5.0,
    domain: str = ".zhipin.com",
    base: float | None = None,
) -> dict[str, Any]:
    anchor = time.time() if base is None else base
    return {
        "name": name,
        "value": "SECRET-VALUE",
        "domain": domain,
        "path": "/",
        "expires": anchor + days * 86400,
        "session": False,
    }


class FakeClient:
    def __init__(self, owner: FakeManager) -> None:
        self.owner = owner

    def send(self, method: str, params: dict[str, Any] | None = None, **_kwargs) -> dict[str, Any]:
        self.owner.calls.append((method, dict(params or {})))
        if method == "Storage.getCookies":
            return {"cookies": list(self.owner.cookies)}
        return {}

    def close(self) -> None:
        self.owner.client_closed += 1


class FakeManager:
    """只要 ``is_running`` / ``start`` / ``stop`` / ``client`` 四个口。"""

    def __init__(
        self,
        *,
        running: bool = False,
        cookies: list[dict[str, Any]] | None = None,
        start_error: BaseException | None = None,
    ) -> None:
        self.running = running
        self.cookies = cookies or []
        self.start_error = start_error
        self.start_calls: list[dict[str, Any]] = []
        self.stop_calls = 0
        self.calls: list[tuple[str, dict[str, Any]]] = []
        self.client_closed = 0

    def is_running(self) -> bool:
        return self.running

    def start(self, url: str | None = None, *, background: bool = False) -> None:
        self.start_calls.append({"url": url, "background": background})
        if self.start_error is not None:
            raise self.start_error
        self.running = True

    def stop(self) -> None:
        self.stop_calls += 1
        self.running = False

    def client(self) -> FakeClient:
        return FakeClient(self)


def _seed_history(db, count: int) -> None:
    for index in range(count):
        login_keepalive._append_history(
            db,
            {
                "at": f"2026-12-01T00:00:{index % 60:02d}",
                "result": "ok",
                "trigger": "auto",
                "duration_ms": index,
                "days_left": 5,
            },
        )


# ===== 状态形状与读写 =====


def test_read_state_defaults(db_session):
    state = login_keepalive.read_state(db_session, manager=FakeManager())

    assert state.cookie.enabled is True
    assert state.cookie.days == 90
    assert state.cookie.first_effective_at == ""
    assert state.boss.enabled is True
    assert state.boss.auto_launch is True
    assert state.boss.last_at == ""
    assert state.boss.last_result == ""
    assert state.boss.due is None
    assert state.boss.browser_running is False
    assert state.boss.credential.days_left is None
    assert state.history == []


def test_write_state_updates_four_switches(db_session):
    state = login_keepalive.write_state(
        db_session,
        cookie_enabled=False,
        cookie_days=30,
        boss_enabled=False,
        auto_launch=False,
    )
    assert (state.cookie.enabled, state.cookie.days) == (False, 30)
    assert (state.boss.enabled, state.boss.auto_launch) == (False, False)

    state = login_keepalive.write_state(
        db_session,
        cookie_enabled=True,
        cookie_days=365,
        boss_enabled=True,
        auto_launch=True,
    )
    assert (state.cookie.enabled, state.cookie.days) == (True, 365)
    assert (state.boss.enabled, state.boss.auto_launch) == (True, True)


def test_write_state_rejects_unknown_days(db_session):
    with pytest.raises(login_keepalive.ApplyServiceError) as excinfo:
        login_keepalive.write_state(db_session, cookie_days=45)
    assert excinfo.value.status_code == 422


def test_due_follows_last_result_and_captcha_backoff(db_session):
    boss_keepalive.write_result(db_session, boss_keepalive.RESULT_OK, now=datetime.now())
    state = login_keepalive.read_state(db_session, manager=FakeManager())
    assert state.boss.due is not None
    expected = datetime.now() + boss_keepalive.MIN_VISIT_INTERVAL
    assert abs(datetime.fromisoformat(state.boss.due) - expected) < timedelta(minutes=1)

    boss_keepalive.write_result(db_session, boss_keepalive.RESULT_CAPTCHA, now=datetime.now())
    state = login_keepalive.read_state(db_session, manager=FakeManager())
    expected = datetime.now() + boss_keepalive.CAPTCHA_BACKOFF
    assert abs(datetime.fromisoformat(state.boss.due) - expected) < timedelta(minutes=1)


# ===== 浏览器：复用 or 隐藏拉起 =====


def test_ensure_browser_reuses_running_instance(db_session):
    manager = FakeManager(running=True)

    active, started_by_us = login_keepalive.ensure_browser_for_keepalive(
        db_session, manager=manager
    )

    assert active is manager
    assert started_by_us is False
    assert manager.start_calls == []


def test_ensure_browser_starts_hidden_when_not_running(db_session):
    manager = FakeManager(running=False)

    _active, started_by_us = login_keepalive.ensure_browser_for_keepalive(
        db_session, manager=manager
    )

    assert started_by_us is True
    assert manager.start_calls == [{"url": None, "background": True}]


def test_ensure_browser_translates_start_failure_to_conflict(db_session):
    manager = FakeManager(start_error=BrowserError("boom"))

    with pytest.raises(login_keepalive.ApplyServiceError) as excinfo:
        login_keepalive.ensure_browser_for_keepalive(db_session, manager=manager)
    assert excinfo.value.status_code == 409


# ===== 立即保活：历史与关闭语义 =====


def _patch_visit(monkeypatch, result: str, reason: str = "测试原因") -> list[Any]:
    calls: list[Any] = []

    def fake_visit(manager: Any) -> tuple[str, str]:
        calls.append(manager)
        return result, reason

    monkeypatch.setattr(boss_keepalive, "visit_once", fake_visit)
    return calls


@pytest.mark.parametrize(
    ("result", "expected"),
    [
        ("ok", "ok"),
        ("login_required", "login_required"),
        ("captcha", "captcha"),
        ("error", "error"),
        ("unknown", "unknown"),
    ],
)
def test_keepalive_now_records_every_result(db_session, monkeypatch, result, expected):
    manager = FakeManager(running=False, cookies=[_cookie("bst", days=5.0)])
    _patch_visit(monkeypatch, result)

    state = login_keepalive.keepalive_now(db_session, trigger="manual", manager=manager)

    assert state.boss.last_result == expected
    assert state.history[0].result == expected
    assert state.history[0].trigger == "manual"
    assert state.history[0].days_left == 5
    assert state.history[0].reason == "测试原因"
    assert state.boss.last_reason == "测试原因"
    assert manager.stop_calls == 1  # 本次亲手拉起的实例，结束后关闭


def test_keepalive_now_never_stops_user_browser(db_session, monkeypatch):
    manager = FakeManager(running=True)
    _patch_visit(monkeypatch, "login_required")

    state = login_keepalive.keepalive_now(db_session, trigger="manual", manager=manager)

    assert manager.stop_calls == 0
    assert state.history[0].result == "login_required"


def test_keepalive_now_refuses_when_boss_disabled(db_session):
    boss_keepalive.write_enabled(db_session, False)

    with pytest.raises(login_keepalive.ApplyServiceError) as excinfo:
        login_keepalive.keepalive_now(db_session, manager=FakeManager(running=True))
    assert excinfo.value.status_code == 409
    assert excinfo.value.detail == "BOSS 保活已关闭，请先开启再立即保活"


def test_keepalive_now_returns_409_when_lock_is_held(db_session):
    manager = FakeManager(running=True)
    lock = login_keepalive._LOCK
    assert lock.acquire(blocking=False)
    try:
        with pytest.raises(login_keepalive.ApplyServiceError) as excinfo:
            login_keepalive.keepalive_now(db_session, manager=manager)
    finally:
        lock.release()

    assert excinfo.value.status_code == 409
    assert excinfo.value.detail == login_keepalive.BUSY_MESSAGE


def test_keepalive_records_start_failure_and_reraises(db_session):
    manager = FakeManager(start_error=BrowserError("no browser"))

    with pytest.raises(login_keepalive.ApplyServiceError) as excinfo:
        login_keepalive.keepalive_now(db_session, trigger="auto", manager=manager)
    assert excinfo.value.status_code == 409

    stored = login_keepalive._read_history(db_session)
    assert stored[-1]["result"] == "error"
    assert stored[-1]["trigger"] == "auto"
    assert stored[-1]["reason"]  # 失败原因落库（脱敏短原因）
    # 自动拉起失败进入退避：调度器在退避期内不再反复拉起。
    assert login_keepalive.launch_backoff_active(db_session) is True


def test_manual_failure_does_not_enter_backoff(db_session):
    manager = FakeManager(start_error=BrowserError("no browser"))

    with pytest.raises(login_keepalive.ApplyServiceError):
        login_keepalive.keepalive_now(db_session, trigger="manual", manager=manager)

    assert login_keepalive.launch_backoff_active(db_session) is False
    stored = login_keepalive._read_history(db_session)
    assert stored[-1]["result"] == "error"
    assert stored[-1]["reason"]


def test_history_is_capped_and_read_returns_latest_twenty(db_session):
    _seed_history(db_session, login_keepalive.MAX_HISTORY + 10)

    stored = login_keepalive._read_history(db_session)
    assert len(stored) == login_keepalive.MAX_HISTORY
    # 旧历史条目缺 reason 字段：归一为 ""，不崩。
    assert stored[-1]["reason"] == ""

    state = login_keepalive.read_state(db_session, manager=FakeManager())
    assert len(state.history) == login_keepalive.RETURN_HISTORY


# ===== 凭据剩余有效期 =====


def test_credential_expiry_days_takes_minimum_and_never_leaks_values():
    cookies = [
        _cookie("bst", days=5.2, base=NOW_TS),
        _cookie("zp_at", days=4.1, base=NOW_TS),
        _cookie("wt2", days=30, base=NOW_TS),
        _cookie("wbg", days=90, base=NOW_TS),
        _cookie("sessionid", days=1, base=NOW_TS),  # 不在四个令牌里，不参与
        _cookie("bst", days=1, domain=".example.com", base=NOW_TS),  # 非 zhipin 域，不参与
    ]
    manager = FakeManager(running=True, cookies=cookies)

    # 4.1 天向上取整 = 5；取的是四个令牌里的最小值，不是 90。
    assert login_keepalive.credential_expiry_days(manager, now=NOW_TS) == 5
    assert "SECRET-VALUE" not in json.dumps(
        login_keepalive.credential_expiry_days(manager, now=NOW_TS)
    )


def test_credential_expiry_days_returns_none_without_boss_cookies():
    manager = FakeManager(running=True, cookies=[_cookie("sessionid", days=30)])
    assert login_keepalive.credential_expiry_days(manager, now=NOW_TS) is None
    assert login_keepalive.credential_expiry_days(FakeManager(running=False)) is None


def test_state_response_never_contains_cookie_values(db_session):
    manager = FakeManager(running=True, cookies=[_cookie("bst", days=3)])
    state = login_keepalive.read_state(db_session, manager=manager)

    payload = state.model_dump_json()
    assert "SECRET-VALUE" not in payload
    assert state.boss.credential.days_left == 3
    assert state.boss.credential.live is True
    assert state.boss.browser_running is True


def test_credential_falls_back_to_last_history_when_browser_closed(db_session):
    _seed_history(db_session, 2)
    state = login_keepalive.read_state(db_session, manager=FakeManager(running=False))

    assert state.boss.credential.days_left == 5
    assert state.boss.credential.live is False
    assert state.boss.credential.as_of == "2026-12-01T00:00:01"


# ===== 保存登录（会话 Cookie 续期）=====


def test_save_cookies_now_promotes_and_closes_own_browser(db_session):
    session_cookie = {
        "name": "sid",
        "value": "SECRET-VALUE",
        "domain": ".zhipin.com",
        "path": "/",
        "expires": -1,
        "session": True,
    }
    manager = FakeManager(running=False, cookies=[session_cookie])

    result = login_keepalive.save_cookies_now(db_session, manager=manager)

    assert manager.start_calls == [{"url": None, "background": True}]
    assert manager.stop_calls == 1
    assert result.scanned == 1
    assert result.promoted == 1
    assert result.names == [".zhipin.com|sid"]
    assert "SECRET-VALUE" not in result.model_dump_json()


def test_save_cookies_now_keeps_user_browser_open(db_session):
    manager = FakeManager(running=True)

    result = login_keepalive.save_cookies_now(db_session, manager=manager)

    assert manager.stop_calls == 0
    assert result.scanned == 0


# ===== HTTP 契约 =====


def _patch_manager(monkeypatch, manager: FakeManager) -> None:
    from app.services.apply import _site_browser

    monkeypatch.setattr(_site_browser, "get_browser_manager", lambda _db: manager)


def test_api_get_and_put(client, db_session):
    body = client.get("/api/apply/login-keepalive").json()
    assert body["cookie"] == {"enabled": True, "days": 90, "first_effective_at": ""}
    assert body["boss"]["auto_launch"] is True
    assert body["history"] == []

    updated = client.put(
        "/api/apply/login-keepalive",
        json={
            "cookie_enabled": False,
            "cookie_days": 30,
            "boss_enabled": False,
            "auto_launch": False,
        },
    )
    assert updated.status_code == 200
    assert updated.json()["cookie"]["days"] == 30
    assert updated.json()["boss"]["enabled"] is False


def test_api_rejects_invalid_days_with_422(client):
    response = client.put("/api/apply/login-keepalive", json={"cookie_days": 45})
    assert response.status_code == 422


def test_api_run_and_save_cookies_use_background_browser(client, monkeypatch):
    manager = FakeManager(running=False, cookies=[_cookie("bst", days=6)])
    _patch_manager(monkeypatch, manager)
    _patch_visit(monkeypatch, "ok")

    run = client.post("/api/apply/login-keepalive/run")
    assert run.status_code == 200
    assert run.json()["boss"]["last_result"] == "ok"
    assert manager.start_calls[0]["background"] is True
    assert manager.stop_calls == 1

    saved = client.post("/api/apply/login-keepalive/save-cookies")
    assert saved.status_code == 200
    assert "SECRET-VALUE" not in saved.text


def test_api_run_returns_409_when_disabled_or_busy(client, monkeypatch):
    _patch_manager(monkeypatch, FakeManager(running=True))
    client.put("/api/apply/login-keepalive", json={"boss_enabled": False})
    disabled = client.post("/api/apply/login-keepalive/run")
    assert disabled.status_code == 409

    client.put("/api/apply/login-keepalive", json={"boss_enabled": True})
    lock = login_keepalive._LOCK
    assert lock.acquire(blocking=False)
    try:
        busy = client.post("/api/apply/login-keepalive/run")
    finally:
        lock.release()
    assert busy.status_code == 409
    assert busy.json()["detail"] == login_keepalive.BUSY_MESSAGE


def test_browser_routes_return_409_during_background_keepalive(client):
    lock = login_keepalive._LOCK
    assert lock.acquire(blocking=False)
    try:
        start = client.post("/api/apply/browser/start")
        opened = client.post("/api/apply/browser/open")
    finally:
        lock.release()

    assert start.status_code == 409
    assert opened.status_code == 409
    assert start.json()["detail"] == login_keepalive.BUSY_MESSAGE
