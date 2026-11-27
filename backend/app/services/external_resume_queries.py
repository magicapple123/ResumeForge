# SPDX-License-Identifier: Apache-2.0
"""外部简历的只读查询层（#21）：列表过滤 / 服务端排序 / 批量岗位标题与 MIME 查找。

从 `external_resumes` 主服务抽出：主服务负责上传落库、详情 DTO、软删与正文自愈；
这一层只做不写库的读路径，避免主服务继续贴 500 行闸门。对外符号仍由
`external_resumes` 转调导出，既有调用方不用改 import。
"""

from __future__ import annotations

from typing import Any, Literal

from sqlalchemy import and_, func, or_
from sqlalchemy.orm import Session

from ..models.external_resume import ExternalResume
from ..models.job import Job
from ..models.user_file import UserFile
from . import trash

#: 列表排序：``sort``（字段）+ ``order``（方向）→ ORDER BY 子句。
#
# 口径与内部简历（``resume_read_service.RESUME_SORT_ORDERS``）一致，差别只有方向是独立
# 参数（``?sort=name&order=asc``），所以键是 ``字段_方向`` 的复合名。三条硬约束：
# 1. 每个键都以 ``id`` 收尾且方向一致——同时刻创建的两行跨页时才不重复/漏行；
# 2. 姓名与岗位名走 ``rf_pinyin``（``database.py`` 在每条连接上注册）：BINARY 会把
#    ASCII 名全排在中文前、中文再按码点，用户看到的顺序与"按名字排"无关；
# 3. 岗位名 ``coalesce`` 到空串：外连接后没有岗位的行是 ``NULL``，直接排序时位置取决于
#    ASC/DESC，``coalesce`` 让"没有岗位"与"岗位名为空"归到同一档。
EXTERNAL_RESUME_SORT_ORDERS: dict[str, tuple[Any, ...]] = {
    "name_asc": (ExternalResume.name.collate("rf_pinyin").asc(), ExternalResume.id.asc()),
    "name_desc": (ExternalResume.name.collate("rf_pinyin").desc(), ExternalResume.id.desc()),
    "job_title_asc": (
        func.coalesce(Job.title, "").collate("rf_pinyin").asc(),
        ExternalResume.id.asc(),
    ),
    "job_title_desc": (
        func.coalesce(Job.title, "").collate("rf_pinyin").desc(),
        ExternalResume.id.desc(),
    ),
    "created_at_asc": (ExternalResume.created_at.asc(), ExternalResume.id.asc()),
    "created_at_desc": (ExternalResume.created_at.desc(), ExternalResume.id.desc()),
    "updated_at_asc": (ExternalResume.updated_at.asc(), ExternalResume.id.asc()),
    "updated_at_desc": (ExternalResume.updated_at.desc(), ExternalResume.id.desc()),
    "text_chars_asc": (ExternalResume.text_chars.asc(), ExternalResume.id.asc()),
    "text_chars_desc": (ExternalResume.text_chars.desc(), ExternalResume.id.desc()),
}

#: 可排序字段（与前端列头一一对应；``text_chars`` 没有独立列，只能由 URL 指定）。
#
# ``updated_at``（T28）是「最近更新」列：上传、改名、改正文、恢复版本都会换它，收藏
# **不会**（收藏走 Core UPDATE 抑制 ``onupdate``）。正因为它能排序，"收藏不刷新时间戳"
# 才是一条用户看得见的判据——否则那一行会在用户点完星星后跳到列表最前面（R2）。
ExternalResumeSortKey = Literal["name", "job_title", "created_at", "updated_at", "text_chars"]
#: 排序方向。
ExternalResumeSortOrder = Literal["asc", "desc"]
#: 列表默认排序：最近上传在前（与改造前逐字一致，老调用方不受影响）。
DEFAULT_EXTERNAL_SORT_KEY: ExternalResumeSortKey = "created_at"
DEFAULT_EXTERNAL_SORT_ORDER: ExternalResumeSortOrder = "desc"


def _sort_order_by(sort: ExternalResumeSortKey, order: ExternalResumeSortOrder) -> tuple[Any, ...]:
    """``(sort, order)`` → ORDER BY 子句；未知组合回落到默认（不抛，交给接口层校验）。

    元素是 SQLAlchemy 的排序表达式（`Column.asc()` / `func.coalesce(...).desc()` 等），
    类型标注成 `Any` 而不是 `ColumnElement`：`collate()` 返回的 `Collation` 与
    `UnaryExpression` 在 `order_by()` 的签名里是可接受的，但它们的公共基类并不在
    SQLAlchemy 的公开类型里（这正是 pyright 报 2 处 error 的原因）。
    """
    compound = f"{sort}_{order}"
    return EXTERNAL_RESUME_SORT_ORDERS.get(
        compound,
        EXTERNAL_RESUME_SORT_ORDERS[f"{DEFAULT_EXTERNAL_SORT_KEY}_{DEFAULT_EXTERNAL_SORT_ORDER}"],
    )


def list_external_resumes(
    db: Session,
    *,
    keyword: str = "",
    job_id: int | None = None,
    include_general: bool = False,
    page: int = 1,
    page_size: int = 20,
    sort: ExternalResumeSortKey = DEFAULT_EXTERNAL_SORT_KEY,
    order: ExternalResumeSortOrder = DEFAULT_EXTERNAL_SORT_ORDER,
) -> tuple[list[ExternalResume], int]:
    """Filter before paging; deleted jobs never contribute searchable metadata.

    ``include_general``（T6）：与内部简历 ``GET /api/resumes?include_general=true`` 同
    口径——``job_id == ? OR job_id IS NULL``。"通用"就是没挂任何岗位的那一份
    （``job_id IS NULL``），求职进度选"使用的简历"时候选范围要包含它，否则专门写的
    通用简历会从下拉里消失。岗位被彻底删除导致 ``job_id`` 被 SET NULL 的行会因此
    被当成通用——这是既有口径已知的边界，两处（内部/外部）刻意保持一致。

    ``sort`` / ``order``（T09）：服务端排序，**必须下推 SQL**——列表只取当页
    （默认 20 条），在前端排只能排到当前页，翻页就会看到"排好的顺序又乱了"。
    默认值与改造前逐字一致（``created_at desc, id desc``），既有调用方不用改。
    """
    query = (
        db.query(ExternalResume)
        .outerjoin(Job, and_(ExternalResume.job_id == Job.id, trash.live_only(Job)))
        .filter(trash.live_only(ExternalResume))
    )
    if job_id is not None:
        if include_general:
            query = query.filter(
                or_(ExternalResume.job_id == job_id, ExternalResume.job_id.is_(None))
            )
        else:
            query = query.filter(ExternalResume.job_id == job_id)
    cleaned = (keyword or "").strip()
    if cleaned:
        # Preserve existing LIKE semantics: percent and underscore remain wildcards.
        pattern = f"%{cleaned}%"
        query = query.filter(
            or_(
                ExternalResume.name.like(pattern),
                ExternalResume.text.like(pattern),
                Job.title.like(pattern),
                Job.company.like(pattern),
            )
        )
    total = query.count()
    rows = (
        query.order_by(*_sort_order_by(sort, order))
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    return rows, total


def get_external_resume(db: Session, resume_id: int) -> ExternalResume | None:
    """按 id 取一条未删除的外部简历；已在回收站里的当作不存在（404）。"""
    return trash.get_live(db, ExternalResume, resume_id)


def job_titles(db: Session, job_ids: list[int]) -> dict[int, str]:
    """批量取关联岗位标题（列表页一个查询搞定，避免 N+1）。"""
    wanted = [job_id for job_id in set(job_ids) if job_id]
    if not wanted:
        return {}
    rows = db.query(Job.id, Job.title).filter(Job.id.in_(wanted)).filter(trash.live_only(Job)).all()
    return {int(job_id): str(title or "") for job_id, title in rows}


def user_file_mimes(db: Session, file_ids: list[int]) -> dict[int, str]:
    """批量取副本 MIME（列表页一个查询搞定；前端据此决定原件预览形态）。"""
    wanted = [file_id for file_id in set(file_ids) if file_id]
    if not wanted:
        return {}
    rows = db.query(UserFile.id, UserFile.mime).filter(UserFile.id.in_(wanted)).all()
    return {int(file_id): str(mime or "") for file_id, mime in rows}


__all__ = [
    "DEFAULT_EXTERNAL_SORT_KEY",
    "DEFAULT_EXTERNAL_SORT_ORDER",
    "EXTERNAL_RESUME_SORT_ORDERS",
    "ExternalResumeSortKey",
    "ExternalResumeSortOrder",
    "get_external_resume",
    "job_titles",
    "list_external_resumes",
    "user_file_mimes",
]
