# SPDX-License-Identifier: Apache-2.0
"""简历 CRUD 端点（域⑤）：手写保存、列表、读取、正文修改、重命名、备注、收藏与软删除。

从原 ``api/resumes.py`` 原样搬运（纯切片，无 patch 读取点）；`_to_resume_out` 改从
``_shared`` 导入。
"""

import logging
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ...database import get_db
from ...models.resume import ResumeRecord
from ...schemas.resume import (
    ManualResumeRequest,
    ResumeBatchDeleteResult,
    ResumeBatchRequest,
    ResumeCompanyOption,
    ResumeContentSave,
    ResumeFavoriteUpdate,
    ResumeNoteUpdate,
    ResumeOut,
    ResumeTitleUpdate,
)
from ...services import trash
from ...services.actions import add_action_route
from ...services.actions.catalog import all_actions
from ...services.favorites import update_favorite
from ...services.resume.document_save import (
    RevisionConflict,
    revision_conflict_response,
    save_content,
)
from ...services.resume.manual_creation import (
    ProfileSnapshotStale,
    create_manual_resume_record,
    profile_snapshot_stale_response,
)
from ...services.resume.resume_labels import normalize_language
from ...services.resume.resume_read_service import (
    ResumeNotFound,
    resume_company_options,
    resume_detail,
)
from ...services.resume.resume_read_service import (
    list_resume_ids as list_resume_ids_query,
)
from ...services.resume.resume_read_service import (
    list_resumes_page as list_resumes_page_query,
)
from ._shared import _get_live_resume, _mark_saved, _to_resume_out, _validated_content

logger = logging.getLogger(__name__)


router = APIRouter()


@router.post("/manual", response_model=ResumeOut, status_code=201)
def create_manual_resume(payload: ManualResumeRequest, db: Session = Depends(get_db)):
    """保存用户自行编写的简历，并可选关联岗位。

    创建流程与事务编排在 services/resume/manual_creation.py（F4 等价提取）；本端点只保留
    HTTP 编排：过期投影 token → 409 profile_snapshot_stale，其余沿用旧的提交/响应形状。
    """
    try:
        record, document_conversion = create_manual_resume_record(db, payload)
    except ProfileSnapshotStale:
        return profile_snapshot_stale_response()
    # 提交点保持在原处：快照行与简历行同事务落库（服务层不自行 commit）。
    db.commit()
    db.refresh(record)
    logger.info("用户手写简历已保存 record_id=%s job=%s", record.id, record.job_title)
    return _to_resume_out(record, db, document_conversion=document_conversion)


@router.post("/batch-delete", response_model=ResumeBatchDeleteResult)
def batch_delete_resumes(payload: ResumeBatchRequest, db: Session = Depends(get_db)):
    """批量移入回收站（软删除，P2-4）：单次上限 5000，与岗位批量操作同一口径。

    单条 ``DELETE /{resume_id}`` 的语义不变（不存在即在回收站里 → 404）；**批量**不同
    （T06）：列表是"刚才看到的那一屏"，其中某一条可能已被另一个标签页/另一台设备删掉，
    这时整批 404 会让用户一条都删不成、只能手动挑出那条重来。所以这里**跳过**失效 id、
    照删其余，并把跳过的条数如实报回去（``deleted`` + ``skipped``）。

    跳过 ≠ 静默：``deleted`` 仍只数真正移入回收站的条数，前端据此提示"跳过 N 条已删除的"。
    """
    records: list[ResumeRecord] = []
    skipped_ids: list[int] = []
    for resume_id in payload.resume_ids:
        record = trash.get_live(db, ResumeRecord, resume_id)
        if record is None:
            skipped_ids.append(resume_id)
            continue
        records.append(record)
    for record in records:
        trash.soft_delete(db, "resume", record)
    db.commit()
    if skipped_ids:
        # 只记条数与 id：这类日志排查"为什么少删了"时第一手信息就是这几条 id。
        logger.info(
            "批量删除跳过 %s 条失效简历 deleted=%s skipped_ids=%s",
            len(skipped_ids),
            len(records),
            skipped_ids,
        )
    return ResumeBatchDeleteResult(deleted=len(records), skipped=len(skipped_ids))


add_action_route(router, all_actions()["list_resumes"], route_path="")


def list_resumes(
    db: Session = Depends(get_db),
    keyword: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    job_id: int | None = Query(default=None, ge=1),
    favorite: bool | None = Query(default=None),
    has_job: bool | None = Query(default=None),
    include_general: bool = Query(
        default=False,
        description="面试关联简历：与 job_id 组合时同时返回「本岗位的」与「通用的」简历",
    ),
    sort: Literal[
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
    ] = Query(
        default="updated_desc",
        description="排序：最近修改 / 最近生成 / 标题 / 公司 / 岗位（各含升降序）",
    ),
):
    """列出简历。``has_job=false`` 只返回通用简历（未关联任何岗位）。

    ``job_id`` + ``include_general=true``：面试关联简历用——返回**本岗位的 + 通用的**
    简历，其它岗位的简历不出现。
    """
    return list_resumes_page_query(
        db,
        keyword=keyword,
        page=page,
        page_size=page_size,
        job_id=job_id,
        favorite=favorite,
        has_job=has_job,
        include_general=include_general,
        sort=sort,
    )


@router.get("/ids", response_model=list[int])
def list_resume_ids(
    db: Session = Depends(get_db),
    keyword: str = Query(default=""),
    job_id: int | None = Query(default=None, ge=1),
    favorite: bool | None = Query(default=None),
    has_job: bool | None = Query(default=None),
    include_general: bool = Query(
        default=False,
        description="面试关联简历：与 job_id 组合时同时返回「本岗位的」与「通用的」简历",
    ),
    company: str | None = Query(
        default=None,
        description="只看该公司下的简历（按 trim 归一比较，001）",
    ),
    company_empty: bool = Query(
        default=False,
        description="只看公司为空的简历（「未关联公司」；优先级高于 company）",
    ),
):
    """当前筛选下**全部**简历的 id（不分页）：批量选择「全选全部简历」用。

    与 ``GET /api/jobs/ids`` 同一模式：筛选参数与列表端点完全同源（共用服务层的
    过滤口径），id 列表本身很轻，把筛选逻辑交给前端分页拉取反而
    要多轮请求；批量操作 500 的上限由前端在拿到列表后裁决——这里如实返回全量。
    **声明在 ``/{resume_id}`` 之前**：字面量段必须排在参数段前面。
    """
    return list_resume_ids_query(
        db,
        keyword=keyword,
        job_id=job_id,
        favorite=favorite,
        has_job=has_job,
        include_general=include_general,
        company=company,
        company_empty=company_empty,
    )


@router.get("/companies", response_model=list[ResumeCompanyOption])
def list_resume_companies(
    db: Session = Depends(get_db),
    keyword: str = Query(default="", description="可选，按公司名过滤（LIKE，通配符按字面量）"),
    limit: int = Query(default=20, ge=1, le=100, description="最多返回多少家公司"),
):
    """简历库里出现过的公司 + 份数（001）：公司筛选下拉的远程搜索数据源。

    只统计 ``saved_only()`` + ``trash.live_only()``，``GROUP BY trim(company)``，
    排除空串，按 ``rf_pinyin`` 排序——口径与 ``GET /api/resumes`` 的 ``company``
    筛选同源，所以"选项写 5 份"点进去就是 5 份。空公司（「未关联公司」）**不在**
    这里返回：那一项由前端固定追加，走独立的 ``company_empty`` 参数。

    **声明在 ``/{resume_id}`` 之前**：``companies`` 是字面量段，排在参数段后面会被
    当成记录 id 匹配、以 422 结束（与 ``/templates``、``/ids`` 同一条不变量）。
    """
    return resume_company_options(db, keyword=keyword, limit=limit)


add_action_route(router, all_actions()["get_resume"], route_path="/{resume_id}")


def get_resume(resume_id: int, db: Session = Depends(get_db)):
    """按 id 读取某份简历的完整内容。

    编排（存在性判定 + 详情序列化 + R-33 本次使用追溯）在
    ``services/resume/resume_read_service.resume_detail``：助手动作 ``get_resume`` 的
    ``run`` 走同一个函数，本端点只负责把 ``ResumeNotFound`` 翻成 404 并交给
    ``response_model`` 做出口校验。
    """
    try:
        return resume_detail(db, resume_id)
    except ResumeNotFound as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.put("/{resume_id}", response_model=ResumeOut)
def update_resume(resume_id: int, payload: dict, db: Session = Depends(get_db)):
    """保存用户对生成简历的手工修改（**旧请求形状**：请求体就是正文 JSON）。

    正文是 v2 文档 JSON（也接受旧 v1，服务端转换后落 v2）。内部等价于
    ``expected_revision=None`` 的无条件写：老客户端不知道版本号，强行要求它会直接 422。
    但它写完**仍然推进一版**，于是新客户端的下一次条件写必然 409——用户因此看见
    "别处改过"，而不是被静默覆盖（审计 W02 / §4.3）。
    """
    record = _get_live_resume(db, resume_id)
    outcome = save_content(
        db,
        record_id=record.id,
        content=_validated_content(
            payload,
            db,
            language=normalize_language(record.language),
            format_config=record.format_config or {},
        ),
        expected_revision=None,
    )
    if outcome is None:  # 读到之后被删（竞态）：与一开始就没有这一行同一口径。
        raise HTTPException(status_code=404, detail="简历记录不存在或已被删除")
    return _to_resume_out(outcome.record, db)


@router.put("/{resume_id}/content", response_model=ResumeOut)
def save_resume_content(resume_id: int, payload: ResumeContentSave, db: Session = Depends(get_db)):
    """**条件写**正文（W02）：只有版本匹配才落库，否则 409 且一个字节都不动。

    ``expected_revision`` 缺省（``None``）时退化成旧行为——无条件写并推进一版，方便
    脚本与调试；制作台一定会带上它，用户因此不会在"两个窗口同时改"时被静默覆盖。
    内容与库里完全一致时**不推进**版本：重复点保存不该把另一个窗口打成冲突。
    """
    record = _get_live_resume(db, resume_id)
    try:
        outcome = save_content(
            db,
            record_id=record.id,
            content=_validated_content(
                payload.content,
                db,
                language=normalize_language(record.language),
                format_config=record.format_config or {},
            ),
            expected_revision=payload.expected_revision,
        )
    except RevisionConflict as exc:
        return revision_conflict_response(exc.current_revision)
    if outcome is None:
        raise HTTPException(status_code=404, detail="简历记录不存在或已被删除")
    return _to_resume_out(outcome.record, db)


@router.patch("/{resume_id}", response_model=ResumeOut)
def rename_resume(
    resume_id: int,
    payload: ResumeTitleUpdate,
    db: Session = Depends(get_db),
):
    """只更新简历名称；正文与生成告警都不受影响。"""
    record = db.get(ResumeRecord, resume_id)
    if record is None or trash.is_deleted(record):
        raise HTTPException(status_code=404, detail="简历记录不存在或已被删除")
    record.title = payload.title
    # 改名同样是"用户认了这一份"：他给这份简历取了名字，就该在简历中心看到它（0051）。
    _mark_saved(record)
    db.commit()
    db.refresh(record)
    return _to_resume_out(record, db)


@router.patch("/{resume_id}/note", response_model=ResumeOut)
def update_resume_note(
    resume_id: int,
    payload: ResumeNoteUpdate,
    db: Session = Depends(get_db),
):
    """只更新简历备注（列表默认可见、详情可编辑）。"""
    record = trash.get_live(db, ResumeRecord, resume_id)
    if record is None:
        raise HTTPException(status_code=404, detail="简历记录不存在或已被删除")
    record.note = payload.note
    db.commit()
    db.refresh(record)
    return _to_resume_out(record, db)


@router.patch("/{resume_id}/favorite", response_model=ResumeOut)
def update_resume_favorite(
    resume_id: int,
    payload: ResumeFavoriteUpdate,
    db: Session = Depends(get_db),
):
    """切换简历收藏状态，不修改简历正文。"""
    record = db.get(ResumeRecord, resume_id)
    if record is None or trash.is_deleted(record):
        raise HTTPException(status_code=404, detail="简历记录不存在或已被删除")
    # #28E：收藏布尔列与收藏时间必须一起改（唯一写入口，见 services/favorites.py）。
    # T15/R2：而且**不许**顺手刷新 updated_at——列表默认按 updated_desc 排序，一次 ORM
    # 赋值就会让这行带着星星跳到组首，用户会以为"收藏错了行"。所以走 Core UPDATE。
    update_favorite(db, ResumeRecord, record.id, payload.favorite)
    db.commit()
    db.refresh(record)
    return _to_resume_out(record, db)


@router.delete("/{resume_id}", status_code=204)
def delete_resume(resume_id: int, db: Session = Depends(get_db)):
    """移入回收站（软删除）。

    简历记录里有生成正文、版式覆盖与警告信息，是用户花了模型调用换来的；误删的代价远大于
    多留一行。彻底删除在「回收站」里单独提供（不可恢复，需二次确认）。
    """
    record = db.get(ResumeRecord, resume_id)
    if record is None or trash.is_deleted(record):
        raise HTTPException(status_code=404, detail="简历记录不存在或已被删除")
    trash.soft_delete(db, "resume", record)
    db.commit()
