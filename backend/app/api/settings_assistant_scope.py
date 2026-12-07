# SPDX-License-Identifier: Apache-2.0
"""设置接口：求职助手「可读取的数据范围」（10 个范围 + 3 个预设）。

**为什么单独成文件**：``api/settings.py`` 已贴 500 行硬预算（与本文件的挂载方式同一
理由，见 ``register_compaction_setting_routes``）。

三条约束：

1. **每轮重读**：读口是 ``data_scope.get_enabled_scopes``，与工具门禁、系统提示、
   界面上下文用的是同一个函数——不存在"设置页显示关了、执行层还开着"的两套真相；
2. **未知键 422**：请求模型只接受 ``SCOPE_KEYS`` 的子集（见
   ``schemas.setting.AssistantDataScopeSetting``），不做静默纠正；
3. **预设由后端给**：前端不复制一份 9 键集合，避免两边漂移。
"""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_db
from ..schemas.setting import (
    AssistantDataScopeOut,
    AssistantDataScopePresetOut,
    AssistantDataScopeSetting,
)
from ..services.assistant_tools import data_scope


def _payload(scopes: frozenset[str]) -> AssistantDataScopeOut:
    """把范围集合渲染成响应（顺序按 ``SCOPE_KEYS``，前端据此排 9 个开关）。"""
    ordered = [key for key in data_scope.SCOPE_KEYS if key in scopes]
    return AssistantDataScopeOut(
        scopes=ordered,
        preset=data_scope.preset_of(scopes),
        scope_keys=list(data_scope.SCOPE_KEYS),
        presets=[
            AssistantDataScopePresetOut(key=key, scopes=list(members))
            for key, members in data_scope.PRESETS.items()
        ],
    )


def register_assistant_data_scope_routes(router: APIRouter) -> None:
    """把读/写两条路由挂到既有的 ``/api/settings`` router 上。"""

    @router.get("/assistant-data-scope", response_model=AssistantDataScopeOut)
    def read_assistant_data_scope(db: Session = Depends(get_db)):
        """当前开启的范围。缺键（升级后首次运行）= 全部开启，行为与升级前一致。"""
        return _payload(data_scope.get_enabled_scopes(db))

    @router.put("/assistant-data-scope", response_model=AssistantDataScopeOut)
    def write_assistant_data_scope(
        payload: AssistantDataScopeSetting, db: Session = Depends(get_db)
    ):
        """保存范围：**整数组 PUT**（只提交一部分不会"只关掉那一部分"）。

        下一轮工具循环即生效：不用重启、不用等下一次对话。
        """
        return _payload(data_scope.save_enabled_scopes(db, payload.scopes))


__all__ = ["register_assistant_data_scope_routes"]
