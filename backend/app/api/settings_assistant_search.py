# SPDX-License-Identifier: Apache-2.0
"""设置接口：求职助手「一轮回答最多搜索几次」（搜索额度）。

**为什么单独成文件**：``api/settings.py`` 已贴 500 行硬预算（与本文件的挂载方式同一
理由，见 ``register_assistant_data_scope_routes``）。

两条约束：

1. **每轮重读**：读口是 ``assistant_limits.get_max_web_searches``，与编排层判断额度用的
   是同一个函数——不存在"设置页显示 10、执行层还按 5 停"的两套真相；
2. **越界 422**：范围 1–50 由请求模型校验，不做静默夹取（夹取会悄悄改掉用户填的数字）。
"""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_db
from ..schemas.setting import AssistantSearchLimitSetting
from ..services.assistant_limits import get_max_web_searches, save_max_web_searches


def register_assistant_search_routes(router: APIRouter) -> None:
    """把读/写两条路由挂到既有的 ``/api/settings`` router 上。"""

    @router.get("/assistant-search-limit", response_model=AssistantSearchLimitSetting)
    def read_assistant_search_limit(db: Session = Depends(get_db)):
        """当前生效的搜索额度；缺键（升级后首次运行）时是默认 5 次。"""
        return AssistantSearchLimitSetting(max_web_searches=get_max_web_searches(db))

    @router.put("/assistant-search-limit", response_model=AssistantSearchLimitSetting)
    def write_assistant_search_limit(
        payload: AssistantSearchLimitSetting, db: Session = Depends(get_db)
    ):
        """保存搜索额度：下一轮工具循环即生效（不必重启、不必等下一次对话）。"""
        return AssistantSearchLimitSetting(
            max_web_searches=save_max_web_searches(db, payload.max_web_searches)
        )


__all__ = ["register_assistant_search_routes"]
