# SPDX-License-Identifier: Apache-2.0
"""深链定位（#38）：``GET /api/jobs/{job_id}/position`` 必须与列表逐字同源。

核心断言不是"接口返回了页码"，而是**按名次算出的那一页里，这条岗位真的在**。
"""

from datetime import datetime

from app.models.job import Job


def _list_ids(client, **params) -> list[int]:
    payload = client.get("/api/jobs", params=params).json()
    return [item["id"] for item in payload["items"]]


def test_position_matches_list_order_across_pages(client, db_session):
    jobs = []
    for index in range(23):
        job = Job(
            title=f"岗位{index:02d}",
            company="测试公司",
            created_at=datetime(2026, 1, 1, 0, 0, index),
            updated_at=datetime(2026, 1, 1, 0, 0, index),
        )
        jobs.append(job)
    db_session.add_all(jobs)
    db_session.commit()

    # 列表第 1 页与第 3 页的 id 顺序，才是"名次"的唯一权威。
    page_one = _list_ids(client, page=1, page_size=10)
    page_three = _list_ids(client, page=3, page_size=10)
    assert len(page_one) == 10 and len(page_three) == 3

    for position, job_id in enumerate(page_one, start=1):
        body = client.get(f"/api/jobs/{job_id}/position", params={"page_size": 10}).json()
        assert body == {"position": position, "page": 1, "total": 23}
    for position, job_id in enumerate(page_three, start=21):
        body = client.get(f"/api/jobs/{job_id}/position", params={"page_size": 10}).json()
        assert body == {"position": position, "page": 3, "total": 23}


def test_position_respects_the_same_filters_as_the_list(client, db_session):
    keep = Job(title="留下的", company="A", status="开放中")
    drop = Job(title="被筛掉的", company="B", status="已关闭")
    db_session.add_all([keep, drop])
    db_session.commit()

    body = client.get(
        f"/api/jobs/{keep.id}/position", params={"status": "开放中", "page_size": 10}
    ).json()
    assert body == {"position": 1, "page": 1, "total": 1}

    # 被筛选条件排除 → null（前端据此给「清除筛选并定位」，不是 404）。
    assert (
        client.get(
            f"/api/jobs/{drop.id}/position", params={"status": "开放中", "page_size": 10}
        ).json()
        is None
    )


def test_position_returns_none_for_soft_deleted_job(client, db_session):
    job = Job(title="已删除", company="A")
    db_session.add(job)
    db_session.commit()
    assert client.delete(f"/api/jobs/{job.id}").status_code == 204

    response = client.get(f"/api/jobs/{job.id}/position", params={"page_size": 10})
    assert response.status_code == 200
    assert response.json() is None


def test_position_reuses_id_tiebreaker_for_same_posted_date(client, db_session):
    """同一天发布的岗位（posted_at 精确到日撞在一起）也必须稳定可复现。"""
    same_day = "2026-11-20T10:00:00"
    rows = [Job(title=f"同日光{index}", company="A", posted_at=same_day) for index in range(5)]
    db_session.add_all(rows)
    db_session.commit()

    listed = _list_ids(client, sort="posted_desc", page_size=10)
    positions = [
        client.get(
            f"/api/jobs/{job_id}/position", params={"sort": "posted_desc", "page_size": 10}
        ).json()["position"]
        for job_id in listed
    ]
    assert positions == list(range(1, len(listed) + 1))
