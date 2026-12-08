# SPDX-License-Identifier: Apache-2.0
"""助手回合 / 网申历历球 / 浏览器贴靠的设置端点（清单 #17 #18 #22 #26）。

本次只做**设置读写**：排队 vs 打断、长回答默认展开的行为在前端，#22 / #26 的窗口与
live 会话接线在各自条目。这里钉三件事：

1. 缺键时的默认值（队列 / 收起 / 开 / 开 + 720）；
2. PUT → GET 往返（整对象，不丢字段）；
3. 非法值直接 422（枚举拼错、宽度越界都不静默夹取）。
"""

from __future__ import annotations

import json

from app.models.setting import AppSetting
from app.schemas.setting import AssistantTurnSetting, BrowserDockSetting
from app.services.settings_assistant_turn import (
    ASSISTANT_TURN_KEY,
    BROWSER_DOCK_KEY,
    get_assistant_turn_setting,
    get_browser_dock_setting,
    get_webform_live_orb_enabled,
    save_assistant_turn_setting,
)
from sqlalchemy.orm import Session

# ===== #17 / #18：助手回合 =====


def test_assistant_turn_defaults_to_queue_and_collapsed(client):
    assert client.get("/api/settings/assistant-turn").json() == {
        "mid_turn_mode": "queue",
        "expand_long_replies": False,
    }


def test_assistant_turn_round_trips(client):
    saved = client.put(
        "/api/settings/assistant-turn",
        json={"mid_turn_mode": "interrupt", "expand_long_replies": True},
    )
    assert saved.status_code == 200
    assert saved.json() == {"mid_turn_mode": "interrupt", "expand_long_replies": True}
    assert client.get("/api/settings/assistant-turn").json() == {
        "mid_turn_mode": "interrupt",
        "expand_long_replies": True,
    }

    # 改回默认同样要能整对象写回（不是"只能打开"的单向开关）。
    cleared = client.put(
        "/api/settings/assistant-turn",
        json={"mid_turn_mode": "queue", "expand_long_replies": False},
    )
    assert cleared.json() == {"mid_turn_mode": "queue", "expand_long_replies": False}


def test_assistant_turn_rejects_unknown_mode(client):
    bad = client.put("/api/settings/assistant-turn", json={"mid_turn_mode": "teleport"})
    assert bad.status_code == 422


def test_assistant_turn_corrupt_row_falls_back_to_defaults(db_session: Session):
    db_session.add(AppSetting(key=ASSISTANT_TURN_KEY, value="not-json"))
    db_session.commit()
    assert get_assistant_turn_setting(db_session) == AssistantTurnSetting()

    # 非法枚举同样回默认，而不是让调用方拿到半截值。
    row = db_session.get(AppSetting, ASSISTANT_TURN_KEY)
    assert row is not None
    row.value = json.dumps({"mid_turn_mode": "teleport", "expand_long_replies": True})
    db_session.commit()
    assert get_assistant_turn_setting(db_session) == AssistantTurnSetting()


def test_assistant_turn_partial_put_keeps_other_field_default(db_session: Session):
    # PUT 只带一项时另一项回默认（整对象落库语义）：这是前端必须整份提交的原因。
    save_assistant_turn_setting(
        db_session, AssistantTurnSetting(mid_turn_mode="interrupt", expand_long_replies=False)
    )
    assert get_assistant_turn_setting(db_session).mid_turn_mode == "interrupt"


# ===== #26：网申历历球（只做存储）=====


def test_webform_live_orb_defaults_to_on(client):
    assert client.get("/api/settings/webform-live-orb").json() == {"enabled": True}


def test_webform_live_orb_round_trips(client):
    assert client.put("/api/settings/webform-live-orb", json={"enabled": False}).json() == {
        "enabled": False
    }
    assert client.get("/api/settings/webform-live-orb").json() == {"enabled": False}
    assert client.put("/api/settings/webform-live-orb", json={"enabled": True}).json() == {
        "enabled": True
    }


def test_webform_live_orb_service_reads_persisted_value(client, db_session: Session):
    client.put("/api/settings/webform-live-orb", json={"enabled": False})
    db_session.expire_all()
    assert get_webform_live_orb_enabled(db_session) is False


# ===== #22：浏览器贴靠（只做存储）=====


def test_browser_dock_defaults_to_on_and_720(client):
    assert client.get("/api/settings/browser-dock").json() == {"enabled": True, "width": 720}


def test_browser_dock_round_trips(client):
    saved = client.put("/api/settings/browser-dock", json={"enabled": False, "width": 960})
    assert saved.status_code == 200
    assert saved.json() == {"enabled": False, "width": 960}
    assert client.get("/api/settings/browser-dock").json() == {"enabled": False, "width": 960}


def test_browser_dock_rejects_out_of_range_width(client):
    assert client.put("/api/settings/browser-dock", json={"width": 479}).status_code == 422
    assert client.put("/api/settings/browser-dock", json={"width": 1601}).status_code == 422


def test_browser_dock_corrupt_row_falls_back_to_defaults(db_session: Session):
    db_session.add(AppSetting(key=BROWSER_DOCK_KEY, value=json.dumps({"width": 9999})))
    db_session.commit()
    # 宽度越界（存量为 9999）时回出厂值，而不是把一个"放不下的宽度"交给启动参数。
    assert get_browser_dock_setting(db_session) == BrowserDockSetting()
