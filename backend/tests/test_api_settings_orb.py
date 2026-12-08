# SPDX-License-Identifier: Apache-2.0
"""「投投悬浮球」设置的契约用例（自 `test_api_settings.py` 拆出）。

拆出来的理由很实际：那个文件本来 500 行，Q9 加了 `selection_enabled` 之后断言变长、
越过了测试文件的行数闸门（`test_file_size_budget` 对测试文件同样计 500 行）。
这些用例只依赖 `client` / `db_session` 两个 conftest 夹具，搬出来不改变任何约束。

**四条口径必须钉住**（老数据兼容是这里唯一会退化的事）：
1. 存量裸 bool 读回时，新字段落默认 `True`，老用户的划词体验与升级前一致；
2. 损坏 JSON / 非法对象不 500，回默认值；
3. 整份返回是**五个字段**（三个开关 + 问助手三项 + 按区域动作表），少一个前端就静默丢开关；
4. 问助手三项与动作表用**同一份整对象**读写：本轮不拆新接口、不新增 KV 键，因此零迁移。
"""

from app.models.setting import AppSetting

#: 出厂「问助手」三项（与 `AskAssistantSetting` 的默认值逐字一致）。
_ASK_DEFAULT = {"target": "floating", "auto_send": False, "suffix": "请帮我分析这段内容："}


def _orb(
    enabled: bool = True,
    tips: bool = True,
    selection: bool = True,
    ask: dict | None = None,
    actions: dict | None = None,
) -> dict:
    """整份响应的期望形状：少一个字段前端就会静默丢开关，所以这里逐字段写全。"""
    return {
        "enabled": enabled,
        "tips_enabled": tips,
        "selection_enabled": selection,
        "ask_assistant": dict(_ASK_DEFAULT) if ask is None else ask,
        "selection_actions": actions,
    }


def test_assistant_orb_setting_defaults_and_roundtrips(client):
    # Q9 起多一个 selection_enabled（划词动作条的独立开关），默认开。
    assert client.get("/api/settings/assistant-orb").json() == _orb()

    response = client.put(
        "/api/settings/assistant-orb",
        json={"enabled": False, "tips_enabled": False, "selection_enabled": False},
    )
    assert response.status_code == 200
    assert response.json() == _orb(enabled=False, tips=False, selection=False)
    assert client.get("/api/settings/assistant-orb").json() == _orb(
        enabled=False, tips=False, selection=False
    )

    response = client.put("/api/settings/assistant-orb", json={"enabled": True})
    assert response.status_code == 200
    # 旧客户端只发 enabled：新字段落默认值，不丢字段、不 500。
    assert response.json() == _orb()


def test_assistant_orb_ask_assistant_and_actions_roundtrip(client):
    """问助手三项与按区域动作表：整对象读写，形状原样保留（零迁移的契约）。"""
    payload = {
        "enabled": True,
        "tips_enabled": True,
        "selection_enabled": True,
        "ask_assistant": {"target": "page", "auto_send": True, "suffix": "Summarize:"},
        "selection_actions": {
            "resume-experience": ["rewrite", "ask-assistant"],
            "job-description": ["jd-match"],
            "clipboard": ["copy"],
            "text": ["explain", "copy", "translate", "reminder"],
        },
    }
    response = client.put("/api/settings/assistant-orb", json=payload)
    assert response.status_code == 200
    assert response.json() == payload
    assert client.get("/api/settings/assistant-orb").json() == payload


def test_assistant_orb_rejects_region_without_actions(client):
    """某个区域一个动作都不留时拒绝保存：那条浮条会只剩区域标签，等于功能失效。"""
    response = client.put(
        "/api/settings/assistant-orb",
        json={"selection_actions": {"text": [], "clipboard": ["copy"]}},
    )
    assert response.status_code == 422


def test_assistant_orb_rejects_unknown_action_id(client):
    """动作 id 是协议值：拼错直接 422，不落一个永远不显示的名字。"""
    response = client.put(
        "/api/settings/assistant-orb",
        json={"selection_actions": {"text": ["copy", "ask-assistence"]}},
    )
    assert response.status_code == 422


def test_assistant_orb_setting_keeps_legacy_bare_boolean_and_corrupt_values(client, db_session):
    """存量三种形态：裸 bool（老格式原样兼容）、损坏 JSON、非法对象——都不 500。"""

    # 老格式：裸 bool。入口开关读同值，标语保持默认开（老用户体验不变）。
    db_session.add(AppSetting(key="assistant_orb_enabled", value="false"))
    db_session.commit()
    assert client.get("/api/settings/assistant-orb").json() == _orb(enabled=False)

    db_session.get(AppSetting, "assistant_orb_enabled").value = '"not-a-boolean"'
    db_session.commit()
    assert client.get("/api/settings/assistant-orb").json() == _orb()

    # 对象形态但字段非法（enabled 不是 bool）：校验不过也回默认，不抛异常。
    db_session.get(AppSetting, "assistant_orb_enabled").value = '{"enabled": "yes"}'
    db_session.commit()
    assert client.get("/api/settings/assistant-orb").json() == _orb()

    # 新格式对象：三个开关都原样读回。
    db_session.get(
        AppSetting, "assistant_orb_enabled"
    ).value = '{"enabled": false, "tips_enabled": false, "selection_enabled": false}'
    db_session.commit()
    assert client.get("/api/settings/assistant-orb").json() == _orb(
        enabled=False, tips=False, selection=False
    )
