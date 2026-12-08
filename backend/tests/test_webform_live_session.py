# SPDX-License-Identifier: Apache-2.0
"""自动填充请求游标与单控件建议判定（规则层）。

从 test_webform_live.py 拆出：autofill 的 ack / 页面跳转重装 / 终态错误三条，
加上 ``suggest_for`` 的单控件判定守门。FakeLiveClient 留在 test_webform_live.py。
"""
import json

import pytest
from app.services.webform import live as live_module
from app.services.webform import live_targets
from app.services.webform.engine import Control
from app.services.webform.live import LiveSession
from app.services.webform.service import suggest_for
from test_webform_live import FakeLiveClient


def test_first_autofill_request_is_acknowledged_and_dispatched_once():
    client = FakeLiveClient()
    requests: list[int] = []

    def evaluate(expression, *, timeout=None):
        if "rf:live-state" in expression:
            return json.dumps(
                {
                    "seq": 0,
                    "control": None,
                    "accept": None,
                    "remember": None,
                    "live_control": {"enabled": True, "seq": 0},
                    "installed": True,
                    "autofill": {"seq": 1},
                }
            )
        return FakeLiveClient.evaluate(client, expression, timeout=timeout)

    client.evaluate = evaluate
    session = LiveSession(client, {"name": "张三"})

    class Worker:
        def request(self, sequence: int) -> bool:
            requests.append(sequence)
            return True

        def close(self) -> None:
            pass

    session._autofill_worker = Worker()
    session._tick()
    session._tick()

    assert requests == [1]
    assert any("rf:autofill-ack" in expression for expression in client.expressions)


def test_autofill_request_is_rearmed_after_page_navigation():
    client = FakeLiveClient()
    requests: list[int] = []
    original_evaluate = client.evaluate

    def evaluate(expression, *, timeout=None):
        if "rf:live-state" in expression:
            payload = json.loads(original_evaluate(expression, timeout=timeout))
            payload["autofill"] = {"seq": 1}
            return json.dumps(payload)
        return original_evaluate(expression, timeout=timeout)

    client.evaluate = evaluate
    session = LiveSession(client, {"name": "张三"})
    session._last_autofill_sequence = 1

    class Worker:
        def request(self, sequence: int) -> bool:
            requests.append(sequence)
            return True

        def close(self) -> None:
            pass

    session._autofill_worker = Worker()
    session._tick()  # 页面刚刷新，先重新注入并清掉上一页的请求游标。
    session._tick()  # 新页面第一次点击使用同样的 seq=1，也必须被派发。

    assert requests == [1]


def test_autofill_failure_is_published_as_terminal_error(monkeypatch):
    client = FakeLiveClient()
    session = LiveSession(client, {"name": "张三"})

    def fail(*_args, **_kwargs):
        raise RuntimeError("读取失败")

    monkeypatch.setattr(live_module, "fill_current_page", fail)
    session._run_autofill(1)

    assert any(
        "rf:autofill-status" in expression
        and '"state": "error"' in expression
        # 页面类失败带自己的稳定码，界面上可以说"刷新重试"。
        and '"reason": "page_unreadable"' in expression
        for expression in client.expressions
    )


def test_autofill_programming_error_is_not_disguised_as_a_page_problem(monkeypatch, caplog):
    """签名漂移 / 属性改名这类**我们自己的**错误，不能报「请刷新页面重试」。

    这次 `fill_current_page` 缺 `filtered_fields` 形参就是这么被埋掉的：TypeError 被
    `except Exception` 接住，用户只看到一句"读取当前页面失败"，照着刷一辈子也不会好。
    """
    client = FakeLiveClient()
    session = LiveSession(client, {"name": "张三"})

    def broken(*_args, **_kwargs):
        raise TypeError("fill_current_page() got an unexpected keyword argument 'filtered_fields'")

    monkeypatch.setattr(live_module, "fill_current_page", broken)
    with caplog.at_level("ERROR", logger="app.services.webform.live"):
        session._run_autofill(1)

    published = [item for item in client.expressions if "rf:autofill-status" in item]
    assert published
    assert '"reason": "internal_error"' in published[-1]
    assert "内部错误" in published[-1]
    assert "读取当前页面失败" not in published[-1]
    # 全栈必须留痕：只留一句 warning 正是这次排查绕远路的原因。
    assert any(record.exc_info for record in caplog.records)


def test_autofill_uses_the_batch_data_loader(monkeypatch):
    client = FakeLiveClient()
    captured: dict[str, object] = {}
    session = LiveSession(
        client,
        {"name": "逐框资料"},
        autofill_data_loader=lambda: {"name": "批量资料"},
    )

    def capture(_client, data, **_kwargs):
        captured["data"] = data

    monkeypatch.setattr(live_module, "fill_current_page", capture)
    session._run_autofill(1)

    assert captured["data"] == {"name": "批量资料"}


# ===== 单控件建议 =====


def test_a_plain_field_gets_a_value():
    suggestion = suggest_for(Control(index=0, type="text", label="姓名"), {"name": "张三"})
    assert suggestion.status == "matched"
    assert suggestion.field_label == "姓名"
    assert suggestion.value == "张三"


def test_ambiguous_name_phone_context_is_not_presented_as_phone():
    control = Control(index=0, type="text", nearby_text="姓名* 手机号* 邮箱*")
    suggestion = suggest_for(
        control,
        {"name": "张三", "phone": "13800000000", "email": "z@example.com"},
    )

    assert suggestion.status == "unmatched"
    assert suggestion.field != "phone"


def test_denylisted_controls_are_blocked_with_the_reason_not_silently_skipped():
    suggestion = suggest_for(Control(index=0, type="text", label="验证码"), {"name": "张三"})
    assert suggestion.status == "blocked"
    assert "验证码" in suggestion.note


@pytest.mark.parametrize("label", ["我已阅读并同意隐私政策", "无实习经历", "接受其他职位调剂"])
def test_consent_and_declaration_controls_are_blocked(label):
    """同意项代勾是替用户做法律意义上的同意；声明项是替他陈述事实。两类都不给「填入」。"""
    control = Control(index=0, type="checkbox", label=label, nearby_text=label)
    suggestion = suggest_for(control, {"name": "张三"})
    assert suggestion.status == "blocked"


def test_a_factual_radio_is_blocked_because_its_value_comes_from_a_click():
    """**事实类的单选也不给「填入」**——「只填不点」（2026-10-05）。

    性别是事实、不是表态，但它的值是**点出来的**；工具只往文本类控件里写值。这条守的是
    判据本身（实时模式的注入脚本压根不会把选择框报进焦点，白名单里没有它们）。

    旧边界是反的：事实类单选照填、只挡表态类。现在按控件类型一刀切，理由见
    ``FormEngine.skip_reason``。
    """
    control = Control(index=0, type="radio", label="男", nearby_text="性别 男 女")
    suggestion = suggest_for(control, {"gender": "男"})
    assert suggestion.status == "blocked"
    assert "点选" in suggestion.note


def test_an_unmatched_choice_control_is_your_call_not_unrecognized():
    """没匹配上的选择框**不是"没认出来"**：目录里没有"勾选值"这种字段，
    「接受其他职位调剂」这类本来就该由用户表态。措辞与批量模式保持一致。"""
    control = Control(
        index=0, type="checkbox", label="接受其他职位调剂", nearby_text="接受其他职位调剂"
    )
    suggestion = suggest_for(control, {"name": "张三"})
    assert suggestion.status == "blocked"
    assert "自己点" in suggestion.note


def test_relative_fields_are_blocked_as_someone_elses_information():
    control = Control(index=0, type="text", nearby_text="请输入您父亲的姓名")
    suggestion = suggest_for(control, {"name": "张三"})
    assert suggestion.status == "blocked"
    assert "别人" in suggestion.note


def test_a_dial_code_box_is_recognized_by_its_own_current_value():
    """区号框只看文本认不出——它的旁文里反而含「手机号码*」，会被建议填完整手机号
    （字节页面上实测到的）。而"框里现在就是个国际区号"是它自己说的，比旁文硬。"""
    control = Control(index=0, type="text", value="+86", nearby_text="+86 +86 手机号码*")
    data = {"phone": "13800000000", "phone_country_code": "+86"}

    suggestion = suggest_for(control, data)

    assert suggestion.field == "phone_country_code"
    assert suggestion.value == "+86"


def test_a_dial_code_box_is_not_guessed_when_the_profile_has_none():
    control = Control(index=0, type="text", value="+86", nearby_text="+86 +86 手机号码*")
    suggestion = suggest_for(control, {"phone": "13800000000"})
    assert suggestion.field != "phone_country_code"


def test_an_unknown_control_is_reported_as_unrecognized():
    suggestion = suggest_for(Control(index=0, type="text", label="某某编号"), {"name": "张三"})
    assert suggestion.status == "unmatched"


def test_a_select_gets_a_blocked_suggestion_not_a_value():
    """下拉框在实时模式下给的是"你自己点"，不是某个选项的 value。

    这条曾经断言"建议里带的是 option 的 value 而不是它的文字"——那是自动填下拉时的
    要求；「只填不点」之后实时模式也不给下拉「填入」按钮了，请求本身就没了。
    """
    from app.services.webform.engine import SelectOption

    control = Control(
        index=0,
        type="select",
        label="学历",
        options=(SelectOption("3", "本科"), SelectOption("4", "硕士")),
    )
    suggestion = suggest_for(control, {"degree": "本科"})
    assert suggestion.status == "blocked"
    assert suggestion.value == ""
    assert "点选" in suggestion.note


# --- [27] 点选类控件不自动弹「不会自动填」卡片 ---------------------------------


def _blocked_panel_of(control: Control) -> list[dict]:
    """只跑 ``_publish_blocked_panel``，把推给页面的面板收下来（不启浏览器）。"""
    session = LiveSession(object(), {"name": "张三"})
    panels: list[dict] = []
    session._publish = panels.append  # type: ignore[method-assign]
    session._publish_blocked_panel(control)
    return panels


@pytest.mark.parametrize(
    "control",
    [
        Control(index=0, type="select", label="证件类型"),
        Control(index=0, type="date", label="入职日期"),
        Control(index=0, type="month", label="毕业年月"),
        Control(index=0, type="text", label="城市", has_popup=True),
    ],
    ids=["select", "date", "month", "has_popup"],
)
def test_plain_pick_controls_do_not_push_a_blocked_card(control):
    """下拉/日期/弹层选择器：用户本来就要自己点，自动弹卡只会挡视线（[27]）。

    闸只加在"自动推"这一层；``skip_reason`` / ``suggest_for`` 不动，所以手动打开
    面板与「不会自动填」清单里这些控件仍然在。
    """
    assert _blocked_panel_of(control) == []


@pytest.mark.parametrize(
    "control",
    [
        Control(index=0, type="password", label="登录密码"),
        Control(index=0, type="text", label="短信验证码"),
        Control(index=0, type="checkbox", label="我已阅读并同意隐私政策"),
    ],
    ids=["password", "captcha", "consent"],
)
def test_controls_that_really_need_the_note_still_get_the_card(control):
    """密码/验证码/同意项仍然要说明"为什么不能替你填"，这条不能一起拦掉。"""
    panels = _blocked_panel_of(control)
    assert len(panels) == 1
    assert panels[0]["field_label"] == "不会自动填"
    assert panels[0]["note"]


# --- [26] 历历球开关：全局记忆 ---------------------------------------------


@pytest.fixture
def orb_store():
    """用一个字典充当"库里那一行"（``AppSetting`` 的替身），把通道接到 live_targets。

    生产里这两个回调由 ``api/webform/live_routes`` 接到 ``settings_assistant_turn``；
    单测不碰数据库也能验"切换是否写了全局、新页面是否继承"。
    """
    store = {"enabled": True}
    live_targets.configure(
        lambda: store["enabled"],
        saver=lambda enabled: store.__setitem__("enabled", bool(enabled)),
    )
    live_targets.reset()
    try:
        yield store
    finally:
        live_targets.configure(None)
        live_targets.reset()


def test_turning_the_orb_off_on_one_page_turns_new_pages_off(orb_store):
    """① 关一页 = 关全局：换页面、新标签拿到的缺省值必须是关。"""
    assert live_targets.set_enabled("page-a", False) is False
    assert orb_store["enabled"] is False  # 这一步就是"同时写全局"
    assert live_targets.is_enabled("page-b") is False


def test_sync_does_not_resurrect_a_closed_page_as_default_on(orb_store):
    """② 页面消失后 sync 只清缓存，不许把它"复活"成默认开。"""
    live_targets.set_enabled("page-a", False)
    live_targets.sync({"page-b"})  # page-a 已被关掉且不再出现
    assert live_targets.is_enabled("page-a") is False
    assert live_targets.snapshot({"page-a"})["page-a"] is False


def test_the_switch_survives_a_restart_including_new_sessions(orb_store):
    """③ 进程重启（内存清空）后仍是关：全局值在库不在字典，新会话也不许写死 True。"""
    live_targets.set_enabled("page-a", False)
    live_targets.reset()
    assert live_targets.is_enabled("page-a") is False
    assert LiveSession(FakeLiveClient(), {"name": "张三"})._enabled is False


def test_session_level_toggle_also_writes_the_global_default(orb_store):
    """会话那一套账（``LiveSession._enabled``）同样要落全局，只改一套会被另一套盖回去。"""
    session = LiveSession(FakeLiveClient(), {"name": "张三"})
    session.set_enabled(False)
    assert orb_store["enabled"] is False
    assert live_targets.is_enabled("page-x") is False


def test_turning_it_back_on_restores_new_pages(orb_store):
    """④ 手动打开后，新页面跟着恢复成开。"""
    live_targets.set_enabled("page-a", False)
    live_targets.set_enabled("page-b", True)
    assert orb_store["enabled"] is True
    assert live_targets.is_enabled("page-c") is True


def test_the_real_setting_row_is_the_source_of_truth(db_session):
    """③ 的实物版：真源是 ``AppSetting`` 那一行，不是任何进程内字典。

    接线形状与 ``api/webform/live_routes`` 一致（每次读/写各开一条一次性会话）。
    收尾恢复出厂值，别把同一进程里后续用例看到的默认值改掉。
    """
    from app.database import SessionLocal
    from app.services.settings_assistant_turn import (
        get_webform_live_orb_enabled,
        save_webform_live_orb_enabled,
    )

    def load() -> bool:
        session = SessionLocal()
        try:
            return get_webform_live_orb_enabled(session)
        finally:
            session.close()

    def save(enabled: bool) -> None:
        session = SessionLocal()
        try:
            save_webform_live_orb_enabled(session, enabled)
        finally:
            session.close()

    live_targets.configure(load, saver=save)
    live_targets.reset()
    try:
        live_targets.set_enabled("page-a", False)
        live_targets.reset()  # 「重启」：内存没了，只剩库里那行
        assert live_targets.is_enabled("page-b") is False
        db_session.expire_all()
        assert get_webform_live_orb_enabled(db_session) is False
    finally:
        save_webform_live_orb_enabled(db_session, True)
        live_targets.configure(None)
        live_targets.reset()
