# SPDX-License-Identifier: Apache-2.0
"""设置接口：助手回合（#17 / #18）、网申历历球（#26）、浏览器贴靠（#22）。

**为什么单独成文件**：``api/settings.py`` 已贴 500 行硬预算（与
``register_assistant_search_routes`` 同一理由），本文件只负责挂三条 GET/PUT 对。

三组端点都是「整对象 PUT」：只带一项会把同对象的另一项打回默认，前端保存时提交
完整对象。本次只做**读写**——排队/打断、折叠默认值、贴靠窗口、悬浮球落地的行为
由各自条目实现，避免在这层夹带行为导致两套真相。
"""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_db
from ..schemas.setting import (
    AssistantTurnSetting,
    BrowserDockSetting,
    WebFormLiveOrbSetting,
)
from ..services.settings_assistant_turn import (
    get_assistant_turn_setting,
    get_browser_dock_setting,
    get_webform_live_orb_setting,
    save_assistant_turn_setting,
    save_browser_dock_setting,
    save_webform_live_orb_enabled,
)


def register_assistant_turn_routes(router: APIRouter) -> None:
    """把三组设置路由挂到既有的 ``/api/settings`` router 上。"""

    @router.get("/assistant-turn", response_model=AssistantTurnSetting)
    def read_assistant_turn(db: Session = Depends(get_db)):
        """助手回合设置：生成中再发一条 = 排队 / 打断，长回答是否默认展开。"""
        return get_assistant_turn_setting(db)

    @router.put("/assistant-turn", response_model=AssistantTurnSetting)
    def write_assistant_turn(payload: AssistantTurnSetting, db: Session = Depends(get_db)):
        """整对象保存：非法枚举由请求模型直接 422，不做静默回落。"""
        return save_assistant_turn_setting(db, payload)

    @router.get("/webform-live-orb", response_model=WebFormLiveOrbSetting)
    def read_webform_live_orb(db: Session = Depends(get_db)):
        """网申历历球总开关（默认开）；#26 的持久化真源就是这一行。"""
        return get_webform_live_orb_setting(db)

    @router.put("/webform-live-orb", response_model=WebFormLiveOrbSetting)
    def write_webform_live_orb(payload: WebFormLiveOrbSetting, db: Session = Depends(get_db)):
        return WebFormLiveOrbSetting(
            enabled=save_webform_live_orb_enabled(db, payload.enabled),
        )

    @router.get("/browser-dock", response_model=BrowserDockSetting)
    def read_browser_dock(db: Session = Depends(get_db)):
        """浏览器贴靠设置（默认开、720px）；#22 启动参数从这里取宽度。"""
        return get_browser_dock_setting(db)

    @router.put("/browser-dock", response_model=BrowserDockSetting)
    def write_browser_dock(payload: BrowserDockSetting, db: Session = Depends(get_db)):
        """宽度越界（<480 / >1600）由模型校验直接 422；不做静默夹取。"""
        return save_browser_dock_setting(db, payload)


__all__ = ["register_assistant_turn_routes"]
