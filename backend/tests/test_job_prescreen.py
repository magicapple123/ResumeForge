# SPDX-License-Identifier: Apache-2.0
"""Q-36：HR 活跃度预筛谓词（纯函数）与阈值读取。"""

from __future__ import annotations

import json

from app.models.setting import AppSetting
from app.services.job.job_prescreen import (
    DEFAULT_HR_ACTIVE_DAYS,
    HR_ACTIVE_DAYS_SETTING_KEY,
    parse_hr_stale_days,
    passes_hr_prescreen,
    read_hr_active_days,
)


def test_parse_stale_days_reuses_lifecycle_parser():
    assert parse_hr_stale_days("刚刚活跃", "") == 0
    assert parse_hr_stale_days("3日内活跃", "") == 3
    assert parse_hr_stale_days("2周内活跃", "") == 14
    # 读不懂的粒度（「本月活跃」）返回 None，不参与过滤。
    assert parse_hr_stale_days("本月活跃", "") is None


def test_fresh_active_job_passes():
    assert passes_hr_prescreen("今日活跃", "", DEFAULT_HR_ACTIVE_DAYS) is True
    assert passes_hr_prescreen("3日内活跃", "", 30) is True


def test_stale_hr_job_is_blocked():
    # 60 天未活跃 > 30 天阈值 → 拦下，不进模型深评。
    assert passes_hr_prescreen("2个月前活跃", "", 30) is False


def test_unparseable_active_text_is_allowed():
    # 解析失败默认放行：缺证据不等于长期不活跃，不能把岗位全筛掉。
    assert passes_hr_prescreen("本月活跃", "", 30) is True
    assert passes_hr_prescreen("", "", 30) is True


def test_threshold_zero_only_keeps_fresh():
    assert passes_hr_prescreen("今日活跃", "", 0) is True
    assert passes_hr_prescreen("3日内活跃", "", 0) is False


def test_read_hr_active_days_default_and_clamp(db_session):
    # 未设置时回退出厂默认 30 天。
    assert read_hr_active_days(db_session) == DEFAULT_HR_ACTIVE_DAYS == 30

    db_session.add(
        AppSetting(
            key=HR_ACTIVE_DAYS_SETTING_KEY,
            value=json.dumps(0),
        )
    )
    db_session.commit()
    assert read_hr_active_days(db_session) == 0

    db_session.query(AppSetting).filter(AppSetting.key == HR_ACTIVE_DAYS_SETTING_KEY).update(
        {"value": json.dumps(9999)}
    )
    db_session.commit()
    assert read_hr_active_days(db_session) == 365
