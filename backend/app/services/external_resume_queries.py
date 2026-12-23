# SPDX-License-Identifier: Apache-2.0
"""外部简历的只读查询层（#21）：列表过滤 / 服务端排序 / 批量岗位标题与 MIME 查找。

从 `external_resumes` 主服务抽出：主服务负责上传落库、详情 DTO、软删与正文自愈；
这一层只做不写库的读路径，避免主服务继续贴 500 行闸门。对外符号仍由
`external_resumes` 转调导出，既有调用方不用改 import。
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Literal

from sqlalchemy import and_, case, func, or_
from sqlalchemy.orm import Query, Session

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


def _base_query(db: Session) -> Query:
    """列表/组级分页共用的起点：岗位外连接 + 只看未删除的外部简历。

    岗位外连接带 `trash.live_only(Job)`：岗位进了回收站之后它不再贡献标题与公司，
    但名下的简历仍然出现在列表里（`Job.id` 唯一，外连接不会把行乘开）。
    """
    return (
        db.query(ExternalResume)
        .outerjoin(Job, and_(ExternalResume.job_id == Job.id, trash.live_only(Job)))
        .filter(trash.live_only(ExternalResume))
    )


def _apply_filters(
    query: Query,
    *,
    keyword: str = "",
    job_id: int | None = None,
    include_general: bool = False,
) -> Query:
    """岗位 + 关键词过滤（组级分页与按文件分页必须同一口径，否则两种模式数不一样）。"""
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
    return query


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

    按文件分页（``?group=file``，默认）的路径；组级分页见 :func:`list_external_resume_units`。
    """
    query = _apply_filters(_base_query(db), keyword=keyword, job_id=job_id, include_general=include_general)
    total = query.count()
    rows = (
        query.order_by(*_sort_order_by(sort, order))
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    return rows, total


#: 组级分页的顶层键：有关联岗位 → 岗位 id（同岗位的文件合成一条）；没有岗位 → 该文件
#: 自己的 id 取负（负值不会与 ``Job.id`` 的正值相撞，一条独立文件因此自成一条）。
def _unit_key():
    return case((ExternalResume.job_id.is_(None), -ExternalResume.id), else_=ExternalResume.job_id)


@dataclass(frozen=True)
class ExternalResumeUnit:
    """组级分页的一条**顶层条目**：同岗位组或独立文件。

    ``files`` 只含**当前筛选命中**的文件（搜索时组内只展现命中的那几份）；
    ``total_count`` 才是该岗位全部有效文件的份数。
    """

    key: str
    kind: Literal["group", "file"]
    job_id: int | None
    job_title: str
    total_count: int
    matched_count: int
    latest_name: str
    latest_updated_at: datetime | None
    #: 组头岗位公司名（聚合自同岗位的有效 Job 行；回收站岗位不贡献）。
    job_company: str = ""
    #: 组内已收藏份数（**全量口径**，不受 keyword 影响）；独立文件取自身（0 / 1）。
    #: 组头收藏列是只读聚合徽标，靠它画"三态星"，不能从 `files` 里数——`files` 只是
    #: 命中的那几份，搜索时数出来的是"命中的收藏数"，不是"这个岗位收了几份"。
    favorite_count: int = 0
    #: 组内最早上传时间（`min(created_at)`，同为全量口径）；独立文件取自身。
    #: 组头「上传时间」列用它：组内最新时间是「最近更新」列的值，两列不能给同一个数。
    earliest_created_at: datetime | None = None
    files: list[ExternalResume] = field(default_factory=list)


def list_external_resume_units(
    db: Session,
    *,
    keyword: str = "",
    job_id: int | None = None,
    include_general: bool = False,
    page: int = 1,
    page_size: int = 20,
    sort: ExternalResumeSortKey = DEFAULT_EXTERNAL_SORT_KEY,
    order: ExternalResumeSortOrder = DEFAULT_EXTERNAL_SORT_ORDER,
) -> tuple[list[ExternalResumeUnit], int, int]:
    """组级分页（2026-12-04 #2）：先过滤，再按「组 + 独立文件」算顶层总数并分页。

    返回 ``(当页条目, 顶层条目总数, 命中文件总数)``。三个数字**不能互相代用**：
    分页器按顶层条目翻页，界面上的「共 N 份」是命中文件数。

    为什么不是把全部文件发给浏览器分组：那样既拿不到服务端排序的稳定分页，
    也会让一次搜索把上千行塞进内存；这里只在服务端做一次轻量聚合。

    排序口径与组头展示对齐（手册 #2）：时间列用**组内该字段的最新可用值**，
    岗位列用组名（`rf_pinyin`），文件名列用**组头摘要文件名**（即最近更新的那一份）。
    """
    unit = _unit_key()
    filtered = _apply_filters(
        _base_query(db), keyword=keyword, job_id=job_id, include_general=include_general
    )
    # ① 每条顶层条目的聚合：命中份数、组内最新的上传/更新时间、最大字数、组名。
    agg = (
        filtered.with_entities(
            unit.label("unit"),
            func.count(ExternalResume.id).label("matched"),
            func.min(ExternalResume.id).label("min_id"),
            func.max(ExternalResume.created_at).label("max_created"),
            func.max(ExternalResume.updated_at).label("max_updated"),
            func.max(ExternalResume.text_chars).label("max_chars"),
            func.max(func.coalesce(Job.title, "")).label("job_title"),
            func.max(func.coalesce(Job.company, "")).label("job_company"),
        )
        .group_by(unit)
        .subquery()
    )
    # ② 组头摘要文件 = 组内最近更新的那一份（时间相同按 id 倒序，保证稳定）。
    ranked = (
        filtered.with_entities(
            unit.label("unit"),
            ExternalResume.name.label("name"),
            ExternalResume.updated_at.label("updated_at"),
            func.row_number()
            .over(
                partition_by=unit,
                order_by=[ExternalResume.updated_at.desc(), ExternalResume.id.desc()],
            )
            .label("rn"),
        )
        .subquery()
    )
    sort_columns = {
        "name": ranked.c.name.collate("rf_pinyin"),
        "job_title": agg.c.job_title.collate("rf_pinyin"),
        "created_at": agg.c.max_created,
        "updated_at": agg.c.max_updated,
        "text_chars": agg.c.max_chars,
    }
    direction = sort_columns[sort].asc() if order == "asc" else sort_columns[sort].desc()
    tie_break = agg.c.unit.asc() if order == "asc" else agg.c.unit.desc()
    ordered = (
        db.query(
            agg.c.unit,
            agg.c.matched,
            agg.c.min_id,
            agg.c.max_created,
            agg.c.max_updated,
            agg.c.job_title,
            agg.c.job_company,
            ranked.c.name.label("latest_name"),
            ranked.c.updated_at.label("latest_updated_at"),
        )
        .join(ranked, and_(ranked.c.unit == agg.c.unit, ranked.c.rn == 1))
        .order_by(direction, tie_break)
    )
    top_total = ordered.count()
    rows = ordered.offset((page - 1) * page_size).limit(page_size).all()

    # ③ 当页条目下的文件（组：该岗位命中的全部文件；独立文件：它自己）。
    group_ids = [int(row.unit) for row in rows if int(row.unit) > 0]
    single_ids = [int(row.min_id) for row in rows if int(row.unit) <= 0]
    files: list[ExternalResume] = []
    conditions = []
    if group_ids:
        conditions.append(ExternalResume.job_id.in_(group_ids))
    if single_ids:
        conditions.append(ExternalResume.id.in_(single_ids))
    if conditions:
        files = (
            filtered.filter(or_(*conditions))
            .order_by(ExternalResume.updated_at.desc(), ExternalResume.id.desc())
            .all()
        )
    buckets: dict[tuple[str, int], list[ExternalResume]] = {}
    # 岗位的**全量**统计（`job_id -> (份数, 收藏份数, 最早上传时间)`）：不过关键词、不看岗位
    # 筛选——组头「N 份简历」「聚合星标」「上传时间」讲的是"这个岗位一共有几份 / 收了几份 /
    # 最早什么时候传的"，一旦跟着关键词走，搜索时这三个数就会缩水成"本次命中的那一份"。
    # 同时它也是"这个岗位算组还是算独立文件"的判据（≥2 份才出组头）。
    job_stats: dict[int, tuple[int, int, datetime | None]] = {
        int(job_id): (int(count), int(favorites or 0), earliest)
        for job_id, count, favorites, earliest in db.query(
            ExternalResume.job_id,
            func.count(ExternalResume.id),
            # `favorite` 非空布尔：`sum(case(...))` 在 SQLite / PostgreSQL 上都可用。
            func.sum(case((ExternalResume.favorite.is_(True), 1), else_=0)),
            func.min(ExternalResume.created_at),
        )
        .filter(trash.live_only(ExternalResume))
        .group_by(ExternalResume.job_id)
        .all()
        if job_id is not None
    }
    for row in files:
        # 只有真的成组（该岗位 ≥2 份有效文件）才按岗位归堆；单份岗位的文件仍是独立一条。
        # `job_id` 可空（未关联岗位），先归一成 int 再查统计，避免把 `None` 传进 dict。
        job_id_value = int(row.job_id) if row.job_id is not None else 0
        is_group = bool(job_id_value) and int(job_stats.get(job_id_value, (0, 0, None))[0]) >= 2
        bucket: tuple[str, int] = ("group", job_id_value) if is_group else ("file", int(row.id))
        buckets.setdefault(bucket, []).append(row)
    units: list[ExternalResumeUnit] = []
    for row in rows:
        job_pk = int(row.unit) if int(row.unit) > 0 else None
        # 用「已收窄的岗位 id」而不是布尔量：`grouped` 是 bool，类型检查不会据它把
        # `job_pk` 从 `int | None` 收窄成 `int`，下面 `job_stats[job_pk]` 就会被判成错误。
        grouped_job_id = (
            job_pk
            if job_pk is not None and int(job_stats.get(job_pk, (0, 0, None))[0]) >= 2
            else None
        )
        if grouped_job_id is not None:
            key, kind, bucket = f"group:{grouped_job_id}", "group", ("group", grouped_job_id)
        else:
            key, kind, bucket = f"file:{int(row.min_id)}", "file", ("file", int(row.min_id))
        unit_files = buckets.get(bucket, [])
        if grouped_job_id is not None:
            total_count, favorite_count, earliest_created_at = job_stats[grouped_job_id]
        else:
            # 独立文件就是它自己：份数 1、收藏看它自己、上传时间取它自己的。
            own = unit_files[0] if unit_files else None
            total_count = 1
            favorite_count = 1 if own is not None and bool(own.favorite) else 0
            earliest_created_at = own.created_at if own is not None else None
        units.append(
            ExternalResumeUnit(
                key=key,
                kind=kind,
                job_id=job_pk,
                job_title=str(row.job_title or ""),
                job_company=str(row.job_company or ""),
                total_count=total_count,
                matched_count=int(row.matched),
                latest_name=str(row.latest_name or ""),
                latest_updated_at=row.latest_updated_at,
                favorite_count=favorite_count,
                earliest_created_at=earliest_created_at,
                files=unit_files,
            )
        )
    file_total = filtered.count()
    return units, top_total, file_total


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


def job_companies(db: Session, job_ids: list[int]) -> dict[int, str]:
    """批量取关联岗位公司名（口径同 :func:`job_titles`：回收站岗位不贡献公司）。"""
    wanted = [job_id for job_id in set(job_ids) if job_id]
    if not wanted:
        return {}
    rows = db.query(Job.id, Job.company).filter(Job.id.in_(wanted)).filter(trash.live_only(Job)).all()
    return {int(job_id): str(company or "") for job_id, company in rows}


def user_file_mimes(db: Session, file_ids: list[int]) -> dict[int, str]:
    """批量取副本 MIME（列表页一个查询搞定；前端据此决定原件预览形态）。"""
    wanted = [file_id for file_id in set(file_ids) if file_id]
    if not wanted:
        return {}
    rows = db.query(UserFile.id, UserFile.mime).filter(UserFile.id.in_(wanted)).all()
    return {int(file_id): str(mime or "") for file_id, mime in rows}


def user_file_original_names(db: Session, file_ids: list[int]) -> dict[int, str]:
    """批量取上传时的原件名：导出弹窗要预览「原件名」这种文件名（Q5）。"""
    wanted = [file_id for file_id in set(file_ids) if file_id]
    if not wanted:
        return {}
    rows = db.query(UserFile.id, UserFile.original_name).filter(UserFile.id.in_(wanted)).all()
    return {int(file_id): str(name or "") for file_id, name in rows}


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
    "user_file_original_names",
]
