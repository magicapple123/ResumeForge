# SPDX-License-Identifier: Apache-2.0
"""岗位接口：列表、新增、文本解析、AI 解读、编辑与删除。"""

import logging

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ..database import get_db
from ..models.job import Job
from ..runtime.blocking import run_sync
from ..schemas.job import (
    JobMultiTextParseResult,
    JobOut,
    JobTextParseRequest,
    JobTextParseResult,
)
from ..services import trash
from ..services.actions import add_action_route
from ..services.actions.domains.jobs import job_actions
from ..services.actions.pilots import pilot_actions
from ..services.job.job_position import JobPositionOut, locate_job
from ..services.job.job_queries import filtered_query as _filtered_query
from ..services.job.job_service import publish_to_square
from ..services.job.job_sorting import JobSort, JobSortOrder, job_order_by
from ..services.job.job_text_parse_service import (
    JobParseInputError,
    parse_multiple_job_text,
    parse_single_job_text,
    prepare_parse_llm,
)
from .jobs_bulk import register_jobs_bulk_routes

router = APIRouter(prefix="/api/jobs", tags=["jobs"])
logger = logging.getLogger(__name__)


add_action_route(router, job_actions()["list_jobs"])


@router.get("/ids", response_model=list[int])
def list_job_ids(
    db: Session = Depends(get_db),
    keyword: str = Query(default=""),
    job_type: str = Query(default=""),
    status: str = Query(default=""),
    favorite: bool | None = Query(default=None),
    source_kind: str = Query(default=""),
    incomplete_only: bool = Query(default=False),
    sort: JobSort = Query(default="created_desc"),
    order: JobSortOrder | None = Query(default=None),
):
    """当前筛选下**全部**岗位的 id（不分页）：批量选择「全选全部岗位」用。

    id 列表本身很轻（几千条也只是几 KB），把筛选逻辑交给前端分页拉取反而要多轮请求；
    批量操作 500 的上限由前端在拿到列表后裁决——这里如实返回全量。

    排序参数与 ``/jobs`` 完全同源（同一份 ``job_order_by``）：跨页全选拿到的 id 顺序
    必须与用户看到的列表一致，否则"全选后批量导出/改状态"的处理顺序会莫名其妙。
    """
    return [
        job_id
        for (job_id,) in _filtered_query(
            db, keyword, job_type, status, favorite, source_kind, incomplete_only
        )
        .order_by(*job_order_by(sort, order))
        .with_entities(Job.id)
        .all()
    ]


add_action_route(router, job_actions()["create_job"])


@router.get("/{job_id}/position", response_model=JobPositionOut | None)
def job_position(
    job_id: int,
    db: Session = Depends(get_db),
    keyword: str = Query(default=""),
    job_type: str = Query(default=""),
    status: str = Query(default=""),
    favorite: bool | None = Query(default=None),
    source_kind: str = Query(default=""),
    incomplete_only: bool = Query(default=False),
    sort: JobSort = Query(default="created_desc"),
    order: JobSortOrder | None = Query(default=None),
    page_size: int = Query(default=10, ge=1, le=100),
):
    """深链定位（#38）：``job_id`` 在当前筛选/排序下排第几、在第几页。

    入参与 ``/jobs`` 逐字同源（同一份 ``filtered_query`` 与 ``job_order_by``），
    前端拿到页码后再翻页、滚到目标行。被筛选排除或已被软删 → ``null``（不是 404）：
    前端据此显示「清除筛选并定位」，与「详情 404」是两种不同的处置。
    """
    return locate_job(
        db,
        job_id,
        keyword=keyword,
        job_type=job_type,
        status=status,
        favorite=favorite,
        source_kind=source_kind,
        incomplete_only=incomplete_only,
        sort=sort,
        order=order,
        page_size=page_size,
    )


@router.post("/parse-text", response_model=JobTextParseResult)
async def parse_job_text_draft(payload: JobTextParseRequest, db: Session = Depends(get_db)):
    """把用户粘贴的招聘信息（或截图、文档）解析为草稿；确认后仍由新增岗位接口入库。

    实现已下沉到 ``services/job/job_text_parse_service.py``（Q-10 · #20）：后台任务
    handler 走**同一个**函数，两条路径的识别结果与兜底策略不可能分叉。
    """
    try:
        # 同步准备段（读配置 / 取 provider / 关掉请求会话）留在 offload 里，
        # 下面的解析函数只收 setup：Session 不进事件循环线程。
        setup = await run_sync(prepare_parse_llm, db)
        return await parse_single_job_text(payload, setup)
    except JobParseInputError as exc:
        # 在路由层抛：只有 HTTPException 的 detail 会被前端原样展示。
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/parse-multiple", response_model=JobMultiTextParseResult)
async def parse_job_text_multiple(payload: JobTextParseRequest, db: Session = Depends(get_db)):
    """一次粘贴多份招聘信息：拆成多份草稿，用户逐条或全部保存。

    与单份 ``/parse-text`` 共用输入校验与兜底策略（同一份服务实现），只是多一步切分。
    """
    try:
        setup = await run_sync(prepare_parse_llm, db)
        return await parse_multiple_job_text(payload, setup)
    except JobParseInputError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


# 批量状态/回收站与 CSV 导入导出的实现都在 ``jobs_bulk.py``：本文件的行数预算已满，
# T9 一改动就顶穿 500 行硬闸门。注册位置保持原样，路由顺序与拆分前逐条一致。
# 用 ``register_jobs_bulk_routes`` 而不是直接拿 ``bulk_router``：导入方向守卫只把
# 「router / register_*_routes」认作子路由装配（``api/apply_extra.py`` 同款先例）。
register_jobs_bulk_routes(router)


# T28 首批：GET /api/jobs/{job_id} 由契约层生成（ActionSpec 是参数/权限唯一真源）。
# 注册位置仍由本文件里的调用点显式决定（原来的装饰器位置，保持注册顺序）。
add_action_route(router, pilot_actions()["get_job"])


add_action_route(router, job_actions()["update_job"])


@router.delete("/{job_id}", status_code=204)
def delete_job(job_id: int, db: Session = Depends(get_db)):
    """移入回收站（软删除）。

    岗位是采集/粘贴攒起来的，一次误点不该让它彻底消失；而且岗位被删后**关联的投递记录会保留
    快照并按既有约定置空 job_id**，所以软删除与真删在这条行为上没有区别。
    彻底删除在「回收站」里单独提供（不可恢复，需二次确认）。
    """
    job = db.get(Job, job_id)
    if job is None or trash.is_deleted(job):
        raise HTTPException(status_code=404, detail="岗位不存在或已被删除")
    trash.soft_delete(db, "job", job)
    db.commit()


@router.post("/{job_id}/publish-to-square", response_model=JobOut)
def publish_job_to_square(job_id: int, db: Session = Depends(get_db)) -> JobOut:
    """把「仅投递队列」的岗位转回岗位广场（队列行菜单调用，不登记为助手工具）。

    幂等：已是可见岗位同样返回当前行；岗位不存在或已在回收站返回 404。
    """
    job = publish_to_square(db, job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="岗位不存在或已被删除")
    return JobOut.model_validate(job)
