# SPDX-License-Identifier: Apache-2.0
"""岗位在当前筛选与排序下的名次（深链定位 #38）。

只读派生，**不参与列表分页**：列表页自己按 ``page`` 取一页，而深链只带一个
``job_id``，需要反查"它在第几位、落在第几页"。排序必须与列表**逐字一致**——
两处各写一份 ORDER BY 就会出现"按名次算出的页里没有这条岗位"：同秒导入的平局
更是只有复用 ``job_order_by`` 的 id 兜底才能稳定。
"""

from __future__ import annotations

from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from ...models.job import Job
from .job_queries import filtered_query
from .job_sorting import JobSort, JobSortOrder, job_order_by


class JobPositionOut(BaseModel):
    """名次（1 起）、所在页码（1 起）与当前筛选下的总条数。"""

    position: int
    page: int
    total: int


def locate_job(
    db: Session,
    job_id: int,
    *,
    keyword: str,
    job_type: str,
    status: str,
    favorite: bool | None,
    source_kind: str,
    incomplete_only: bool,
    sort: JobSort,
    order: JobSortOrder | None,
    page_size: int,
) -> JobPositionOut | None:
    """返回 ``job_id`` 在列表里的名次；被筛选排除或不存在时返回 ``None``。

    名次用窗口函数算而不是 ``offset`` 数行：软删/筛选都已在 ``filtered_query`` 里，
    一次排序即可，行数增长不会让深链多打几次查询。
    """
    query = filtered_query(db, keyword, job_type, status, favorite, source_kind, incomplete_only)
    total = query.count()
    if total == 0:
        return None
    ranked = query.with_entities(
        Job.id.label("job_id"),
        func.row_number().over(order_by=list(job_order_by(sort, order))).label("position"),
    ).subquery()
    position = db.query(ranked.c.position).filter(ranked.c.job_id == job_id).scalar()
    if position is None:
        return None
    position = int(position)
    return JobPositionOut(
        position=position,
        page=(position - 1) // page_size + 1,
        total=total,
    )


__all__ = ["JobPositionOut", "locate_job"]
