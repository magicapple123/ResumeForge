# SPDX-License-Identifier: Apache-2.0
"""简历的只读查询：列表分页 / 全选 id / 按 id 批量取存活记录 / 详情视图。

从 api/resumes/crud_routes.py 与 api/resumes/batch_export_routes.py 搬来（读路径
第三批）：筛选条件、排序键与"缺一个就整体拒绝"的取数口径是简历域的主读路径，
路由只该做参数校验、错误映射与响应模型声明——查询构造与视图组装收在这里。

**RF-03b**：``resume_detail`` 是 ``GET /api/resumes/{id}`` 与助手动作 ``get_resume``
共用的详情读路径。动作层按守卫不许 import ``app.api``，所以"存在性判定 + 详情序列化 +
本次使用追溯"这一组编排必须住在服务层，否则只能被复制一份。
"""

from __future__ import annotations

from typing import Literal

from sqlalchemy import String, cast, func, or_
from sqlalchemy.orm import Query, Session

from ...models.resume import ResumeRecord, saved_only
from ...models.tracker import ApplicationTrack
from ...schemas.common import Page
from ...schemas.resume import ResumeBrief, ResumeCompanyOption, ResumeOut
from .. import trash
from .profile_usage import profile_usage_for_resume
from .resume_out import build_resume_out

#: 详情端点与分页报告的 404 文案（两个端点是同一句话，改一处必须改另一处）。
RESUME_NOT_FOUND_DETAIL = "简历记录不存在或已被删除"

#: LIKE 的转义符。SQLite（以及当前唯一的生产库）默认没有 ESCAPE 子句，
#: 必须显式写 ``ESCAPE '\'`` 才会把 ``\%`` / ``\_`` 当成字面量。
LIKE_ESCAPE_CHAR = "\\"


def escape_like(value: str) -> str:
    """把用户输入里的 LIKE 通配符转义成字面量（T08）。

    不做这一步，搜「100%」等于搜「100 后面任意」——``%`` 与 ``_`` 是 LIKE 的通配符，
    「a_b」会命中「axb」。顺序要紧：**先**转义反斜杠本身，否则后面插入的 ``\\%``
    会被再转义一次，变成"字面反斜杠 + 通配符"。

    与原 ``f"%{keyword}%"`` 的可观察差异仅限于"值里含 ``%`` / ``_`` / ``\\``"的搜索，
    其余搜索的匹配集合逐字不变。
    """
    return (
        value.replace(LIKE_ESCAPE_CHAR, LIKE_ESCAPE_CHAR * 2)
        .replace("%", f"{LIKE_ESCAPE_CHAR}%")
        .replace("_", f"{LIKE_ESCAPE_CHAR}_")
    )


class ResumeNotFound(LookupError):
    """简历不存在或已在回收站里。

    服务层只表达"没有这一行"，``404`` 是接口层契约：路由 handler 与
    ActionSpec.run 各自把同一个异常翻成同一句 ``HTTPException``（翻译点各一处，
    不属于重复实现）。
    """


#: 列表排序的取值 → ORDER BY（从 crud_routes 原样搬入）。
#
# 默认「最近修改」：用户更常找"我刚改过的那份"，而不是"最久以前生成的那份"。
# ``coalesce`` 兜住 0047 之前的旧行（updated_at 为空时用创建时间），迁移失败或
# 历史库残留也不会把它们排到最后。
#
# T2：每个键都配一个反向键（列头三态排序需要"再点一次反向"）。两条硬约束：
# 1. 反向键的主排序与二级排序**方向全反**，但 collation 不变（拼音仍是拼音）；
# 2. 每个键都以 ``id`` 收尾，且方向与主排序一致——同一时刻创建的记录跨页时
#    才不会重复/漏行（分页稳定性）。company_*/job_title_* 原本没有末位 tie-breaker，
#    这次一并补上（纯增强，主排序口径未变）。
RESUME_SORT_ORDERS = {
    "updated_desc": (
        func.coalesce(ResumeRecord.updated_at, ResumeRecord.created_at).desc(),
        ResumeRecord.id.desc(),
    ),
    "updated_asc": (
        func.coalesce(ResumeRecord.updated_at, ResumeRecord.created_at).asc(),
        ResumeRecord.id.asc(),
    ),
    "created_desc": (ResumeRecord.created_at.desc(), ResumeRecord.id.desc()),
    "created_asc": (ResumeRecord.created_at.asc(), ResumeRecord.id.asc()),
    # 按标题排序时先按公司/岗位归类更有意义。中文按**拼音**、英文按字母、数字按大小
    # （``rf_pinyin``，见 services/text_sort.py）：SQLite 默认的 BINARY collation 会把
    # 所有 ASCII 标题排在中文之前，于是「UI 设计师」永远第一（2026-10 用户反馈）。
    "title_asc": (ResumeRecord.title.collate("rf_pinyin").asc(), ResumeRecord.id.asc()),
    "title_desc": (ResumeRecord.title.collate("rf_pinyin").desc(), ResumeRecord.id.desc()),
    "company_asc": (
        ResumeRecord.company.collate("rf_pinyin").asc(),
        ResumeRecord.title.collate("rf_pinyin").asc(),
        ResumeRecord.id.asc(),
    ),
    "company_desc": (
        ResumeRecord.company.collate("rf_pinyin").desc(),
        ResumeRecord.title.collate("rf_pinyin").desc(),
        ResumeRecord.id.desc(),
    ),
    "job_title_asc": (
        ResumeRecord.job_title.collate("rf_pinyin").asc(),
        ResumeRecord.title.collate("rf_pinyin").asc(),
        ResumeRecord.id.asc(),
    ),
    "job_title_desc": (
        ResumeRecord.job_title.collate("rf_pinyin").desc(),
        ResumeRecord.title.collate("rf_pinyin").desc(),
        ResumeRecord.id.desc(),
    ),
}

SortKey = Literal[
    "updated_desc",
    "updated_asc",
    "created_desc",
    "created_asc",
    "title_asc",
    "title_desc",
    "company_asc",
    "company_desc",
    "job_title_asc",
    "job_title_desc",
]


def filtered_query(
    db: Session,
    *,
    keyword: str = "",
    job_id: int | None = None,
    favorite: bool | None = None,
    has_job: bool | None = None,
    include_general: bool = False,
    company: str | None = None,
    company_empty: bool = False,
) -> Query[ResumeRecord]:
    """list_resumes 与 list_resume_ids **共用的过滤口径**。

    六个筛选参数（keyword/job_id/favorite/has_job/company/company_empty）与旧
    list_resumes 内联逻辑逐行同源：两处各写一遍迟早会改漏一边（jobs 域的
    filtered_query 同一模式）。
    keyword 仍走标题/岗位/公司/正文 LIKE——content 是 JSON 文本（cast 后整段扫描），
    不适合 FTS 分词，与全局搜索的简历分支口径一致，保持不动。

    **一律排除草稿**（0051）：制作台草稿是"用户点进去看过、还没保存"的落脚点，
    出现在简历中心里等于凭空多出一份空白简历。

    include_general 只与 job_id 组合生效（面试关联简历：本岗位的 + 通用的）：
    真实的投递/面试既可能用专为这个岗位写的简历，也可能用一份通用简历，所以下拉里
    两类都要给。不传或 job_id 为空时口径与以前完全一致。

    **公司（001）**：公司名取**创建时的快照**（``ResumeRecord.company``），不做回填、
    不改历史。比对前两边都 ``trim`` 归一——「字节跳动」与「字节跳动 」视为同一家；
    用户传进来的值只剩空白时按"不筛"处理（筛空公司走 ``company_empty``）。
    ``company_empty`` 是"未关联公司"的**独立哨兵**（空串或纯空白），优先级高于
    ``company``——真实公司名永远不可能长得像这个开关，两者不会互相污染。
    """
    query = db.query(ResumeRecord).filter(trash.live_only(ResumeRecord), saved_only())
    if job_id is not None:
        if include_general:
            # 「本岗位的简历」+「通用简历（没关联任何岗位）」，两者都在面试可选的范围内。
            query = query.filter(or_(ResumeRecord.job_id == job_id, ResumeRecord.job_id.is_(None)))
        else:
            query = query.filter(ResumeRecord.job_id == job_id)
    if has_job is not None:
        query = query.filter(
            ResumeRecord.job_id.is_not(None) if has_job else ResumeRecord.job_id.is_(None)
        )
    if company_empty:
        # 「未关联公司」：空串与纯空白都是"没写公司"。NULL 也归进来——
        # `trim(col) == ""` 对 NULL 是 NULL（不成立），而历史库理论上可能留 NULL。
        query = query.filter(
            or_(func.trim(ResumeRecord.company) == "", ResumeRecord.company.is_(None))
        )
    elif company is not None:
        value = company.strip()
        if value:
            query = query.filter(func.trim(ResumeRecord.company) == value)
    if favorite is not None:
        query = query.filter(ResumeRecord.favorite == favorite)
    if keyword:
        # T08：``%`` / ``_`` / ``\`` 一律转义成字面量（配 ``ESCAPE '\'``）。不转义时
        # 搜「100%」会退化成"100 后面任意"，搜「a_b」会命中「axb」。
        like = f"%{escape_like(keyword)}%"
        query = query.filter(
            or_(
                ResumeRecord.title.like(like, escape=LIKE_ESCAPE_CHAR),
                ResumeRecord.job_title.like(like, escape=LIKE_ESCAPE_CHAR),
                ResumeRecord.company.like(like, escape=LIKE_ESCAPE_CHAR),
                cast(ResumeRecord.content, String).like(like, escape=LIKE_ESCAPE_CHAR),
            )
        )
    return query


def list_resumes_page(
    db: Session,
    *,
    keyword: str = "",
    page: int = 1,
    page_size: int = 20,
    job_id: int | None = None,
    favorite: bool | None = None,
    has_job: bool | None = None,
    include_general: bool = False,
    company: str | None = None,
    company_empty: bool = False,
    sort: SortKey = "updated_desc",
) -> Page[ResumeBrief]:
    """按筛选条件分页列出简历，并组装成响应分页对象。"""
    query = filtered_query(
        db,
        keyword=keyword,
        job_id=job_id,
        favorite=favorite,
        has_job=has_job,
        include_general=include_general,
        company=company,
        company_empty=company_empty,
    )
    total = query.count()
    records = (
        query.order_by(*RESUME_SORT_ORDERS[sort])
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    items = [ResumeBrief.model_validate(record) for record in records]
    # CR-33：列表行要显示「投递过 N 次」。只读聚合，两次分组查询覆盖整页，
    # 不逐条 count（≤100 条的页也一样是一次 SQL，不是 N 次）。
    counts = _delivery_counts(db, records)
    for item in items:
        item.delivery_count = counts.get(item.id, 0)
    return Page(items=items, total=total)


def _delivery_counts(db: Session, records: list[ResumeRecord]) -> dict[int, int]:
    """每份简历的「投递次数」（CR-33 版本堆叠行用）。

    口径：有岗位的简历取**整个岗位**的投递条数（``application_track.job_id``）——
    用户问的是"这个岗位投过几次"，而不是"这一版文件被用过几次"；同岗位的多个版本
    因此拿到同一个数。通用简历（无 job_id）没有岗位可归，按 ``resume_id`` 统计本人。
    回收站里的投递记录不计入（与列表本身同一套 ``live_only`` 口径）。
    """
    job_ids = {record.job_id for record in records if record.job_id is not None}
    general_ids = [record.id for record in records if record.job_id is None]

    job_counts: dict[int | None, int] = {}
    if job_ids:
        rows = (
            db.query(ApplicationTrack.job_id, func.count(ApplicationTrack.id))
            .filter(
                ApplicationTrack.job_id.in_(job_ids),
                trash.live_only(ApplicationTrack),
            )
            .group_by(ApplicationTrack.job_id)
            .all()
        )
        job_counts = {job_id: count for job_id, count in rows}

    resume_counts: dict[int | None, int] = {}
    if general_ids:
        rows = (
            db.query(ApplicationTrack.resume_id, func.count(ApplicationTrack.id))
            .filter(
                ApplicationTrack.resume_id.in_(general_ids),
                trash.live_only(ApplicationTrack),
            )
            .group_by(ApplicationTrack.resume_id)
            .all()
        )
        resume_counts = {resume_id: count for resume_id, count in rows}

    return {
        record.id: (
            job_counts.get(record.job_id, 0)
            if record.job_id is not None
            else resume_counts.get(record.id, 0)
        )
        for record in records
    }


def list_resume_ids(
    db: Session,
    *,
    keyword: str = "",
    job_id: int | None = None,
    favorite: bool | None = None,
    has_job: bool | None = None,
    include_general: bool = False,
    company: str | None = None,
    company_empty: bool = False,
) -> list[int]:
    """当前筛选下**全部**简历的 id（不分页）：批量选择「全选全部简历」用。

    筛选参数必须与列表端点逐一同步（001 加了 company / company_empty）：少一个参数，
    「全选全部简历」就会选中用户看不到的那些简历。
    """
    query = filtered_query(
        db,
        keyword=keyword,
        job_id=job_id,
        favorite=favorite,
        has_job=has_job,
        include_general=include_general,
        company=company,
        company_empty=company_empty,
    )
    return [
        resume_id
        for (resume_id,) in query.order_by(ResumeRecord.created_at.desc())
        .with_entities(ResumeRecord.id)
        .all()
    ]


def resume_company_options(
    db: Session, *, keyword: str = "", limit: int = 20
) -> list[ResumeCompanyOption]:
    """简历库里真实出现过的公司 + 份数（``GET /api/resumes/companies``，001）。

    三条口径与列表端点同源，才不会"选项说 5 份、点进去只有 3 份"：

    - 只统计 ``saved_only()`` + ``trash.live_only()``（草稿与回收站不算）；
    - ``GROUP BY trim(company)`` 并把空串 / 纯空白排除——「未关联公司」由前端固定追加；
    - 排序走 ``rf_pinyin``（中文按拼音、英文按字母），与列表的 ``company_asc`` 一致。

    ``keyword`` 走 ``escape_like``（配 ``ESCAPE '\'``）：搜「100%」就是搜字面量，
    不会退化成通配符。``limit`` 默认 20（下拉一屏，靠继续输入收窄）——结果按拼音截断，
    超过 20 家时用户需要多打一个字才能看到靠后的公司，这是"每页 20"的既定取舍。
    """
    company_col = func.trim(ResumeRecord.company)
    query = (
        db.query(company_col.label("company"), func.count(ResumeRecord.id).label("count"))
        .filter(trash.live_only(ResumeRecord), saved_only(), company_col != "")
    )
    # 只有空白的关键词等于没筛：否则会去 LIKE 一个"两个空格"，用户看到空下拉却不知道
    # 是自己多打了一个空格。
    keyword = keyword.strip()
    if keyword:
        like = f"%{escape_like(keyword)}%"
        query = query.filter(company_col.like(like, escape=LIKE_ESCAPE_CHAR))
    rows = (
        query.group_by(company_col)
        .order_by(company_col.collate("rf_pinyin").asc())
        .limit(limit)
        .all()
    )
    return [ResumeCompanyOption(company=company, count=count) for company, count in rows]


def live_resumes_by_ids(db: Session, resume_ids: list[int]) -> tuple[list[ResumeRecord], list[int]]:
    """按给定 id 顺序返回存活简历与缺失 id（回收站/已删的算"不存在"）。

    批量导出拿它做"缺一份就整体 404"的存在性校验；缺失 id 交给路由映射成 404，
    因为错误形状是接口层契约。
    """
    if not resume_ids:
        return [], []
    rows = (
        db.query(ResumeRecord)
        .filter(trash.live_only(ResumeRecord), ResumeRecord.id.in_(resume_ids))
        .all()
    )
    by_id = {row.id: row for row in rows}
    ordered = [by_id[resume_id] for resume_id in resume_ids if resume_id in by_id]
    missing = [resume_id for resume_id in resume_ids if resume_id not in by_id]
    return ordered, missing


def live_resume_or_raise(db: Session, resume_id: int) -> ResumeRecord:
    """按 id 取**存活**简历；不存在或已在回收站里抛 :class:`ResumeNotFound`。

    ``db.get`` 绕过软删过滤，所以必须显式再判一次 ``is_deleted``——否则回收站里的
    记录会从详情/分页报告这两条只读入口漏出去。
    """
    record = db.get(ResumeRecord, resume_id)
    if record is None or trash.is_deleted(record):
        raise ResumeNotFound(RESUME_NOT_FOUND_DETAIL)
    return record


def resume_detail(db: Session, resume_id: int) -> ResumeOut:
    """``GET /api/resumes/{id}`` 的完整详情（R-33 追溯元数据也在这里补）。

    ``profile_usage`` 只在详情端点补：列表不需要它，独立的 ``GET /profile-usage``
    还额外带过时判定，两者口径不同，不能混。
    """
    record = live_resume_or_raise(db, resume_id)
    detail = build_resume_out(record, db)
    detail.profile_usage = profile_usage_for_resume(db, record.id)
    return detail


__all__ = [
    "LIKE_ESCAPE_CHAR",
    "RESUME_NOT_FOUND_DETAIL",
    "RESUME_SORT_ORDERS",
    "ResumeNotFound",
    "SortKey",
    "escape_like",
    "filtered_query",
    "list_resume_ids",
    "list_resumes_page",
    "live_resumes_by_ids",
    "resume_company_options",
    "resume_detail",
]
