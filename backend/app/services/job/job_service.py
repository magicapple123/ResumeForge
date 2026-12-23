# SPDX-License-Identifier: Apache-2.0
"""岗位的持久化操作，供 HTTP 路由与助手工具共用。

抽出来是为了让助手工具复用同一套写逻辑（尤其是技能标签的重算），避免两处各写
一份、日后行为漂移。
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from ...models.job import Job
from ...schemas.job import JobCreate, JobUpdate
from .. import trash
from ..favorites import apply_favorite, update_favorite
from ..jd_parser import parse_jd


def _keywords_for(job: Job) -> list[dict]:
    """按 JD 内容解析技能标签；列表页与详情页直接读这一列。"""
    return [
        tag.model_dump()
        for tag in parse_jd(f"{job.description}\n{job.requirements}\n{job.additional_info}")[
            "skills"
        ]
    ]


def refresh_job_keywords(job: Job) -> None:
    """按当前 JD 重算技能标签。

    **公开出来是因为它有三处调用方**（新建、更新、以及采集的"补齐详情"）：只把 JD 写进去而
    不重算标签，是那种"看起来补上了、搜索和匹配却仍然按空标签走"的静默错误。
    """
    job.keywords = _keywords_for(job)


MAX_JOB_NOTE_CHARS = 2000


def find_by_job_identity(
    db: Session,
    model: type,
    *,
    title: str = "",
    company: str = "",
    source_url: str = "",
    skip_deleted: bool = False,
):
    """按"同一投递链接，或同一公司下的同名岗位"在 ``model`` 表里找已存在的记录。

    **判据只实现这一份**：岗位广场的去重、暂存区的去重、以及"勾选导入"时的重复判定
    全都走它。各写一份必然漂移，而漂移的后果很刺眼——采集说"这条没采过"，导入时又说
    "岗位广场里已经有了"，同一件事给出两个相反的答复。

    ``model`` 传表类（``Job`` / ``CandidateJob``），因此不绑死在某一张表上。

    ``skip_deleted`` 是**两张表语义不同**的那一处差异，默认 ``False``（= 回收站里的也算
    已存在）：

    - 岗位广场（``Job``）：必须算。否则"删掉 → 再采集一次"会造出第二条同一岗位，
      而用户以为自己只是删了一条；调用方据此给出「在回收站里」的提示。
    - 暂存区（``CandidateJob``）：必须不算。删掉一条候选正是让它从待办里消失，
      若它继续算"已存在"，这条岗位就再也采集不回来了（用户看不到它、也没法恢复成候选）。
    """
    url = (source_url or "").strip()
    name = (title or "").strip()
    employer = (company or "").strip()

    def _query():
        query = db.query(model)
        # 只有带 ``deleted_at`` 列的表才需要过滤；用 hasattr 判断而不是传死模型：
        # ``model`` 是调用方给的，判据本身不该假设它一定软删。
        if skip_deleted and hasattr(model, "deleted_at"):
            query = query.filter(trash.live_only(model))
        return query

    if url:
        existing = _query().filter(model.source_url == url).first()
        if existing is not None:
            return existing
    if name and employer:
        return _query().filter(model.company == employer, model.title == name).first()
    return None


def find_job_by_identity(
    db: Session, *, title: str = "", company: str = "", source_url: str = ""
) -> Job | None:
    """岗位广场里是否已有这个岗位。"""
    return find_by_job_identity(db, Job, title=title, company=company, source_url=source_url)


def create_job_record(db: Session, payload: JobCreate, *, source: str = "") -> Job:
    """建立一条正式岗位。

    ``source``（这条招聘信息来自哪个站点）刻意**不进** ``JobCreate``：它是历史兼容列，
    手动录入路径不暴露它。需要注明真实来源的调用方（采集导入）显式传入；不传时保留模型
    默认值「手动添加」，与手动录入路径保持一致。传空串同样等于不传——否则 ``Job(**data)``
    会把默认值覆盖成空串。

    「来源」的落点（0042 起）：用户没填 ``origin_source`` 时，自动继承 ``recognition_source``
    （录入方式）——溯源信息从"往备注里追加一行"改为"预填一个独立字段"，用户随后可以
    自由改写或清空；备注从此只存用户自己写的内容。
    """
    data = payload.model_dump()
    favorite = bool(data.pop("favorite", False))
    if not (data.get("origin_source") or "").strip():
        data["origin_source"] = (data.get("recognition_source") or "").strip()
    clean_source = (source or "").strip()
    if clean_source:
        data["source"] = clean_source
    job = Job(**data)
    if favorite:
        # 新建时就收藏的条目也必须拿到收藏时间（#28E），否则它永远排在收藏夹末尾。
        # 这里用对象助手而不是 Core UPDATE：行还没 INSERT，没有"被 onupdate 刷新"的
        # 问题（INSERT 本来就要写 updated_at），Core 更新反而要先 flush 才能按主键定位。
        apply_favorite(job, True)
    refresh_job_keywords(job)
    db.add(job)
    db.commit()
    db.refresh(job)
    return job


def publish_to_square(db: Session, job_id: int) -> Job | None:
    """把「仅投递队列」的岗位转回岗位广场：置回 ``queue_only=False``（幂等）。

    已在架的可见岗位同样返回当前行（幂等成功）；岗位不存在或已在回收站返回 ``None``，由路由
    映射 404。来源仍是「岗位采集」，不在此改写。
    """
    job = db.query(Job).filter(trash.live_only(Job), Job.id == job_id).first()
    if job is None:
        return None
    job.queue_only = False
    db.commit()
    db.refresh(job)
    return job


def update_job_record(db: Session, job: Job, payload: JobUpdate) -> Job:
    """更新岗位记录：备注如实保存（不再追加来源行）、JD 内容变化时才重算技能标签。

    ``origin_source`` 只在请求里带了才更新——且空串就是"用户清空了来源"，
    必须照办（这正是把来源从备注拆成独立字段的意义：来源删得掉了）。
    """
    data = payload.model_dump(exclude_unset=True)
    # favorite 单独走收藏写入口：它必须与 favorited_at 一起改（#28E），
    # 不能靠 setattr 只翻布尔列。
    favorite = data.pop("favorite", None)
    for field, value in data.items():
        setattr(job, field, value)
    if favorite is not None:
        # T15/R2：收藏是标记不是编辑，走 Core UPDATE 且把 updated_at 列自身写回
        # （见 services/favorites.py）。同一请求里若要改别的内容，那些字段的 autoflush
        # 会先合法地刷新 updated_at，随后这条 UPDATE 写回的正是刷新后的值——不会互相覆盖。
        update_favorite(db, Job, job.id, favorite)
    # 只有 JD 内容变了才值得重算标签。
    if {"description", "requirements", "additional_info"}.intersection(data):
        refresh_job_keywords(job)
    db.commit()
    db.refresh(job)
    return job
