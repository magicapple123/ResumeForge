# SPDX-License-Identifier: Apache-2.0
"""批量匹配的规则预筛：HR 活跃度闸门（Q-36）。

执行顺序（问题清单 Q-36 实施顺序，不得颠倒）：

1. 先解析「最近活跃」字段并给出过滤谓词；
2. 再把闸门挂到预筛层（模型调用之前）；
3. 最后才让模型只处理预筛通过的岗位。

**解析失败默认放行**：读不懂的活跃时间文本（``hr_stale_days`` 返回 ``None``）不参与
过滤——拿缺失值把岗位筛掉，等于把"我们没采到"说成"这条岗位 HR 长期不上线"，与
15A 僵尸雷达同一口径（见 ``services/apply/lifecycle.py``）。

本模块只做纯判断，不读库、不调模型；岗位上的 HR 活跃信号由批量匹配输入层从
``job_seen`` 采样流水里取最新一条带进来。
"""

from __future__ import annotations

import json
import logging
from typing import Any

logger = logging.getLogger(__name__)

#: HR 活跃时间在多少天内算「近期活跃」。出厂默认 30 天；运行时可由同名 KV 设置覆盖，
#: 不要在业务逻辑里另写魔数。
DEFAULT_HR_ACTIVE_DAYS = 30

#: KV 设置键名；阈值读端（``read_hr_active_days``）越界落回出厂默认。
HR_ACTIVE_DAYS_SETTING_KEY = "match_prescreen_hr_active_days"
_MAX_ACTIVE_DAYS = 365


def read_hr_active_days(db: Any) -> int:
    """读取 HR 活跃度预筛阈值（天）；缺失/脏数据回退出厂默认 ``DEFAULT_HR_ACTIVE_DAYS``。

    下限 0 保留（0 天 = 只放行近期刚活跃的岗位，反证用例依赖这个口径），上限 365。
    """
    from ...models.setting import AppSetting

    row = db.get(AppSetting, HR_ACTIVE_DAYS_SETTING_KEY)
    if row is None:
        return DEFAULT_HR_ACTIVE_DAYS
    try:
        value = int(json.loads(row.value))
    except (json.JSONDecodeError, TypeError, ValueError):
        logger.warning("HR 活跃度阈值设置数据损坏，已回退默认值")
        return DEFAULT_HR_ACTIVE_DAYS
    return max(0, min(_MAX_ACTIVE_DAYS, value))


def parse_hr_stale_days(hr_active_time: str, hr_active: str) -> int | None:
    """HR 至少多少天未活跃；判断不了返回 ``None``（不参与过滤）。

    解析口径直接复用 15A 僵尸雷达的 ``hr_stale_days``，两处不许各写一份。
    函数内延迟导入：``apply`` 包初始化链会反向依赖 ``settings_service``，顶层导入会成环。
    """
    from ..apply.lifecycle import hr_stale_days

    return hr_stale_days(hr_active_time or "", hr_active or "")


def passes_hr_prescreen(
    hr_active_time: str,
    hr_active: str,
    max_stale_days: int,
) -> bool:
    """这条岗位是否通过 HR 活跃度预筛。

    - 解析失败（``None``）→ 放行：缺证据不等于不活跃；
    - 解析出的未活跃天数 ≤ 阈值 → 近期活跃，放行；
    - 否则 → 长期未活跃，拦下，不进模型深评。
    """
    stale_days = parse_hr_stale_days(hr_active_time, hr_active)
    if stale_days is None:
        return True
    return stale_days <= max_stale_days


__all__ = [
    "DEFAULT_HR_ACTIVE_DAYS",
    "parse_hr_stale_days",
    "passes_hr_prescreen",
]
