# SPDX-License-Identifier: Apache-2.0
"""助手输入区 / 长回答与两个浏览器侧开关的运行时设置（清单 #17 / #18 / #22 / #26）。

**为什么单独成文件**：``services/settings_service.py`` 已贴 500 行硬预算；这三个对象
都是「一行 JSON、零迁移」的小设置，放一起比继续往主文件里塞更清楚。

三组键（都是 ``AppSetting`` 里的一行，读写走同一套"读不到就回注册表出厂值"）：

- ``assistant_turn``：``mid_turn_mode`` + ``expand_long_replies``（#17 / #18）；
- ``webform_live_orb_enabled``：网申历历球总开关（#26 的存储层，默认开）；
- ``browser_dock``：浏览器贴靠开关与宽度（#22 的存储层，默认开、720px）。

本模块**只负责存 / 取**：行为（排队 vs 打断、窗口怎么贴）在各自条目里实现，
避免"设置层顺手改行为"造成的两套真相。
"""

from __future__ import annotations

import json
import logging
from typing import Any

from pydantic import ValidationError
from sqlalchemy.orm import Session

from ..models.setting import AppSetting
from ..schemas.setting import (
    AssistantTurnSetting,
    BrowserDockSetting,
    WebFormLiveOrbSetting,
)
from .settings_defaults import default_for

logger = logging.getLogger(__name__)

ASSISTANT_TURN_KEY = "assistant_turn"
WEBFORM_LIVE_ORB_KEY = "webform_live_orb_enabled"
BROWSER_DOCK_KEY = "browser_dock"


def _read_json(db: Session, key: str) -> Any:
    """读一行 JSON；缺行 / 损坏 / 类型不对统一返回 ``None``（由调用方回出厂值）。"""
    row = db.get(AppSetting, key)
    if row is None:
        return None
    try:
        return json.loads(row.value)
    except (json.JSONDecodeError, TypeError):
        logger.warning("设置项 %s 数据损坏，已回落到默认值", key)
        return None


def _write_json(db: Session, key: str, value: Any) -> None:
    """写一行 JSON（整值覆盖）并提交；不改动同表的其它键。"""
    serialized = json.dumps(value, ensure_ascii=False)
    row = db.get(AppSetting, key)
    if row is None:
        db.add(AppSetting(key=key, value=serialized))
    else:
        row.value = serialized
    db.commit()


# ===== #17 + #18：助手输入区 / 长回答 =====


def get_assistant_turn_setting(db: Session) -> AssistantTurnSetting:
    """读取整份助手回合设置；缺行 / 脏数据 / 非法枚举一律回注册表出厂值。

    ``queue`` 与 ``expand_long_replies=False`` 是出厂值：生成中再发一条默认排队
    （与 Enter 的既有行为一致），长回答默认收起（不让一条回答把列表永久撑高）。
    """
    fallback = AssistantTurnSetting.model_validate(default_for(ASSISTANT_TURN_KEY))
    value = _read_json(db, ASSISTANT_TURN_KEY)
    if not isinstance(value, dict):
        return fallback
    try:
        return AssistantTurnSetting.model_validate(value)
    except ValidationError:
        logger.warning("助手回合设置数据不合法，已回落到默认值")
        return fallback


def save_assistant_turn_setting(db: Session, setting: AssistantTurnSetting) -> AssistantTurnSetting:
    """整对象落库：只写一项会把另一项打回默认（前端同样整份 PUT）。"""
    _write_json(db, ASSISTANT_TURN_KEY, setting.model_dump())
    return setting


# ===== #26：网申历历球总开关（本次只做存储，行为由 #26 接线）=====


def get_webform_live_orb_enabled(db: Session) -> bool:
    """读取网申历历球总开关；缺行 / 脏数据回注册表出厂值（默认**开**）。"""
    fallback = bool(default_for(WEBFORM_LIVE_ORB_KEY))
    value = _read_json(db, WEBFORM_LIVE_ORB_KEY)
    return value if isinstance(value, bool) else fallback


def save_webform_live_orb_enabled(db: Session, enabled: bool) -> bool:
    """持久化网申历历球总开关（裸 bool，与 ``webform_relaxed_mode`` 同型）。"""
    _write_json(db, WEBFORM_LIVE_ORB_KEY, bool(enabled))
    return bool(enabled)


def get_webform_live_orb_setting(db: Session) -> WebFormLiveOrbSetting:
    """端点用的整对象形态（``{"enabled": …}``）。"""
    return WebFormLiveOrbSetting(enabled=get_webform_live_orb_enabled(db))


# ===== #22：浏览器贴靠（本次只做存储，窗口行为由 #22 接线）=====


def get_browser_dock_setting(db: Session) -> BrowserDockSetting:
    """读取贴靠设置；缺行 / 脏数据 / 宽度越界回出厂值（开、720px）。"""
    fallback = BrowserDockSetting.model_validate(default_for(BROWSER_DOCK_KEY))
    value = _read_json(db, BROWSER_DOCK_KEY)
    if not isinstance(value, dict):
        return fallback
    try:
        return BrowserDockSetting.model_validate(value)
    except ValidationError:
        logger.warning("浏览器贴靠设置数据不合法，已回落到默认值")
        return fallback


def save_browser_dock_setting(db: Session, setting: BrowserDockSetting) -> BrowserDockSetting:
    """整对象落库：宽度与开关必须一起写，否则保存宽度会顺手把开关打回默认。"""
    _write_json(db, BROWSER_DOCK_KEY, setting.model_dump())
    return setting


__all__ = [
    "ASSISTANT_TURN_KEY",
    "BROWSER_DOCK_KEY",
    "WEBFORM_LIVE_ORB_KEY",
    "get_assistant_turn_setting",
    "get_browser_dock_setting",
    "get_webform_live_orb_enabled",
    "get_webform_live_orb_setting",
    "save_assistant_turn_setting",
    "save_browser_dock_setting",
    "save_webform_live_orb_enabled",
]
