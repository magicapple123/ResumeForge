# SPDX-License-Identifier: Apache-2.0
"""ISSUE-001：进度列表隐藏「岗位采集」在架岗位记录的后端过滤口径。

五类记录正反用例（见 ``CONTRACT.md`` §7）：

1. 显式关联「岗位采集」在架岗位 → **隐藏**；
2. 显式关联「官网采集」在架岗位 → 保留；
3. 显式关联其它来源（手动/文本识别等）在架岗位 → 保留；
4. 关联已软删的采集岗位 → 保留（岗位软删不参与隐藏）；
5. ``job_id`` 为空 → 保留（SQL 三值逻辑下必须显式放行 NULL）。

反证（守卫真的守得住）：
- 去掉 ``job_id IS NULL`` 放行：第 5 类未关联岗位的记录会被一并藏掉，本文件第 5 类用例变红；
- 去掉采集岗位子查询：第 1 类采集记录会漏出来，本文件第 1 类用例变红。
"""

from __future__ import annotations

from datetime import datetime
from urllib.parse import unquote

from app.database import SessionLocal
from app.models.job import Job
from app.models.profile import utcnow
from app.models.tracker import ApplicationTrack, normalize_key

PAGE_URL = "/api/tracker/page"
COLLECT = "岗位采集"
OFFICIAL = "官网采集"


def _job(db, *, company, source):
    job = Job(title="后端开发", company=company, recognition_source=source)
    db.add(job)
    db.commit()
    return job


def _track(db, *, company, job_id, minute=0):
    moment = datetime(2026, 12, 24, 9, 0, minute)
    row = ApplicationTrack(
        company=company,
        title="后端开发",
        company_key=normalize_key(company),
        title_key=normalize_key("后端开发"),
        status="applied",
        applied_at="2026-12-20",
        next_action_date="",
        next_action="跟进",
        job_id=job_id,
        created_at=moment,
        updated_at=moment,
    )
    db.add(row)
    db.commit()
    return row


def _dataset(db_session):
    with SessionLocal() as db:
        collect = _job(db, company="采集公司", source=COLLECT)  # ① 隐藏
        official = _job(db, company="官网公司", source=OFFICIAL)  # ② 保留
        manual = _job(db, company="手动公司", source="")  # ③ 保留
        dead = _job(db, company="已删采集公司", source=COLLECT)  # ④ 软删保留
        dead.deleted_at = utcnow()
        db.commit()

        _track(db, company="采集公司", job_id=collect.id)
        _track(db, company="官网公司", job_id=official.id)
        _track(db, company="手动公司", job_id=manual.id)
        _track(db, company="已删采集公司", job_id=dead.id)
        _track(db, company="自由投递", job_id=None)  # ⑤ NULL 放行
    return {
        "collect": collect,
        "official": official,
        "manual": manual,
        "dead": dead,
    }


def _companies(payload: dict) -> set[str]:
    return {row["company"] for row in payload["items"]}


def test_default_filter_shows_all_five_classes(client, db_session):
    """不传开关：行为与从前一致，五类全部可见。"""
    _dataset(db_session)
    payload = client.get(PAGE_URL, params={"page_size": 100}).json()
    assert payload["total"] == 5
    assert _companies(payload) == {
        "采集公司",
        "官网公司",
        "手动公司",
        "已删采集公司",
        "自由投递",
    }


def test_hide_collected_hides_only_live_collected_job(client, db_session):
    _dataset(db_session)
    payload = client.get(PAGE_URL, params={"hide_collected_jobs": True, "page_size": 100}).json()
    assert payload["total"] == 4
    visible = _companies(payload)
    assert "采集公司" not in visible  # ① 隐藏
    assert "官网公司" in visible  # ② 官网采集保留
    assert "手动公司" in visible  # ③ 其它来源保留
    assert "已删采集公司" in visible  # ④ 软删岗位保留
    assert "自由投递" in visible  # ⑤ NULL 放行


def test_hide_collected_combined_with_status(client, db_session):
    """隐藏开关与 status 自由组合：交集口径。"""
    refs = _dataset(db_session)
    # 把手动公司那条改成 rejected，验证 status 过滤与隐藏同时生效。
    with SessionLocal() as db:
        rows = db.query(ApplicationTrack).filter(ApplicationTrack.company == "手动公司").all()
        rows[0].status = "rejected"
        db.commit()

    applied = client.get(
        PAGE_URL,
        params={"hide_collected_jobs": True, "status": "applied", "page_size": 100},
    ).json()
    assert applied["total"] == 3
    assert "手动公司" not in _companies(applied)
    # 采集公司虽也是 applied，但被隐藏开关排除。
    assert "采集公司" not in _companies(applied)
    assert refs["collect"].id is not None


def test_hide_collected_combined_with_keyword(client, db_session):
    _dataset(db_session)
    payload = client.get(
        PAGE_URL,
        params={"hide_collected_jobs": True, "keyword": "公司", "page_size": 100},
    ).json()
    # 「自由投递」不含关键词「公司」，与隐藏开关之外再被关键词过滤掉。
    assert payload["total"] == 3
    assert "采集公司" not in _companies(payload)


def test_hide_collected_combined_with_job_id(client, db_session):
    refs = _dataset(db_session)
    payload = client.get(
        PAGE_URL,
        params={"hide_collected_jobs": True, "job_id": refs["collect"].id},
    ).json()
    # 显式关联到采集岗位的那条被隐藏；按 job_id 深链也不该漏出来。
    assert payload["total"] == 0


def test_stats_same_caliber_as_page(client, db_session):
    _dataset(db_session)
    stats = client.get("/api/tracker/stats", params={"hide_collected_jobs": True}).json()
    assert stats["total"] == 4


def test_export_json_count_and_filename_match_filter(client, db_session):
    _dataset(db_session)
    resp = client.get("/api/tracker/export", params={"format": "json", "hide_collected_jobs": True})
    payload = resp.json()
    assert payload["总数"] == 4
    companies = {row["公司"] for row in payload["记录"]}
    assert "采集公司" not in companies
    assert "自由投递" in companies
    disposition = unquote(resp.headers["Content-Disposition"])
    assert "求职进度-4条.json" in disposition


def test_export_csv_rows_and_filename_match_filter(client, db_session):
    _dataset(db_session)
    resp = client.get("/api/tracker/export", params={"format": "csv", "hide_collected_jobs": True})
    body = resp.content.decode("utf-8-sig")
    data_lines = [line for line in body.splitlines() if line and not line.startswith("公司,")]
    assert len(data_lines) == 4
    companies = {line.split(",", 1)[0] for line in data_lines}
    assert "采集公司" not in companies
    assert "已删采集公司" in companies
    disposition = unquote(resp.headers["Content-Disposition"])
    assert "求职进度-4条.csv" in disposition
