# SPDX-License-Identifier: Apache-2.0
"""投递台与采集接口（prefix ``/api/apply`` 与 ``/api/collect``）。

薄路由：只做校验、调 service、返回 schema；错误统一 ``HTTPException(status, detail=中文)``。
执行采用**轮询模型**（前端按 1–2s 轮询任务详情），不用 SSE。
"""

import json
import logging
from dataclasses import dataclass
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session

from ..database import get_db
from ..models.apply import (
    TASK_KIND_APPLY,
    TASK_KIND_COLLECT,
    ApplyQueueItem,
    ApplyTask,
    ApplyTaskItem,
)
from ..models.job import Job
from ..runtime.blocking import run_sync
from ..schemas.apply import (
    ApplyConfigIn,
    ApplyConfigOut,
    ApplyRecordOut,
    ApplyTaskCreate,
    ApplyTaskDetailOut,
    ApplyTaskItemOut,
    ApplyTaskOut,
    CollectBackfillIn,
    CollectConfigIn,
    CollectConfigOut,
    CollectFilterOptionsOut,
    CollectFilterTestIn,
    CollectFilterTestResultOut,
    CollectTaskCreateIn,
    GreetingPreviewOut,
    GreetingPreviewRequest,
    SiteHealthListOut,
    SiteListOut,
)
from ..schemas.common import Page
from ..services import trash
from ..services.actions import add_action_route
from ..services.actions.catalog import registered_action
from ..services.apply import apply_service, task_runner
from ..services.job.job_match import generate_greeting, job_payload
from ..services.llm import create_provider
from ..services.llm.base import LLMError
from ..services.settings_service import get_llm_config
from ..services.site_health import site_health_overview
from ._disconnect import client_gone, run_until_disconnect
from .apply_browser_routes import router as apply_browser_router
from .apply_extra import register_apply_extra_routes
from .apply_queue import router as apply_queue_router
from .apply_record_detail import register_apply_record_detail_routes
from .apply_record_items import router as apply_record_items_router
from .apply_tasks_page import router as apply_tasks_page_router
from .webform.records_page import router as webform_records_page_router

logger = logging.getLogger(__name__)


router = APIRouter(prefix="/api/apply", tags=["apply"])
collect_router = APIRouter(prefix="/api/collect", tags=["collect"])

# RF-08 分页端点：路径钉在 /api/apply 前缀下，但查询逻辑分属 webform / 批次域，
# 且 apply.py 行数预算吃紧，所以独立成模块在这里挂载（详见各模块 docstring）。
router.include_router(webform_records_page_router)
router.include_router(apply_tasks_page_router)
# 投递队列端点（P2-2 拆分）：GET /queue 有上限并带 total/truncated，语义见 apply_queue.py。
router.include_router(apply_queue_router)
# 批次明细分页（B4 按需加载）：grouped 轻量分页后，展开批次在这里拉明细。
router.include_router(apply_record_items_router)
# #14 的 8 个补强端点整批在 apply_extra.py（本文件预算只剩个位数余量）。
register_apply_extra_routes(router)


def _raise(exc: apply_service.ApplyServiceError) -> None:
    raise HTTPException(status_code=exc.status_code, detail=exc.detail)


# ===== 配置 =====


@router.get("/config", response_model=ApplyConfigOut)
def get_apply_config(db: Session = Depends(get_db)):
    return apply_service.config_out(apply_service.get_apply_config(db), db)


@router.put("/config", response_model=ApplyConfigOut)
def update_apply_config(payload: ApplyConfigIn, db: Session = Depends(get_db)):
    return apply_service.config_out(apply_service.save_apply_config(db, payload), db)


@collect_router.get("/config", response_model=CollectConfigOut)
def get_collect_config(db: Session = Depends(get_db)):
    return apply_service.collect_config_out(apply_service.get_collect_config(db))


@collect_router.get("/filters", response_model=CollectFilterOptionsOut)
def collect_filters(db: Session = Depends(get_db)):
    """当前站点筛选栏的可选项（界面据此渲染下拉框）。

    **清单由站点提供，不是我们写死的**：写死的一份在站点改编码之后会静默筛错。
    每一项带 ``source`` 说明这份清单是从哪儿读来的（你的登录会话 / 全网通用 / 内置快照）。
    """
    return apply_service.collect_filter_options(db)


@collect_router.put("/config", response_model=CollectConfigOut)
def update_collect_config(payload: CollectConfigIn, db: Session = Depends(get_db)):
    return apply_service.collect_config_out(apply_service.save_collect_config(db, payload))


@collect_router.post("/filters/test", response_model=CollectFilterTestResultOut)
def test_collect_filters(payload: CollectFilterTestIn, db: Session = Depends(get_db)):
    """在真实站点页面上逐项校验当前选中的站点筛选条件是否真的能选到。

    浏览器没启动时返回 409，提示先启动投递专用浏览器。
    """
    try:
        return apply_service.test_collect_filters(db, payload.filters)
    except apply_service.ApplyServiceError as exc:
        _raise(exc)


# ===== 招聘网站（当前站点）=====


@router.get("/sites", response_model=SiteListOut)
def list_sites(db: Session = Depends(get_db)):
    """已注册的招聘网站 + 当前选中项。

    界面据此展示"当前招聘网站"，不把站点名写死；以后新增站点只改后端注册表即可。
    """
    return apply_service.list_sites(db)


# 投递专用浏览器端点（T8 拆分）：实现与路由都在 apply_browser_routes.py；
# 挂载位置与拆分前一致（在 /sites 之后、招呼语预览之前）。
router.include_router(apply_browser_router)

# ===== 招呼语预览 =====


@dataclass(frozen=True)
class _GreetingPrep:
    """招呼语预览的同步准备结果（worker 产出，事件循环只消费）。

    ``early`` 非空表示无需调模型（队列里已有招呼语 / 模型未配置），直接返回它；
    否则用 ``provider`` + 两个纯字符串去跑模型，``default_greeting`` 是失败兜底。
    """

    early: GreetingPreviewOut | None = None
    provider: Any = None
    payload_data: dict[str, Any] | None = None
    resume_text: str = ""
    default_greeting: str = ""


def _prepare_greeting(db: Session, payload: GreetingPreviewRequest) -> _GreetingPrep:
    """招呼语预览的全部同步数据库工作（岗位/配置/队列条目/简历/模型配置）。

    整段放进 worker：这里读五张表（岗位、投递配置、队列条目、简历、模型配置），
    原先全压在事件循环线程上；``db.close()`` 也在同一条线程里收尾，之后不再碰库。
    """
    job = db.get(Job, payload.job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="岗位不存在或已被删除")
    config = apply_service.get_apply_config(db)

    if payload.item_id is not None:
        item = db.get(ApplyQueueItem, payload.item_id)
        if item is not None and item.greeting.strip():
            db.close()
            return _GreetingPrep(
                early=GreetingPreviewOut(greeting=item.greeting.strip(), source="queue")
            )

    llm = get_llm_config(db)
    if not (llm.base_url.strip() and llm.model.strip()):
        db.close()
        return _GreetingPrep(
            early=GreetingPreviewOut(greeting=config.default_greeting.strip(), source="default"),
            default_greeting=config.default_greeting.strip(),
        )

    resume = apply_service.resolve_resume(db, job.id, None)
    resume_text = ""
    if resume is not None:
        resume_text = json.dumps(
            {"title": resume.title, "content": resume.content}, ensure_ascii=False
        )
    payload_data = job_payload(job)
    default_greeting = config.default_greeting.strip()
    try:
        provider = create_provider(llm)
    except Exception:  # noqa: BLE001 - 构造不了 provider 与"模型这会儿不可用"同类
        # 与"没配模型"走同一条兜底：返回默认招呼语而不是 500。原来的行为是让异常冒出
        # ``run_sync`` → 兜底 handler → 500，用户只看到报错，而这条端点的语义本就是
        # "能生成就生成，生成不了给默认话术"（下面模型调用失败的路径也是这么降级的）。
        logger.warning("招呼语预览构造 provider 失败，回退默认招呼语", exc_info=True)
        db.close()
        return _GreetingPrep(
            early=GreetingPreviewOut(greeting=default_greeting, source="default"),
            default_greeting=default_greeting,
        )
    db.close()
    return _GreetingPrep(
        provider=provider,
        payload_data=payload_data,
        resume_text=resume_text,
        default_greeting=default_greeting,
    )


@router.post("/greeting/preview", response_model=GreetingPreviewOut)
async def greeting_preview(
    payload: GreetingPreviewRequest, request: Request, db: Session = Depends(get_db)
):
    prep = await run_sync(_prepare_greeting, db, payload)
    if prep.early is not None:
        return prep.early
    # 客户端断开（用户关了预览/离开页面）：不生成、也不回退默认招呼语——没人收这份结果。
    disconnected = False
    try:
        greeting = await run_until_disconnect(
            request,
            generate_greeting(prep.provider, prep.payload_data or {}, prep.resume_text),
            what="招呼语生成",
        )
        if greeting is not None:
            return GreetingPreviewOut(greeting=greeting, source="generated")
        disconnected = True
    except LLMError as exc:
        logger.warning("招呼语生成失败，回退默认招呼语：%s", exc)
    except Exception:  # noqa: BLE001 - 模型异常不能阻断预览
        logger.exception("招呼语生成发生内部错误，回退默认招呼语")
    if disconnected:
        raise client_gone("招呼语生成")
    return GreetingPreviewOut(greeting=prep.default_greeting, source="default")


# ===== 执行批次（轮询模型）=====


def _task_detail(data: Session, task_id: int) -> ApplyTaskDetailOut:
    """批次详情（投递与采集两个入口共用）。

    这是**未装饰的 helper**，两个路由都调它：``GET /api/apply/tasks/{id}`` 与
    ``GET /api/collect/tasks/{id}``。条目查询走 ``apply_service.list_task_items``
    （唯一实现）——api 层不构造查询（守卫见 ``tests/test_api_layer_rules.py``）。
    """
    try:
        task = apply_service.get_task_detail(data, task_id)
    except apply_service.ApplyServiceError as exc:
        _raise(exc)
    items = apply_service.list_task_items(data, task_id)
    detail = ApplyTaskDetailOut.model_validate(task)
    detail.items = [ApplyTaskItemOut.model_validate(item) for item in items]
    return detail


def _control(db: Session, task_id: int, action: str) -> ApplyTaskOut:
    task = db.get(ApplyTask, task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="投递任务不存在或已被删除")
    runner = task_runner.get_task_runner()
    try:
        getattr(runner, action)(task_id)
    except task_runner.TaskRunnerError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    db.expire_all()
    refreshed = db.get(ApplyTask, task_id)
    return ApplyTaskOut.model_validate(refreshed)


@router.post("/tasks", response_model=ApplyTaskOut)
def create_apply_task(payload: ApplyTaskCreate, db: Session = Depends(get_db)):
    try:
        task = apply_service.create_apply_task(db, payload)
    except apply_service.ApplyServiceError as exc:
        _raise(exc)
    except task_runner.TaskRunnerError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return ApplyTaskOut.model_validate(task)


@router.get("/tasks", response_model=list[ApplyTaskOut])
def list_tasks(
    kind: str = Query(default="", description="collect / apply；留空表示不限"),
    limit: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
):
    """按时间**倒序**列出历史批次（默认最近 20 个）。

    「采集记录」靠它回看每次采集：采集是个"跑完就看不见过程"的动作，没有这份记录，
    用户第二天就不知道上次是按什么条件采的、采到了几条。
    """
    if kind and kind not in (TASK_KIND_APPLY, TASK_KIND_COLLECT):
        raise HTTPException(status_code=422, detail="无效的批次类型")
    return apply_service.list_apply_tasks(db, kind=kind, limit=limit)


@router.get("/tasks/current", response_model=ApplyTaskOut | None)
def current_task(
    kind: str = Query(default="", description="collect / apply；留空表示不限类型"),
    db: Session = Depends(get_db),
):
    """**正在进行中**的批次（投递或采集），没有则返回 null。

    默认**不限类型**是 2026-09-21 修的：以前这里写死 ``kind=apply``，于是采集批次在它眼里
    永远等于"没有任务"。后果不是少显示一行进度，而是两件体验直接失效——

    - 用户开始采集后切走再回到投递台，看不到正在跑的采集，进度面板是空的；
    - 全局完成通知（``useTaskCompletionWatcher``）靠它判断"这个批次刚才在跑"，采集批次
      从不出现，于是**采集跑完永远不弹通知**。

    两种批次本来就互斥（运行器同一时刻只跑一个），所以"任意类型"就是"那一个"。
    需要限定类型的调用方传 ``kind`` 即可。
    """
    if kind and kind not in (TASK_KIND_APPLY, TASK_KIND_COLLECT):
        raise HTTPException(status_code=422, detail="无效的批次类型")
    task = apply_service.current_task(db, kind=kind or None)
    return ApplyTaskOut.model_validate(task) if task is not None else None


@router.get("/tasks/{task_id}", response_model=ApplyTaskDetailOut)
def apply_task_detail(task_id: int, db: Session = Depends(get_db)):
    return _task_detail(db, task_id)


@router.post("/tasks/{task_id}/pause", response_model=ApplyTaskOut)
def pause_task(task_id: int, db: Session = Depends(get_db)):
    return _control(db, task_id, "pause")


@router.post("/tasks/{task_id}/resume", response_model=ApplyTaskOut)
def resume_task(task_id: int, db: Session = Depends(get_db)):
    return _control(db, task_id, "resume")


@router.post("/tasks/{task_id}/stop", response_model=ApplyTaskOut)
def stop_task(task_id: int, db: Session = Depends(get_db)):
    return _control(db, task_id, "stop")


# ===== 记录 =====
#
# 投递记录可删（软删，进退回收站）。**路由顺序要紧**：`/records/batches/{task_id}` 是字面量段，
# 必须排在 `/records/{item_id}/retry` 这类参数段之前，否则 "batches" 会被当成 item_id 抢走。


@router.delete("/records/batches/{task_id}", status_code=204)
def delete_record_batch(task_id: int, db: Session = Depends(get_db)):
    """删掉整批投递记录（软删，可在回收站恢复）。

    **只软删记录，不删批次本身**（``ApplyTask``）：批次是列表的分组键，删掉它整组会消失、
    统计也会跳变；而用户想清掉的是"这一批填进去的记录"。
    """
    if not apply_service.delete_record_batch(db, task_id):
        raise HTTPException(status_code=404, detail="该批次没有可删除的投递记录")


@router.delete("/records/{item_id}", status_code=204)
def delete_record(item_id: int, db: Session = Depends(get_db)):
    """删掉单条投递记录（软删，可在回收站恢复）。"""
    if not apply_service.delete_record(db, item_id):
        raise HTTPException(status_code=404, detail="投递记录不存在或已被删除")


@router.get("/records", response_model=Page[ApplyRecordOut])
def list_records(
    keyword: str = Query(default=""),
    result: str = Query(default="", description="success / failed / skipped"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
):
    items, total = apply_service.list_records(
        db, keyword=keyword, result=result, page=page, page_size=page_size
    )
    return Page(items=items, total=total)


add_action_route(router, registered_action("list_apply_records"), route_path="/records/grouped")

# #36：单条记录端点必须排在 /records/grouped 与 /records/stale 之后（否则被 /{record_id} 的 int 转换抢走）。
register_apply_record_detail_routes(router)


def list_record_batches(
    keyword: str = Query(default=""),
    result: str = Query(default="", description="success / failed / skipped"),
    failure_category: str = Query(default="", description="#39：按失败分类筛选（空 = 不过滤）"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=20, description="每页批次（组）数"),
    include_items: bool = Query(
        default=True, description="false 时不携带明细（items=[]），只返回 matched_count"
    ),
    db: Session = Depends(get_db),
):
    """投递记录按批次分组：一页若干个批次，每个批次带自己的记录。

    分组键是批次（一次「开始投递」= 一个批次）：用户一次性投 N 个岗位时，这 N 条记录
    在界面上折叠成一组、点击展开看明细。筛选作用在记录上；分页按批次计。

    ``include_items=false``（B4 按需加载）：批次只带命中数（``matched_count``），明细由
    ``GET /records/batches/{task_id}/items`` 在展开时分页拉取——默认 true，旧行为不变。

    薄壳：筛选 / 分页 / 视图组装都在 ``services.apply.record_batch_page``（助手动作
    ``list_apply_records`` 调同一个函数）。
    """
    return apply_service.record_batch_page(
        db,
        keyword=keyword,
        result=result,
        failure_category=failure_category,
        page=page,
        page_size=page_size,
        include_items=include_items,
    )


@router.post("/records/{item_id}/retry", response_model=ApplyTaskOut)
def retry_record(item_id: int, db: Session = Depends(get_db)):
    # ``trash.get_live`` 而不是 ``db.get``：用户删掉的记录**不该还能重投**。
    # 用 db.get 会绕过软删过滤，等于给了一条"知道 id 就能复活已删记录"的后门。
    item = trash.get_live(db, ApplyTaskItem, item_id)
    if item is None:
        raise HTTPException(status_code=404, detail="投递记录不存在或已被删除")
    if item.job_id is None:
        raise HTTPException(status_code=409, detail="该记录对应的岗位已被删除，无法重投")
    payload = ApplyTaskCreate(job_ids=[item.job_id], use_queue=False)
    try:
        task = apply_service.create_apply_task(db, payload)
    except apply_service.ApplyServiceError as exc:
        _raise(exc)
    except task_runner.TaskRunnerError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return ApplyTaskOut.model_validate(task)


# ===== 采集 =====


@collect_router.post("/tasks", response_model=ApplyTaskOut)
def create_collect_task(payload: CollectTaskCreateIn | None = None, db: Session = Depends(get_db)):
    """开始一次采集。

    请求体可省略（保持既有调用方式不变）；给了 ``save_site_samples=true`` 才保存本次抓到的
    站点原文——默认关闭，绝不默默记录。
    """
    save_site_samples = bool(payload.save_site_samples) if payload is not None else False
    try:
        task = apply_service.create_collect_task(db, save_site_samples=save_site_samples)
    except apply_service.ApplyServiceError as exc:
        _raise(exc)
    except task_runner.TaskRunnerError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return ApplyTaskOut.model_validate(task)


@collect_router.post("/backfill", response_model=ApplyTaskOut)
def create_backfill_task(payload: CollectBackfillIn, db: Session = Depends(get_db)):
    """按岗位 id 只补抓详情：修"当年采集时详情没抓到、JD 为空"的历史数据。

    复用采集任务（``kind=collect``）的整套运行器——浏览器会话、详情抓取、限速、暂停/停止与进度
    显示都是现成的，这里只换掉"这一批岗位从哪儿来"（由用户点名，而不是关键词翻页）。
    """
    try:
        task = apply_service.create_backfill_task(db, payload.job_ids)
    except apply_service.ApplyServiceError as exc:
        _raise(exc)
    except task_runner.TaskRunnerError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return ApplyTaskOut.model_validate(task)


@collect_router.get("/tasks/{task_id}", response_model=ApplyTaskDetailOut)
def collect_task_detail(task_id: int, db: Session = Depends(get_db)):
    return _task_detail(db, task_id)


@collect_router.get("/site-health", response_model=SiteHealthListOut)
def collect_site_health(db: Session = Depends(get_db)):
    """每个招聘网站的采集健康度。

    把"采集悄悄抓不到东西"（站点改版后能翻到列表却读不出岗位/详情）变成用户看得见的
    ``degraded`` 标记与可操作原因。判据完全在后端（``services/site_health``），前端只展示。
    """
    return SiteHealthListOut(sites=site_health_overview(db))


__all__ = ["collect_router", "router"]
