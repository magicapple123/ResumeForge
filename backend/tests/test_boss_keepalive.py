# SPDX-License-Identifier: Apache-2.0
"""K2 BOSS 保活（T1）：三道闸门 + 后台标签的 CDP 调用次数。

"保活"会真实访问 zhipin.com，所以每一条闸门都必须有单测：浏览器没运行、还没到期、
设置关了——三种情形下的 CDP 调用次数必须分别是 0 / 0 / 0。这不是性能优化，是
"不对用户没同意的事发起网络请求"。
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta
from typing import Any

import pytest
from app.models.setting import AppSetting
from app.services.browser.boss_keepalive import (
    CAPTCHA_BACKOFF,
    MIN_VISIT_INTERVAL,
    RESULT_CAPTCHA,
    RESULT_ERROR,
    RESULT_LOGIN_REQUIRED,
    RESULT_OK,
    RESULT_UNKNOWN,
    BossKeepalive,
    BossKeepaliveState,
    _blocker_script,
    boss_entry_url,
    classify,
    classify_with_reason,
    mark_notice_delivered,
    read_notice,
    read_state,
    visit_once,
    write_enabled,
    write_result,
)
from sqlalchemy.orm import Session

# 保活时钟：``_keepalive`` 注入的 ``clock`` 取**真实的现在**（分钟以下抹掉），不再钉死在
# 2026-11-23 22:30。用例只关心"1 小时前 / 刚好 24 小时 / 3 天退避"这种**相对**关系；
# 一旦基准是过去某个固定日期，随着真实时间往前走，状态就变成"很久没访问"——
# 任何按墙钟跑的过期体检/窗口判断都会改变行为，用例迟早偶发红或必红。
# 保留 naive 语义（产品代码 ``datetime.now()`` / ``fromisoformat`` 都是无时区的本地墙钟），
# **不要**给基准加 tzinfo；写库与断言里的时刻字符串统一从 NOW 推导。
# 同族用例已按同一口径修好：`test_reminder_task_recycle.py` / `test_reminder_delivery.py`
# / `test_reminder_occurrence.py`（后者只在验本机墙钟语义的局部用例里保留钉死时钟）。
NOW = datetime.now().replace(microsecond=0)

#: 共享探针读到的页面状态。通用路径：正文带账号标记（``退出登录``），判定 ``ok``。
SIGNED_IN_PROBE: dict[str, Any] = {
    "href": "https://www.zhipin.com/",
    "ready": True,
    "responseStatus": 200,
    "text": "我的投递\n退出登录",
    "hasPassword": False,
}
#: 真实 BOSS 已登录首页：可见头部用户名标记（隐藏下拉里才有「退出登录」，innerText 不含）。
BOSS_VISIBLE_MARKER_PROBE: dict[str, Any] = {
    "href": "https://www.zhipin.com/",
    "ready": True,
    "responseStatus": 200,
    "text": "消息 简历 黄岑果",
    "hasPassword": False,
    "bossMarker": True,
}
#: 掉登录首页：正文没有账号标记、头部标记也没命中，判定 ``unknown``。
LOGGED_OUT_PROBE: dict[str, Any] = {
    "href": "https://www.zhipin.com/",
    "ready": True,
    "responseStatus": 200,
    "text": "岗位列表 " * 40,
    "hasPassword": False,
    "bossMarker": False,
}
#: 未就绪：探针拿不到地址 / 就绪标记，访问失败记 ``error``。
NOT_READY_PROBE: dict[str, Any] = {"href": "", "ready": False, "text": "Loading"}

BLOCKER_CLEAN: dict[str, bool] = {"captcha": False, "login_required": False}
BLOCKER_LOGIN: dict[str, bool] = {"captcha": False, "login_required": True}
BLOCKER_CAPTCHA: dict[str, bool] = {"captcha": True, "login_required": True}


class FakePage:
    """替身页面：第一次 evaluate 跑共享探针，第二次跑站点拦截可见性脚本。"""

    def __init__(
        self,
        owner: FakeBrowser,
        target_id: str,
        probe_state: Any,
        blocker_state: dict[str, bool],
    ) -> None:
        self.owner = owner
        self.target_id = target_id
        self.probe_state = probe_state
        self.blocker_state = blocker_state

    def evaluate(self, expression: str, *, timeout: float | None = None) -> Any:  # noqa: ARG002
        self.owner.log.append("evaluate")
        if isinstance(self.probe_state, BaseException):
            raise self.probe_state
        # 拦截脚本里有 ``captcha`` 字段；站点标记脚本里有 ``header-username``。
        if "captcha" in expression:
            return json.dumps(self.blocker_state)
        if "header-username" in expression:
            return {"bossMarker": bool(self.probe_state.get("bossMarker"))}
        return self.probe_state

    def close(self) -> None:
        self.owner.log.append("page.close")


class FakeBrowserClient:
    def __init__(self, owner: FakeBrowser) -> None:
        self.owner = owner

    def send(
        self, method: str, params: dict[str, Any] | None = None, *, timeout: float | None = None
    ) -> dict[str, Any]:  # noqa: ARG002
        payload = dict(params or {})
        self.owner.calls.append((method, payload))
        if method == "Target.createTarget":
            if self.owner.create_error is not None:
                raise self.owner.create_error
            return {"targetId": "target-1"}
        return {}

    def close(self) -> None:
        self.owner.log.append("client.close")


class FakeBrowser:
    """投递浏览器替身：只要 ``is_running`` / ``client`` / ``client_for_target``。"""

    def __init__(
        self,
        *,
        running: bool = True,
        probe_state: Any = None,
        blocker_state: dict[str, bool] | None = None,
        create_error: BaseException | None = None,
    ) -> None:
        self.running = running
        self.probe_state = SIGNED_IN_PROBE if probe_state is None else probe_state
        self.blocker_state = blocker_state or BLOCKER_CLEAN
        self.create_error = create_error
        self.calls: list[tuple[str, dict[str, Any]]] = []
        self.log: list[str] = []

    def is_running(self) -> bool:
        return self.running

    def client(self) -> FakeBrowserClient:
        self.log.append("client")
        return FakeBrowserClient(self)

    def client_for_target(self, target_id: str) -> FakePage:
        self.log.append(f"page:{target_id}")
        return FakePage(self, target_id, self.probe_state, self.blocker_state)

    def methods(self) -> list[str]:
        return [method for method, _params in self.calls]


def _keepalive(**overrides: Any) -> BossKeepalive:
    """默认：到期待访问、时间固定、结果写进内存。"""
    written: list[tuple[str, str]] = []

    def _writer(result: str, reason: str = "") -> None:
        written.append((result, reason))

    overrides.setdefault("state_reader", lambda: BossKeepaliveState())
    overrides.setdefault("result_writer", _writer)
    overrides.setdefault("clock", lambda: NOW)
    overrides.setdefault("timeout_seconds", 0.2)
    keepalive = BossKeepalive(**overrides)
    keepalive.written = written  # type: ignore[attr-defined] - 断言用
    return keepalive


# ===== 三道闸门：零调用 =====


def test_browser_not_running_makes_zero_calls():
    browser = FakeBrowser(running=False)
    keepalive = _keepalive()

    result = keepalive.check_once(browser)

    assert result == "not-running"
    assert browser.calls == []  # 一个 CDP 命令都没发
    assert browser.log == []  # 连客户端都没创建


def test_recent_success_skips_the_visit():
    browser = FakeBrowser()
    keepalive = _keepalive(
        state_reader=lambda: BossKeepaliveState(
            last_at=(NOW - timedelta(hours=1)).isoformat(timespec="seconds"),
            last_result=RESULT_OK,
        )
    )

    result = keepalive.check_once(browser)

    assert result == "not-due"
    assert browser.calls == []


def test_disabled_setting_makes_zero_calls():
    browser = FakeBrowser()
    keepalive = _keepalive(state_reader=lambda: BossKeepaliveState(enabled=False))

    result = keepalive.check_once(browser)

    assert result == "disabled"
    assert browser.calls == []
    assert browser.log == []


def test_captcha_backs_off_for_three_days():
    browser = FakeBrowser()
    last = NOW - timedelta(days=1)
    keepalive = _keepalive(
        state_reader=lambda: BossKeepaliveState(
            last_at=last.isoformat(timespec="seconds"), last_result=RESULT_CAPTCHA
        )
    )

    assert keepalive.check_once(browser) == "not-due"
    assert browser.calls == []


# ===== 到点后：后台标签访问一次 =====


def test_due_visit_opens_one_background_tab_and_closes_it():
    browser = FakeBrowser()
    keepalive = _keepalive()

    result = keepalive.check_once(browser)

    assert result == RESULT_OK
    assert browser.methods() == ["Target.createTarget", "Target.closeTarget"]
    _method, params = browser.calls[0]
    assert params["background"] is True  # 不抢焦点、不新开窗口
    assert params["url"] == boss_entry_url()
    assert browser.calls[1][1]["targetId"] == "target-1"
    assert keepalive.written[0][0] == RESULT_OK  # type: ignore[attr-defined]
    assert keepalive.written[0][1]  # type: ignore[attr-defined]  # 原因非空


def test_visit_only_loads_the_homepage():
    """只加载首页、不点任何东西：整段逻辑里不许出现点击 / 填表类命令。"""
    browser = FakeBrowser()

    visit_once(browser, timeout_seconds=0.2)

    assert set(browser.methods()) == {"Target.createTarget", "Target.closeTarget"}
    assert browser.calls[0][1]["url"] == "https://www.zhipin.com/"


def test_logged_out_session_is_recorded_unknown_not_success():
    """掉登录首页（无账号标记）→ ``unknown``，绝不 fail-open 成 ``ok``。"""
    browser = FakeBrowser(probe_state=LOGGED_OUT_PROBE)

    result, reason = visit_once(browser, timeout_seconds=0.2)

    assert result == RESULT_UNKNOWN
    assert result != RESULT_OK
    assert reason  # unknown 也带可读原因


def test_signed_in_session_is_recorded_ok():
    browser = FakeBrowser(probe_state=SIGNED_IN_PROBE)

    assert visit_once(browser, timeout_seconds=0.2)[0] == RESULT_OK


def test_boss_visible_marker_is_recorded_ok():
    """真实 BOSS 首页：innerText 无账号标记，仅可见头部用户名标记 → ``ok``（ISSUE-007 A）。"""
    browser = FakeBrowser(probe_state=BOSS_VISIBLE_MARKER_PROBE)

    result, reason = visit_once(browser, timeout_seconds=0.2)

    assert result == RESULT_OK
    assert reason == "已加载 BOSS 首页并检测到登录态"


def test_hidden_template_is_not_recorded_ok():
    """反证：头部标记不可见（bossMarker=False）时不能凭隐藏模板判 ``ok``。"""
    browser = FakeBrowser(probe_state={**BOSS_VISIBLE_MARKER_PROBE, "bossMarker": False})

    assert visit_once(browser, timeout_seconds=0.2)[0] != RESULT_OK


def test_login_form_visible_means_login_required():
    browser = FakeBrowser(probe_state=SIGNED_IN_PROBE, blocker_state=BLOCKER_LOGIN)

    assert visit_once(browser, timeout_seconds=0.2)[0] == RESULT_LOGIN_REQUIRED


def test_captcha_wins_over_login_form():
    keepalive = _keepalive()
    browser = FakeBrowser(probe_state=SIGNED_IN_PROBE, blocker_state=BLOCKER_CAPTCHA)

    result = keepalive.check_once(browser)

    assert result == RESULT_CAPTCHA
    assert keepalive.written[0][0] == RESULT_CAPTCHA  # type: ignore[attr-defined]


def test_tab_is_closed_even_when_the_probe_fails():
    browser = FakeBrowser(probe_state=RuntimeError("cdp boom"))

    result, reason = visit_once(browser, timeout_seconds=0.2)

    assert result == RESULT_ERROR
    assert reason.startswith("页面脚本异常")
    # 关不掉就是用户窗口里多出一个他没开的页，比"结果没记上"更糟。
    assert "Target.closeTarget" in browser.methods()


def test_unready_page_times_out_into_error():
    browser = FakeBrowser(probe_state=NOT_READY_PROBE)

    result, reason = visit_once(browser, timeout_seconds=0.05)

    assert result == RESULT_ERROR
    assert reason  # error 带可读原因
    assert "Target.closeTarget" in browser.methods()


def test_create_target_failure_is_recorded_as_error():
    browser = FakeBrowser(create_error=RuntimeError("cdp down"))
    keepalive = _keepalive()

    result = keepalive.check_once(browser)

    assert result == RESULT_ERROR
    assert keepalive.written[0][0] == RESULT_ERROR  # type: ignore[attr-defined]
    assert keepalive.written[0][1]  # type: ignore[attr-defined]  # 失败原因落库


# ===== 判定与设置 =====


def test_classify_precedence():
    assert classify({}) == RESULT_ERROR
    assert classify(SIGNED_IN_PROBE) == RESULT_OK
    # 公开页无账号标记 → unknown，不是成功、也不是失败。
    assert classify(LOGGED_OUT_PROBE) == RESULT_UNKNOWN
    # 登录弹窗可见 → login_required（可见性二次确认优先于文本判定）。
    assert classify(LOGGED_OUT_PROBE, blocker=BLOCKER_LOGIN) == RESULT_LOGIN_REQUIRED
    # 验证码优先于登录弹窗。
    assert classify(SIGNED_IN_PROBE, blocker=BLOCKER_CAPTCHA) == RESULT_CAPTCHA


def test_classify_with_reason_returns_readable_reason():
    code, reason = classify_with_reason(BOSS_VISIBLE_MARKER_PROBE)
    assert code == RESULT_OK
    assert reason
    code, reason = classify_with_reason(LOGGED_OUT_PROBE)
    assert code == RESULT_UNKNOWN
    assert reason
    assert classify_with_reason({}) == (RESULT_ERROR, "探针未拿到页面状态")


def test_blocker_script_keeps_visibility_check():
    """Q-23 守卫：拦截判定必须判可见性（``getClientRects().length``），不能退回
    ``querySelector`` 存在性判断——BOSS 登录弹窗模板默认隐藏，存在即命中会误报登录。
    """
    script = _blocker_script()
    assert "getClientRects().length" in script
    # 可见节点判据：先取 getClientRects，再判断长度 > 0；不允许只查元素存在。
    assert "querySelectorAll" in script
    assert "!!node" not in script


def test_unknown_is_not_recorded_as_success():
    """fail-open 守卫：unknown 结果码写库白名单存在，但分类器绝不把判不出映射成 ok。"""
    result = classify(LOGGED_OUT_PROBE)
    assert result == RESULT_UNKNOWN
    assert result not in {RESULT_OK, RESULT_ERROR}


def test_is_due_boundaries():
    fresh = BossKeepaliveState(enabled=True)
    assert fresh.is_due(now=NOW) is True

    exactly_24h = BossKeepaliveState(
        last_at=(NOW - MIN_VISIT_INTERVAL).isoformat(timespec="seconds"), last_result=RESULT_OK
    )
    assert exactly_24h.is_due(now=NOW) is True

    just_under = BossKeepaliveState(
        last_at=(NOW - MIN_VISIT_INTERVAL + timedelta(minutes=1)).isoformat(timespec="seconds"),
        last_result=RESULT_OK,
    )
    assert just_under.is_due(now=NOW) is False

    captcha_window = BossKeepaliveState(
        last_at=(NOW - CAPTCHA_BACKOFF + timedelta(hours=1)).isoformat(timespec="seconds"),
        last_result=RESULT_CAPTCHA,
    )
    assert captcha_window.is_due(now=NOW) is False


def test_disabled_state_is_never_due():
    assert BossKeepaliveState(enabled=False).is_due(now=NOW) is False


def test_unparsable_last_at_is_treated_as_never_visited():
    state = BossKeepaliveState(last_at="not-a-date", last_result=RESULT_OK)

    assert state.is_due(now=NOW) is True


def test_settings_roundtrip_in_the_database(db_session: Session):
    """默认开、从没访问过；写一次结果后读回来是同一份事实。"""
    assert read_state(db_session).enabled is True
    assert read_state(db_session).last_at == ""

    write_result(db_session, RESULT_OK, reason="已加载 BOSS 首页并检测到登录态", now=NOW)
    state = read_state(db_session)
    assert state.last_result == RESULT_OK
    assert state.last_reason == "已加载 BOSS 首页并检测到登录态"
    # 期望值从 NOW 推导（原来是写死的 "2026-11-23T22:30"）：仍是精确到分钟的前缀比对。
    assert state.last_at.startswith(f"{NOW:%Y-%m-%dT%H:%M}")

    write_enabled(db_session, False)
    assert read_state(db_session).enabled is False


def test_unknown_result_value_is_rejected(db_session: Session):
    with pytest.raises(ValueError, match="未知的保活结果"):
        write_result(db_session, "maybe")


def test_notice_is_delivered_only_once(db_session: Session):
    # 首次访问时刻是样例数据，但也从 NOW 推导（原来写死 "2026-11-23T22:30:00"），
    # 免得同一个用例里出现两个互不相干的日期基准；精度仍是秒。
    first_visit_at = NOW.isoformat(timespec="seconds")
    assert read_notice(db_session) == ""
    db_session.add(AppSetting(key="apply.boss_keepalive.notice", value=first_visit_at))
    db_session.commit()

    assert read_notice(db_session) == first_visit_at
    assert mark_notice_delivered(db_session) is True
    assert mark_notice_delivered(db_session) is False


def test_disabled_setting_never_starts_a_thread():
    keepalive = _keepalive(state_reader=lambda: BossKeepaliveState(enabled=False))

    keepalive.on_running(FakeBrowser())

    assert keepalive.running is False
    assert "disabled" in keepalive.events


def test_three_scenarios_call_counts():
    """证据文件 boss-keepalive-calls.txt 用的就是这三个数：0 / 0 / 2。"""
    not_running = FakeBrowser(running=False)
    not_due = FakeBrowser()
    due = FakeBrowser()
    counts = {
        "not-running": (
            _keepalive().check_once(not_running),
            len(not_running.calls),
        ),
        "not-due": (
            _keepalive(
                state_reader=lambda: BossKeepaliveState(
                    last_at=(NOW - timedelta(hours=2)).isoformat(timespec="seconds"),
                    last_result=RESULT_OK,
                )
            ).check_once(not_due),
            len(not_due.calls),
        ),
        "due": (_keepalive().check_once(due), len(due.calls)),
    }

    assert counts["not-running"] == ("not-running", 0)
    assert counts["not-due"] == ("not-due", 0)
    assert counts["due"] == (RESULT_OK, 2)
