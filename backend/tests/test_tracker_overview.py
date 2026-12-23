# SPDX-License-Identifier: Apache-2.0
"""ISSUE-015：概览 / 今日待办后端契约（``/overview``、``/today``、详情派生字段）。

口径冻结见 ``D:\\rf_tools\\verify-20261224-T\\CONTRACT.md``。本文件覆盖：

- overview 基础范围计数（不带 status）、七状态全键、0 态；
- ``date`` 跨月/跨年口径与非法日期 422；
- 五站代表样本四档选取规则；
- today 计数 / 预览 / 排序 / 排除规则（rejected、空日期、非当天）；
- hide_collected_jobs 在 overview / today / page / stats / export 同口径；
- 详情派生字段（latest_followup / job_link_id）；
- 今日待办大数量分页；overview 无 N+1。

隐藏采集岗位的五类记录正反用例集中在 ``test_tracker_page_hide_collected_filter.py``。
"""

from __future__ import annotations

from datetime import datetime, timedelta

from app.database import SessionLocal
from app.models.followup import ApplicationFollowUp
from app.models.job import Job
from app.models.tracker import ApplicationTrack, normalize_key

OVERVIEW_URL = "/api/tracker/overview"
TODAY_URL = "/api/tracker/today"
TODAY = "2026-12-24"
BASE_STAMP = datetime(2026, 12, 24, 9, 0, 0)


def _add_track(
    db,
    *,
    company,
    title,
    status="applied",
    applied_at="2026-12-20",
    next_action_date="",
    job_id=None,
    minute=0,
    note="",
) -> ApplicationTrack:
    moment = BASE_STAMP + timedelta(minutes=minute)
    row = ApplicationTrack(
        company=company,
        title=title,
        company_key=normalize_key(company),
        title_key=normalize_key(title),
        status=status,
        applied_at=applied_at,
        next_action_date=next_action_date,
        next_action="跟进",
        note=note,
        job_id=job_id,
        created_at=moment,
        updated_at=moment,
    )
    db.add(row)
    db.commit()
    return row


def _add_job(db, *, title="后端开发", company="A公司", source="") -> Job:
    job = Job(title=title, company=company, recognition_source=source)
    db.add(job)
    db.commit()
    return job


# ===== overview 基础计数 =====


def test_overview_uses_base_scope_without_status(client, db_session):
    """统计不带 status：点阶段筛选日程后，五站计数仍可互相切换。"""
    _add_track(db_session, company="甲", title="后端", status="applied", minute=1)
    _add_track(db_session, company="乙", title="后端", status="interview", minute=2)
    _add_track(db_session, company="丙", title="后端", status="rejected", minute=3)

    payload = client.get(OVERVIEW_URL, params={"date": TODAY}).json()
    assert payload["total"] == 3
    assert payload["status_counts"]["applied"] == 1
    assert payload["status_counts"]["interview"] == 1
    assert payload["status_counts"]["rejected"] == 1
    assert payload["active_count"] == 2
    assert payload["offer_count"] == 0
    assert payload["rejected_count"] == 1


def test_overview_status_counts_have_all_seven_keys(client, db_session):
    """七状态全键，缺省 0；站点不出现空键。"""
    _add_track(db_session, company="甲", title="后端", status="applied")
    payload = client.get(OVERVIEW_URL, params={"date": TODAY}).json()
    assert set(payload["status_counts"]) == {
        "applied",
        "screening",
        "assessment",
        "interview",
        "offer",
        "rejected",
        "unknown",
    }
    assert payload["status_counts"]["offer"] == 0


def test_overview_empty_state_all_counts_zero_and_samples_null(client, db_session):
    """0 态：计数全 0，五站样本全 null，今日待办为空。"""
    payload = client.get(OVERVIEW_URL, params={"date": TODAY}).json()
    assert payload["total"] == 0
    assert payload["today_count"] == 0
    assert payload["today_items"] == []
    for sample in payload["stage_samples"].values():
        assert sample is None


# ===== date 口径：跨月 / 跨年 / 非法 422 =====


def test_overview_month_count_counts_only_same_calendar_month(client, db_session):
    """month_count 按传入日期所在自然月前缀匹配；别月记录不计入。"""
    _add_track(db_session, company="甲", title="后端", applied_at="2026-12-02", minute=1)
    _add_track(db_session, company="乙", title="后端", applied_at="2026-11-30", minute=2)
    _add_track(db_session, company="丙", title="后端", applied_at="2026-12-28", minute=3)

    payload = client.get(OVERVIEW_URL, params={"date": "2026-12-15"}).json()
    assert payload["month_count"] == 2
    other_month = client.get(OVERVIEW_URL, params={"date": "2026-11-15"}).json()
    assert other_month["month_count"] == 1


def test_overview_month_count_crosses_year_boundary(client, db_session):
    """跨年：2025-12 的记录在 2025-12 基准日计入，2026-01 不计入。"""
    _add_track(db_session, company="甲", title="后端", applied_at="2025-12-31")
    payload = client.get(OVERVIEW_URL, params={"date": "2025-12-20"}).json()
    assert payload["month_count"] == 1
    next_year = client.get(OVERVIEW_URL, params={"date": "2026-01-05"}).json()
    assert next_year["month_count"] == 0


def test_overview_invalid_date_shape_and_calendar_day_return_422(client, db_session):
    for bad in ("abc", "2026/12/24", "2026-02-31", "2026-13-01", ""):
        resp = client.get(OVERVIEW_URL, params={"date": bad})
        # 空串走"缺省今天"，不算非法；其余非法形状/日历日都要 422。
        if bad:
            assert resp.status_code == 422, bad
            assert "detail" in resp.json()


def test_today_invalid_date_returns_422(client, db_session):
    resp = client.get(TODAY_URL, params={"date": "2026-02-31"})
    assert resp.status_code == 422


# ===== 五站代表样本四档选取 =====


def test_sample_prefers_future_deadline_first(client, db_session):
    """规则 2：同状态先取 next_action_date >= 今天的第一条（未来截止）。"""
    with SessionLocal() as db:
        _add_track(
            db,
            company="甲",
            title="后端",
            status="applied",
            next_action_date="2026-12-20",
            minute=1,
        )  # 历史
        _add_track(
            db,
            company="乙",
            title="后端",
            status="applied",
            next_action_date="2026-12-25",
            minute=2,
        )  # 未来
    payload = client.get(OVERVIEW_URL, params={"date": TODAY}).json()
    assert payload["stage_samples"]["applied"]["company"] == "乙"


def test_sample_falls_back_to_historical_deadline(client, db_session):
    """规则 3：没有未来截止，取第一条 next_action_date 非空（历史截止）。"""
    with SessionLocal() as db:
        _add_track(
            db, company="甲", title="后端", status="screening", next_action_date="", minute=1
        )  # 无日期
        _add_track(
            db,
            company="乙",
            title="后端",
            status="screening",
            next_action_date="2026-12-10",
            minute=2,
        )  # 历史
    payload = client.get(OVERVIEW_URL, params={"date": TODAY}).json()
    assert payload["stage_samples"]["screening"]["company"] == "乙"


def test_sample_falls_back_to_latest_updated_at(client, db_session):
    """规则 4：都没有日期，取 updated_at 最新（并列 id 最新）的那条。"""
    with SessionLocal() as db:
        old = _add_track(db, company="甲", title="后端", status="assessment", minute=1)
        _add_track(db, company="乙", title="后端", status="assessment", minute=5)
        old  # noqa: B018
    payload = client.get(OVERVIEW_URL, params={"date": TODAY}).json()
    assert payload["stage_samples"]["assessment"]["company"] == "乙"


def test_sample_null_when_status_empty(client, db_session):
    """规则 5：该状态 0 条 → null。"""
    payload = client.get(OVERVIEW_URL, params={"date": TODAY}).json()
    assert payload["stage_samples"]["interview"] is None
    assert payload["stage_samples"]["offer"] is None


# ===== 今日待办 =====


def test_today_count_and_items_exclude_rejected_and_non_today(client, db_session):
    with SessionLocal() as db:
        _add_track(
            db, company="甲", title="后端", status="applied", next_action_date=TODAY, minute=1
        )
        _add_track(
            db, company="乙", title="后端", status="rejected", next_action_date=TODAY, minute=2
        )  # rejected 排除
        _add_track(
            db,
            company="丙",
            title="后端",
            status="applied",
            next_action_date="2026-12-23",
            minute=3,
        )  # 非当天
        _add_track(db, company="丁", title="后端", status="offer", next_action_date=TODAY, minute=4)
        _add_track(
            db, company="戊", title="后端", status="applied", next_action_date="", minute=5
        )  # 空日期排除
    payload = client.get(OVERVIEW_URL, params={"date": TODAY}).json()
    assert payload["today_count"] == 2
    # 同日 tiebreak：updated_at 降序（丁 minute=4 在前，甲 minute=1 在后）。
    assert [row["company"] for row in payload["today_items"]] == ["丁", "甲"]


def test_today_items_ordered_by_date_then_updated_at_desc(client, db_session):
    """同日 tiebreak：updated_at 降序（并列 id 降序）。"""
    with SessionLocal() as db:
        _add_track(db, company="甲", title="后端", next_action_date=TODAY, minute=1)
        _add_track(db, company="乙", title="后端", next_action_date=TODAY, minute=9)
    today = client.get(TODAY_URL, params={"date": TODAY}).json()
    # 同日两条：minute=9（乙）更新在前，minute=1（甲）在后。
    assert [row["company"] for row in today["items"]] == ["乙", "甲"]
    assert today["total"] == 2


def test_today_ignores_status_filter(client, db_session):
    """今日待办不随日程当前 status 收窄：只看基础范围 + 非 rejected + 当天。"""
    with SessionLocal() as db:
        _add_track(db, company="甲", title="后端", status="applied", next_action_date=TODAY)
    today = client.get(TODAY_URL, params={"date": TODAY, "status": "offer"}).json()
    assert today["total"] == 1
    assert today["items"][0]["company"] == "甲"


# ===== 同口径：page / stats / export 与 overview 共用隐藏开关 =====


def test_page_and_stats_and_export_respect_hide_collected(client, db_session):
    collected = _add_job(db_session, company="采集公司", source="岗位采集")
    kept = _add_job(db_session, company="官网公司", source="官网采集")
    _add_track(db_session, company="采集公司", title="后端", job_id=collected.id)
    _add_track(db_session, company="官网公司", title="后端", job_id=kept.id)
    _add_track(db_session, company="自由投递", title="后端")

    hidden = client.get("/api/tracker/page", params={"hide_collected_jobs": True}).json()
    assert hidden["total"] == 2
    stats = client.get("/api/tracker/stats", params={"hide_collected_jobs": True}).json()
    assert stats["total"] == 2
    export = client.get(
        "/api/tracker/export", params={"format": "json", "hide_collected_jobs": True}
    ).json()
    assert export["总数"] == 2
    companies = {row["公司"] for row in export["记录"]}
    assert "采集公司" not in companies
    assert "官网公司" in companies
    assert "自由投递" in companies


# ===== 详情派生字段 =====


def test_detail_enriches_latest_followup_and_job_link_id(client, db_session):
    job = _add_job(db_session)
    track = _add_track(db_session, company="A公司", title="后端开发")
    followup = ApplicationFollowUp(
        track_id=track.id, decision="contacted", decided_at=datetime(2026, 12, 20, 10)
    )
    db_session.add(followup)
    db_session.commit()

    detail = client.get(f"/api/tracker/{track.id}").json()
    assert detail["latest_followup"] == "2026-12-20T10:00:00"
    assert detail["job_link_id"] == job.id
    # note / evidence 全文保留，不做列表预览截断。
    assert "note" in detail


def test_detail_missing_returns_404(client, db_session):
    assert client.get("/api/tracker/999999").status_code == 404


# ===== 今日待办大数量分页 =====


def test_today_pagination_beyond_first_page(client, db_session):
    with SessionLocal() as db:
        for index in range(24):
            _add_track(
                db, company=f"公司{index}", title="后端", next_action_date=TODAY, minute=index
            )
    page1 = client.get(TODAY_URL, params={"date": TODAY, "page": 1, "page_size": 12}).json()
    page2 = client.get(TODAY_URL, params={"date": TODAY, "page": 2, "page_size": 12}).json()
    assert page1["total"] == 24
    assert len(page1["items"]) == 12
    assert len(page2["items"]) == 12
    ids1 = {row["id"] for row in page1["items"]}
    ids2 = {row["id"] for row in page2["items"]}
    assert not ids1 & ids2


# ===== overview 无 N+1 =====


def test_overview_statement_count_does_not_grow_with_rows(client, db_session):
    from test_apply_task_detail_queries import _count_statements

    with SessionLocal() as db:
        for index in range(20):
            _add_track(
                db, company=f"公司{index}", title="后端", next_action_date=TODAY, minute=index
            )

    with _count_statements() as statements:
        resp = client.get(OVERVIEW_URL, params={"date": TODAY})
    assert resp.status_code == 200
    # 五站样本各常量次查询（未来/历史/无日期三档）+ 计数/今日计数；条数不随行数增长。
    selects = [sql for sql in statements if "FROM APPLICATION_TRACK" in sql.upper()]
    assert len(selects) <= 20, f"overview 出现 {len(selects)} 条进度查询：\n" + "\n".join(selects)
