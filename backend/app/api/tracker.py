# SPDX-License-Identifier: Apache-2.0
"""求职进度接口。

路由顺序有讲究：``/overview`` / ``/today`` / ``/export`` 等字面量段必须注册在
``/{track_id}`` 之前，否则会被当成路径参数去解析成整数，返回一个和"路由不存在"很像的 422。
"""

from __future__ import annotations

import re
from datetime import date
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response, StreamingResponse
from sqlalchemy.orm import Session

from ..database import get_db
from ..models.tracker import STATUSES
from ..schemas.common import Page
from ..schemas.resume import DeliverySummary
from ..schemas.tracker import (
    TrackOut,
    TrackOverviewOut,
    TrackQuickFieldsPatch,
    TrackSampleOut,
    TrackStatsOut,
    TrackStatusPatch,
    TrackUpdate,
)
from ..services.actions import add_action_route
from ..services.actions.catalog import registered_action
from ..services.actions.domains.tracker import tracker_actions
from ..services.tracker import (
    count_tracks,
    delete_track,
    iter_csv_chunks,
    iter_tracks,
    latest_contacted_at,
    list_tracks,
    list_tracks_page,
    save_track_record,
    set_track_quick_fields,
    set_track_status,
    summarize,
    to_json,
    track_or_none,
    track_out,
)
from ..services.tracker import (
    list_track_deliveries as list_track_delivery_records,
)
from ..services.tracker import (
    track_brief as _track_brief,
)
from ..services.tracker_job_link import resolve_job_links
from ..services.tracker_overview import TODAY_PAGE_SIZE, build_overview, list_today

router = APIRouter(prefix="/api/tracker", tags=["tracker"])

#: overview / today 的 ``date`` query：严格 ``YYYY-MM-DD`` 形状 + 真实日历日（挡掉 2026-02-31）。
_QUERY_DATE_RE = re.compile(r"\A\d{4}-\d{2}-\d{2}\Z")


def _parse_query_date(value: str) -> date:
    """把 ``date`` query 解析成本地日期；空串由调用方按今天处理，非法形状/日期 → 422。"""
    cleaned = (value or "").strip()
    if not _QUERY_DATE_RE.match(cleaned):
        raise HTTPException(status_code=422, detail="日期要写成 2026-09-18 这样的真实日期")
    try:
        return date.fromisoformat(cleaned)
    except ValueError:
        raise HTTPException(
            status_code=422, detail="日期要写成 2026-09-18 这样的真实日期"
        ) from None


def _today() -> date:
    """服务端本地今天（独立函数，避免路由参数 ``date`` 遮蔽 ``datetime.date``）。"""
    return date.today()


# T28 Batch B：GET /api/tracker 由契约层生成（ActionSpec 是参数/权限的唯一真源）。
# 注册位置仍在原装饰器处：它必须在 /page /stats /export 之前，路由顺序是行为契约。
add_action_route(router, tracker_actions()["list_application_tracks"])


@router.get("/page", response_model=Page[TrackOut])
def read_tracks_page(
    status: str = Query(default=""),
    keyword: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    job_id: int | None = Query(default=None),
    hide_collected_jobs: bool = Query(default=False),
    sort: str = Query(default="stage"),
    order: str = Query(default=""),
    db: Session = Depends(get_db),
):
    """分页列出求职进度（RF-08）：过滤与排序与旧列表端点完全一致（阶段序优先）。

    旧端点 ``GET /api/tracker`` 给 MAX_LIST_LIMIT（500）兜底并随列表下发漏斗统计；
    本端点让历史记录超过 500 条之后**仍然全部可达**。行 DTO 与旧列表同用
    :func:`_track_brief`：note / evidence 只带预览，全文走详情端点。**声明在
    ``/{track_id}`` 之前**：字面量段必须排在参数段前面（同 ``/export`` 的理由）。

    ``job_id``（RF-11）：岗位详情「该岗位的投递进度」深链带的过滤；不传时行为不变。

    ``sort`` / ``order``（R13）：排序字段与方向，缺省等于改造前的次序。五个键的取值
    见 ``services/tracker_query.TRACK_SORT_KEYS``；**非法值回落默认而不是 422**——
    手改坏的 URL 应该"按默认次序看"，不是撞一页错误。
    """
    if status and status not in STATUSES:
        raise HTTPException(status_code=422, detail="未知的进度状态")
    records, total = list_tracks_page(
        db,
        status=status,
        keyword=keyword,
        page=page,
        page_size=page_size,
        job_id=job_id,
        hide_collected_jobs=hide_collected_jobs,
        sort=sort,
        order=order,
    )
    # CR-19：一次批查询补「最近一次已联系」，进度行据此显示「已联系 · 11-25」。
    contacted = latest_contacted_at(db, [int(item.id) for item in records])
    # 整改 #7：一次批查询补「岗位名能点去哪」（只读派生，不写库）。两处都是整页一次，
    # 不随行数增长；匹配规则见 services/tracker_job_link.py。
    job_links = resolve_job_links(db, records)
    return Page(
        items=[
            _track_brief(item, contacted.get(item.id), job_links.get(int(item.id)))
            for item in records
        ],
        total=total,
    )


@router.get("/stats", response_model=TrackStatsOut)
def read_track_stats(
    status: str = Query(default=""),
    keyword: str = Query(default=""),
    job_id: int | None = Query(default=None),
    hide_collected_jobs: bool = Query(default=False),
    db: Session = Depends(get_db),
):
    """只取漏斗统计（P1-2）：``summarize`` 本就是 SQL 聚合，独立成端点后画漏斗
    不必再拖 500 行列表大响应。过滤口径与列表共用；状态取值校验同列表。
    ``job_id``（PR-13）：岗位深链时统计与列表同口径，不再出现"列表是一家公司、
    漏斗是全部岗位"的分裂。
    **声明在 ``/{track_id}`` 之前**（同 ``/export`` 的理由）。
    """
    if status and status not in STATUSES:
        raise HTTPException(status_code=422, detail="未知的进度状态")
    return TrackStatsOut(
        **summarize(
            db,
            status=status,
            keyword=keyword,
            job_id=job_id,
            hide_collected_jobs=hide_collected_jobs,
        )
    )


@router.get("/overview", response_model=TrackOverviewOut)
def read_track_overview(
    keyword: str = Query(default=""),
    job_id: int | None = Query(default=None),
    hide_collected_jobs: bool = Query(default=False),
    date: str = Query(default=""),
    db: Session = Depends(get_db),
):
    """顶部概览：基础范围（关键词 + 岗位 + 采集开关，**不带 status**）的漏斗统计、
    五站代表样本与今日待办预览。**声明在 ``/{track_id}`` 之前**（字面量段先注册）。

    ``date`` 为客户端本机日期（``YYYY-MM-DD``，严格校验，非法 422）；缺省服务端今天。
    """
    day = _parse_query_date(date) if date.strip() else _today()
    return build_overview(
        db,
        keyword=keyword,
        job_id=job_id,
        hide_collected_jobs=hide_collected_jobs,
        date_value=day,
    )


@router.get("/today", response_model=Page[TrackSampleOut])
def read_track_today(
    keyword: str = Query(default=""),
    job_id: int | None = Query(default=None),
    hide_collected_jobs: bool = Query(default=False),
    date: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=TODAY_PAGE_SIZE, ge=1, le=100),
    db: Session = Depends(get_db),
):
    """今日待办分页：基础范围 + 排除 rejected + ``next_action_date`` 等于当天；
    忽略日程当前 status 筛选。口径与 overview 的 ``today_items`` 同源。
    **声明在 ``/{track_id}`` 之前**（同 ``/overview`` 的理由）。
    """
    day = _parse_query_date(date) if date.strip() else _today()
    rows, total = list_today(
        db,
        keyword=keyword,
        job_id=job_id,
        hide_collected_jobs=hide_collected_jobs,
        date_value=day,
        page=page,
        page_size=page_size,
    )
    return Page(items=[TrackSampleOut.model_validate(row) for row in rows], total=total)


add_action_route(router, tracker_actions()["create_application_track"])


@router.get("/export")
def export_tracks(
    format: str = Query(default="csv", pattern="^(csv|json)$"),
    status: str = Query(default=""),
    keyword: str = Query(default=""),
    job_id: int | None = Query(default=None),
    hide_collected_jobs: bool = Query(default=False),
    db: Session = Depends(get_db),
):
    """导出当前筛选条件下的进度记录。

    CSV 走 ``StreamingResponse``（2026-10-12 万级数据优化）：行由
    ``iter_tracks`` 惰性按批取、``iter_csv_chunks`` 逐行产出，端点不再
    fetchall + 全内存拼一个几十 MB 的字符串；产物与旧的 ``to_csv`` 字节级一致
    （BOM、表头、行序、``\\r\\n`` 行尾都不变）。JSON 保持一次性拼装：它的
    ``总数`` 字段需要全量计数、indent=2 的嵌套结构逐条重排缩进容易出字节差，
    流式化收益低风险高，如实不切。

    ``job_id``（PR-13）：岗位深链时导出与列表/统计同口径——只导出该岗位的
    进度记录，不再把全部岗位混进同一个文件。

    FastAPI ≥ 0.106 保证 generator 依赖（``get_db``）在响应发送完成后才清理，
    流式 generator 消费期间请求 session 仍然可用。
    """
    if status and status not in STATUSES:
        raise HTTPException(status_code=422, detail="未知的进度状态")
    # 文件名里的条数需要先知道总数：count 与流式读是两次查询，但排序/过滤口径
    # 完全一致（同一份 _filtered_query + _stage_ordered），语义不会漂移。
    total = count_tracks(
        db,
        status=status,
        keyword=keyword,
        job_id=job_id,
        hide_collected_jobs=hide_collected_jobs,
    )
    if format == "json":
        records = list_tracks(
            db,
            status=status,
            keyword=keyword,
            job_id=job_id,
            hide_collected_jobs=hide_collected_jobs,
            limit=None,
        )
        assert len(records) == total  # 同口径两次查询必须一致；漂移即 bug
        content, media_type, suffix = to_json(records), "application/json; charset=utf-8", "json"
    else:
        # text/csv 不带 charset 时 Excel 会按本地编码猜，中文列名直接变乱码；
        # 内容里的 BOM 再兜一层（见 services/tracker.iter_csv_chunks）。
        media_type, suffix = "text/csv; charset=utf-8", "csv"
        content = iter_csv_chunks(
            iter_tracks(
                db,
                status=status,
                keyword=keyword,
                job_id=job_id,
                hide_collected_jobs=hide_collected_jobs,
            )
        )
    stamp = str(total)
    filename = f"求职进度-{stamp}条.{suffix}"
    headers = {"Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}"}
    if isinstance(content, str):
        return Response(content, media_type=media_type, headers=headers)
    return StreamingResponse(content, media_type=media_type, headers=headers)


add_action_route(router, tracker_actions()["get_application_track"])


@router.get("/{track_id}/deliveries", response_model=list[DeliverySummary])
def list_track_deliveries(track_id: int, db: Session = Depends(get_db)):
    """一条进度记录的交付快照（PR-09）：从岗位/进度进入对应 delivery 的入口。

    快照的外键 SET NULL、冗余目的地列自持：原简历被删后这里的摘要仍然可读
    （摘要不含正文，正文走 ``/api/resumes/deliveries/{id}`` 详情/下载）。
    进度不存在/已删 → 404，与详情接口同一口径。
    """
    if track_or_none(db, track_id) is None:
        raise HTTPException(status_code=404, detail="进度记录不存在或已被删除")
    return [
        DeliverySummary.model_validate(item) for item in list_track_delivery_records(db, track_id)
    ]


add_action_route(router, registered_action("update_application_track"), route_path="/{track_id}")


def save_track(track_id: int, payload: TrackUpdate, db: Session = Depends(get_db)):
    """整份替换一条进度记录（实现见 ``services.tracker.save_track_record``）。"""
    result = save_track_record(db, track_id, payload)
    if result is None:
        raise HTTPException(status_code=404, detail="进度记录不存在或已被删除")
    return result


@router.patch("/{track_id}/status", response_model=TrackOut)
def patch_track_status(track_id: int, payload: TrackStatusPatch, db: Session = Depends(get_db)):
    """就地改一条进度记录的状态（整改 #15）。

    与 ``PUT /{track_id}`` 的区别是**只碰 status（+ 可选 status_date）**：状态胶囊点一下
    就发这个请求，不会拿本地旧快照覆盖用户刚改的备注/简历关联，也不会撞上"内外简历互斥"
    这类整份替换才有的校验。

    同状态 → 200 + 原记录，不写事件（幂等，见 ``services.tracker.set_track_status``）；
    非法状态/日期 → 422（由 ``TrackStatusPatch`` 校验）；记录不存在或已软删 → 404。

    路由位置：``/{track_id}/status`` 是两段路径，与 ``/{track_id}`` 不冲突，
    但为可读性紧跟在 PUT 之后（``services/actions`` 的契约不覆盖这个新写入口）。
    """
    record = track_or_none(db, track_id)
    if record is None:
        raise HTTPException(status_code=404, detail="进度记录不存在或已被删除")
    return track_out(set_track_status(db, record, payload.status, payload.status_date))


@router.patch("/{track_id}/quick-fields", response_model=TrackOut)
def patch_track_quick_fields(
    track_id: int, payload: TrackQuickFieldsPatch, db: Session = Depends(get_db)
):
    """就地改「阶段说明 / 下一步 / 截止日期」（#13 快速编辑卡）。

    第三个窄端点（第一个是 ``/status``，第二个是整份 PUT）：卡片上的 Popover 只提交
    这三个字段，**不碰** status / job_id / resume_id / channel / link / applied_at——
    所以不会触发整份校验，也不会用本地旧快照覆盖别人刚改的字段。

    三条口径与 ``services.tracker.set_track_quick_fields`` 一致：

    - 三个字段整体覆盖，三个都空 = 清掉这条记录的待办信息（只有文本没日期也合法）；
    - **不写 ``track_event``**：时间线只记阶段变化，改一句说明不是一次迁移；
    - 记录不存在或已软删 → 404（与详情、状态端点同一口径）。

    非法长度/日期 → 422（由 ``TrackQuickFieldsPatch`` 校验：stage_note ≤64、
    next_action ≤255、日期必须是真实的 ``YYYY-MM-DD``）。
    """
    record = track_or_none(db, track_id)
    if record is None:
        raise HTTPException(status_code=404, detail="进度记录不存在或已被删除")
    return track_out(set_track_quick_fields(db, record, payload))


@router.delete("/{track_id}", status_code=204)
def remove_track(track_id: int, db: Session = Depends(get_db)):
    if not delete_track(db, track_id):
        raise HTTPException(status_code=404, detail="进度记录不存在或已被删除")
    return None
