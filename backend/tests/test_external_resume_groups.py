# SPDX-License-Identifier: Apache-2.0
"""组级分页（2026-12-04 #2）：`GET /api/external-resumes?group=job`。

外部简历列表从"按文件平铺"改成"按同岗位收拢、默认全部折叠"，于是需要一个**顶层条目**
的分页口径：先应用岗位/关键词过滤，再按「组 + 独立文件」算顶层总数并分页。

钉六件事：

1. 同岗位 ≥2 份有效文件才出组头；单份的岗位与未关联的各自是一条独立文件；
2. 分组按**有效岗位 ID**：同名不同 ID 的岗位仍是两个组；
3. 组头总份数按该岗位**全部有效文件**算，命中份数另计（搜索时两者不同）；
4. 顶层可分页、组内文件不跨页，组内按最近更新倒序；
5. `total` 始终是命中文件数，`top_total` 是顶层条目数——两个数字不能互相代用；
6. 默认 `group=file` 的响应形状不变（既有调用方不受影响）。
"""

from __future__ import annotations

from datetime import datetime, timedelta

import pytest
from app.models.external_resume import ExternalResume
from app.models.job import Job
from app.services import trash

BASE = datetime(2026, 12, 1, 9, 0, 0)


def _upload(client, name: str) -> dict:
    """走真实上传链路建行：`file_id` 是外键，直接插 `ExternalResume` 会撞 FK。"""
    response = client.post(
        "/api/external-resumes",
        files={"file": (name, b"Real resume body", "text/plain")},
    )
    assert response.status_code == 201, response.text
    return response.json()


def _bind(db, resume_id: int, *, job_id=None, updated_at=None, created_at=None) -> None:
    row = db.get(ExternalResume, resume_id)
    assert row is not None
    if job_id is not None:
        row.job_id = job_id
    if created_at is not None:
        row.created_at = created_at
    if updated_at is not None:
        row.updated_at = updated_at
    db.commit()


@pytest.fixture
def records(client, db_session):
    """两个岗位 + 一份未关联：岗位 A 两份、岗位 B 一份。"""
    jobs = [
        Job(title="Agent manager", company="ByteDance"),
        Job(title="Data manager", company="Other"),
    ]
    db_session.add_all(jobs)
    db_session.commit()
    rows = [_upload(client, name) for name in ("alpha.txt", "beta.txt", "gamma.txt", "general.txt")]
    for index, job in enumerate((jobs[0], jobs[0], jobs[1], None)):
        _bind(db_session, rows[index]["id"], job_id=job.id if job else None)
    return jobs, rows


def _units(client, **params) -> dict:
    response = client.get("/api/external-resumes", params={"group": "job", **params})
    assert response.status_code == 200, response.text
    return response.json()


def test_groups_by_job_and_keeps_single_and_unbound_as_files(client, records):
    jobs, rows = records
    body = _units(client)

    assert body["top_total"] == 3
    assert body["total"] == 4
    kinds = [(unit["kind"], unit["job_id"]) for unit in body["units"]]
    assert kinds.count(("group", jobs[0].id)) == 1
    assert ("file", jobs[1].id) in kinds
    assert ("file", None) in kinds

    group = next(unit for unit in body["units"] if unit["kind"] == "group")
    assert group["key"] == f"group:{jobs[0].id}"
    assert {row["id"] for row in group["files"]} == {rows[0]["id"], rows[1]["id"]}
    assert group["total_count"] == 2 and group["matched_count"] == 2
    assert group["job_title"] == "Agent manager"
    assert group["job_company"] == "ByteDance"
    # 独立文件行同样带公司；未关联岗位的公司为空串。
    single = next(unit for unit in body["units"] if unit["kind"] == "file" and unit["job_id"] == jobs[1].id)
    assert single["job_company"] == "Other"
    unbound = next(unit for unit in body["units"] if unit["job_id"] is None)
    assert unbound["job_company"] == ""
    # 组的平铺 `items` 与 units 里的文件是同一批（旧调用方读 items 不会读错）。
    assert {row["id"] for row in body["items"]} == {row["id"] for row in rows}


def test_same_title_different_ids_stay_two_groups(client, db_session):
    jobs = [Job(title="同名岗位", company="A"), Job(title="同名岗位", company="B")]
    db_session.add_all(jobs)
    db_session.commit()
    rows = [_upload(client, f"same-{index}.txt") for index in range(4)]
    for index, job in enumerate((jobs[0], jobs[0], jobs[1], jobs[1])):
        _bind(db_session, rows[index]["id"], job_id=job.id)

    body = _units(client)
    keys = {unit["key"] for unit in body["units"]}
    assert keys == {f"group:{jobs[0].id}", f"group:{jobs[1].id}"}
    assert body["top_total"] == 2


def test_keyword_keeps_the_group_and_counts_matches_separately(client, records):
    jobs, _rows = records
    # 关键词只命中组内一份：组头仍在，用 matched_count 区分"一共几份"。
    body = _units(client, keyword="alpha")
    assert body["top_total"] == 1
    assert body["total"] == 1
    group = body["units"][0]
    assert group["kind"] == "group" and group["job_id"] == jobs[0].id
    assert group["matched_count"] == 1 and group["total_count"] == 2
    assert [row["name"] for row in group["files"]] == ["alpha.txt"]


def test_keyword_in_body_text_still_groups(client, records):
    body = _units(client, keyword="Real resume body")
    assert body["top_total"] == 3 and body["total"] == 4


def test_top_level_paging_never_splits_a_group(client, db_session):
    job = Job(title="Agent manager", company="ByteDance")
    db_session.add(job)
    db_session.commit()
    rows = [_upload(client, f"grouped-{index}.txt") for index in range(3)]
    for index, row in enumerate(rows):
        _bind(
            db_session,
            row["id"],
            job_id=job.id,
            created_at=BASE + timedelta(minutes=index),
            updated_at=BASE + timedelta(minutes=index),
        )

    first = _units(client, page=1, page_size=1)
    assert first["top_total"] == 1
    assert len(first["units"][0]["files"]) == 3
    # 组内最近更新倒序（时间相同按 id 倒序）。
    names = [row["name"] for row in first["units"][0]["files"]]
    assert names == ["grouped-2.txt", "grouped-1.txt", "grouped-0.txt"]


def test_group_sort_uses_the_latest_value_inside_the_group(client, db_session):
    older = Job(title="A older", company="X")
    newer = Job(title="B newer", company="Y")
    db_session.add_all([older, newer])
    db_session.commit()
    rows = [_upload(client, f"sorted-{index}.txt") for index in range(4)]
    # 岗位 B 的文件更早上传、但最近更新更晚：按「最近更新」排时 B 在前。
    plan = [
        (newer, BASE, BASE + timedelta(days=5)),
        (newer, BASE, BASE + timedelta(days=4)),
        (older, BASE + timedelta(days=3), BASE + timedelta(days=3)),
        (older, BASE + timedelta(days=2), BASE + timedelta(days=2)),
    ]
    for row, (job, created, updated) in zip(rows, plan, strict=True):
        _bind(db_session, row["id"], job_id=job.id, created_at=created, updated_at=updated)

    desc = _units(client, sort="updated_at", order="desc")
    assert [unit["job_id"] for unit in desc["units"]] == [newer.id, older.id]
    asc = _units(client, sort="updated_at", order="asc")
    assert [unit["job_id"] for unit in asc["units"]] == [older.id, newer.id]


def test_group_header_summary_is_the_latest_updated_file(client, db_session):
    job = Job(title="Agent manager", company="ByteDance")
    db_session.add(job)
    db_session.commit()
    rows = [_upload(client, name) for name in ("old.txt", "fresh.txt")]
    _bind(db_session, rows[0]["id"], job_id=job.id, updated_at=BASE)
    _bind(db_session, rows[1]["id"], job_id=job.id, updated_at=BASE + timedelta(days=1))

    unit = _units(client)["units"][0]
    assert unit["latest_name"] == "fresh.txt"
    assert unit["latest_updated_at"].startswith("2026-12-02")


def test_default_mode_keeps_the_flat_contract(client, records):
    body = client.get("/api/external-resumes").json()
    assert body["units"] == [] and body["top_total"] is None
    assert body["total"] == len(body["items"]) == 4


def test_trashed_job_contributes_neither_title_nor_company(client, db_session, records):
    jobs, rows = records
    trash.soft_delete(db_session, "job", jobs[0])
    db_session.commit()

    body = _units(client)
    group = next(unit for unit in body["units"] if unit["kind"] == "group")
    # 岗位进回收站后外连接取不到 Job 行：标题与公司都回落空串，不绕过 live 条件。
    assert group["job_title"] == ""
    assert group["job_company"] == ""
    flat = next(row for row in body["items"] if row["id"] == rows[0]["id"])
    assert flat["job_title"] == "" and flat["job_company"] == ""


def test_invalid_group_value_is_422(client):
    assert client.get("/api/external-resumes", params={"group": "week"}).status_code == 422
