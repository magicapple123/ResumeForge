# SPDX-License-Identifier: Apache-2.0
"""求职进度概览：漏斗统计汇总、五站代表样本与今日待办（overview / today 端点）。

统计口径复用 ``tracker_query`` 的 ``_filtered_query`` 与 ``summarize``，代表样本与
今日待办是 overview 专有的聚合查询，单拎出来避免查询层膨胀到行预算之外。
"""

from __future__ import annotations

from datetime import date
from typing import Any

from sqlalchemy.orm import Query, Session

from ..models.tracker import (
    STATUS_APPLIED,
    STATUS_ASSESSMENT,
    STATUS_INTERVIEW,
    STATUS_OFFER,
    STATUS_REJECTED,
    STATUS_SCREENING,
    ApplicationTrack,
)
from ..schemas.tracker import TrackSampleOut
from .tracker_query import _blank_last, _filtered_query, summarize

#: 线路图主线五状态（不含 rejected / unknown 两条旁路）。代表样本按这五站各取一条。
MAINLINE_STATUSES: tuple[str, ...] = (
    STATUS_APPLIED,
    STATUS_SCREENING,
    STATUS_ASSESSMENT,
    STATUS_INTERVIEW,
    STATUS_OFFER,
)

#: 今日待办抽屉一页默认条数；上限与 ``/page`` 一致（100）。
TODAY_PAGE_SIZE = 12
TODAY_PREVIEW_LIMIT = 6


def _today_query(
    db: Session,
    *,
    keyword: str,
    job_id: int | None,
    hide_collected_jobs: bool,
    date_value: date,
) -> Query[ApplicationTrack]:
    """今日待办的基础查询：基础范围 + 排除 rejected + 下一步日期等于当天。

    空日期不命中（``==`` 精确匹配，不做前缀/模糊）；**忽略日程的当前 status 筛选**——
    今日待办回答的是"今天有哪些要跟进"，不随阶段筛选收窄。
    """
    base = _filtered_query(
        db,
        keyword=keyword,
        job_id=job_id,
        hide_collected_jobs=hide_collected_jobs,
    )
    return base.filter(
        ApplicationTrack.status != STATUS_REJECTED,
        ApplicationTrack.next_action_date == date_value.isoformat(),
    )


def _ordered_today(query: Query[ApplicationTrack]) -> Query[ApplicationTrack]:
    """今日待办排序：下一步日期升序（空值在后）→ updated_at 降序 → id 降序。"""
    return query.order_by(
        _blank_last(ApplicationTrack.next_action_date),
        ApplicationTrack.next_action_date.asc(),
        ApplicationTrack.updated_at.desc(),
        ApplicationTrack.id.desc(),
    )


def _pick_sample(
    base: Query[ApplicationTrack], status: str, date_value: date
) -> ApplicationTrack | None:
    """一条代表样本（四档选取规则，见 ISSUE-015 §二）：

    1. 先取 ``next_action_date`` 非空且 ≥ 基准日（今天/未来）的第一条；
    2. 否则取 ``next_action_date`` 非空的第一条（历史截止日期）；
    3. 否则取 ``updated_at`` 最新（并列 id 最新）的那条；
    4. 该状态 0 条 → None。

    每档至多一次 LIMIT 1 查询；五站合计常量次查询，不随行数增长。
    """
    status_query = base.filter(ApplicationTrack.status == status)
    deadline = date_value.isoformat()
    future = (
        status_query.filter(
            ApplicationTrack.next_action_date != "",
            ApplicationTrack.next_action_date >= deadline,
        )
        .order_by(
            _blank_last(ApplicationTrack.next_action_date),
            ApplicationTrack.next_action_date.asc(),
            ApplicationTrack.updated_at.desc(),
            ApplicationTrack.id.desc(),
        )
        .first()
    )
    if future is not None:
        return future
    past = (
        status_query.filter(ApplicationTrack.next_action_date != "")
        .order_by(ApplicationTrack.updated_at.desc(), ApplicationTrack.id.desc())
        .first()
    )
    if past is not None:
        return past
    return status_query.order_by(
        ApplicationTrack.updated_at.desc(), ApplicationTrack.id.desc()
    ).first()


def build_overview(
    db: Session,
    *,
    keyword: str = "",
    job_id: int | None = None,
    hide_collected_jobs: bool = False,
    date_value: date | None = None,
) -> dict[str, Any]:
    """概览聚合：基础范围（不带 status）的漏斗统计 + 五站代表样本 + 今日待办预览。

    统计与代表样本都走同一份 ``_filtered_query``（关键词 + 岗位 + 采集开关）；
    ``date_value`` 缺省 ``date.today()``，overview 由端点传入客户端本机日期。
    """
    day = date_value or date.today()
    stats = summarize(
        db,
        keyword=keyword,
        job_id=job_id,
        hide_collected_jobs=hide_collected_jobs,
        date_value=day,
    )
    base = _filtered_query(
        db,
        keyword=keyword,
        job_id=job_id,
        hide_collected_jobs=hide_collected_jobs,
    )
    stage_samples: dict[str, TrackSampleOut | None] = {}
    for status in MAINLINE_STATUSES:
        row = _pick_sample(base, status, day)
        stage_samples[status] = TrackSampleOut.model_validate(row) if row is not None else None
    today_query = _today_query(
        db,
        keyword=keyword,
        job_id=job_id,
        hide_collected_jobs=hide_collected_jobs,
        date_value=day,
    )
    today_count = today_query.count()
    today_rows = _ordered_today(today_query).limit(TODAY_PREVIEW_LIMIT).all()
    return {
        **stats,
        "stage_samples": stage_samples,
        "today_count": today_count,
        "today_items": [TrackSampleOut.model_validate(row) for row in today_rows],
    }


def list_today(
    db: Session,
    *,
    keyword: str = "",
    job_id: int | None = None,
    hide_collected_jobs: bool = False,
    date_value: date | None = None,
    page: int = 1,
    page_size: int = TODAY_PAGE_SIZE,
) -> tuple[list[ApplicationTrack], int]:
    """今日待办分页（抽屉全量列表）：口径与 overview 的 ``today_items`` 同源。"""
    day = date_value or date.today()
    today_query = _today_query(
        db,
        keyword=keyword,
        job_id=job_id,
        hide_collected_jobs=hide_collected_jobs,
        date_value=day,
    )
    total = today_query.count()
    rows = _ordered_today(today_query).offset((page - 1) * page_size).limit(page_size).all()
    return rows, total


__all__ = [
    "MAINLINE_STATUSES",
    "TODAY_PAGE_SIZE",
    "TODAY_PREVIEW_LIMIT",
    "build_overview",
    "list_today",
]
