# SPDX-License-Identifier: Apache-2.0
"""提醒的紧急度 / 倒计时纯函数（#06 拆分）。

这里只做"时刻 → 档位 / 文案"的纯计算，不碰数据库：

- 四档紧急度取值域与排序优先级；
- ``days_until``（结构化倒计时）、``overdue_minutes``（逾期分钟数）；
- 逾期 / 今天 / 明天 / N 天后的展示标签。

``reminder_service`` 再把公开名字再导出，外部调用方（助手工具、投递提醒、测试）
照旧从 ``reminder_service`` 引用，命名空间不破裂。
"""

from __future__ import annotations

from datetime import datetime, timedelta

from ..schemas.reminder import ReminderUrgency
from .reminder_occurrences import as_naive_utc

# ===== 首页紧急度（前后端共用一份取值）=====
# 四档同时是 `ReminderUpcomingOut.urgency` 的取值域：这里标成 `ReminderUrgency`，
# `reminder_urgency()` 的返回值才能直接赋给那个 Literal 字段（否则每个赋值点都要 cast）。
REMINDER_URGENCY_OVERDUE: ReminderUrgency = "overdue"
REMINDER_URGENCY_SOON: ReminderUrgency = "soon"
REMINDER_URGENCY_UPCOMING: ReminderUrgency = "upcoming"
REMINDER_URGENCY_LATER: ReminderUrgency = "later"
REMINDER_URGENCIES = (
    REMINDER_URGENCY_OVERDUE,
    REMINDER_URGENCY_SOON,
    REMINDER_URGENCY_UPCOMING,
    REMINDER_URGENCY_LATER,
)

# 排序优先级：逾期最靠前，其次 24 小时内，再是 3 天内，最后更远。
_URGENCY_RANK = {
    REMINDER_URGENCY_OVERDUE: 0,
    REMINDER_URGENCY_SOON: 1,
    REMINDER_URGENCY_UPCOMING: 2,
    REMINDER_URGENCY_LATER: 3,
}


def _naive_utc(value: datetime) -> datetime:
    """统一成无时区 UTC，避免带时区与无时区比较抛 TypeError。"""
    return as_naive_utc(value)


def reminder_days_until(remind_at: datetime, now: datetime) -> int:
    """结构化倒计时：负数=逾期天数，0=今天，1=明天，``N``=N 天后。

    这是"离开提醒时间还有多久"的**唯一口径**：后端只给这个整数（以及兼容用的中文
    ``due_label``），展示文案由前端按界面语言自己组合——把中文成品串下发给英文界面，
    就会出现"同一行里 Tag 是中文、其余都是英文"的割裂。

    口径必须与历史标签**逐字一致**（``reminder_urgency`` 的中文标签就是照它拼的）：

    - 逾期：``-max(1, (now - remind_at).days)``——刚过 2 小时也算"已逾期 1 天"，
      那个 ``max(1, …)`` 不能丢，否则不足一天会被显示成"今天"。
    - 未逾期：``max(0, (remind_at.date() - now.date()).days)``——按**日历日**差，
      所以"今天稍后"是 0 而不是按小时取整。
    """
    remind_at = _naive_utc(remind_at)
    now = _naive_utc(now)
    if remind_at < now:
        return -max(1, (now - remind_at).days)
    return max(0, (remind_at.date() - now.date()).days)


def reminder_overdue_minutes(remind_at: datetime, now: datetime) -> int:
    """逾期分钟数（未逾期为 0）：与 :func:`reminder_days_until` 用同一个 ``now``。

    ``days_until`` 只知道"差几天"，刚过 10 分钟也会被说成「已逾期 1 天」（#06）。这里给
    出秒级来源，界面才能按 <60 分钟 / <24 小时 / 天 三档说话；两个字段必须由调用方用
    同一个 ``now`` 计算，否则同一行会出现「10 分钟」与「1 天」互斥的两种说法。
    """
    remind_at = _naive_utc(remind_at)
    now = _naive_utc(now)
    if remind_at >= now:
        return 0
    return int((now - remind_at).total_seconds() // 60)


def _due_label(remind_at: datetime, now: datetime) -> str:
    """非逾期提醒的展示标签：今天 / 明天 / N 天后。"""
    days_until = reminder_days_until(remind_at, now)
    if days_until <= 0:
        return "今天"
    if days_until == 1:
        return "明天"
    return f"{days_until} 天后"


def reminder_urgency(remind_at: datetime, now: datetime) -> tuple[ReminderUrgency, str]:
    """计算紧急度与展示标签。**紧急度口径只在这里实现一处**。

    口径：overdue=``remind_at < now``；soon≤24h；upcoming≤3 天；later 更远。
    """
    remind_at = _naive_utc(remind_at)
    now = _naive_utc(now)
    delta = remind_at - now
    if delta < timedelta(0):
        # 天数不在这里再算一遍：``reminder_days_until`` 是唯一口径，取负即逾期天数。
        days = -reminder_days_until(remind_at, now)
        return REMINDER_URGENCY_OVERDUE, f"已逾期 {days} 天"
    label = _due_label(remind_at, now)
    if delta <= timedelta(hours=24):
        return REMINDER_URGENCY_SOON, label
    if delta <= timedelta(days=3):
        return REMINDER_URGENCY_UPCOMING, label
    return REMINDER_URGENCY_LATER, label
