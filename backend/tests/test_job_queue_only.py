# SPDX-License-Identifier: Apache-2.0
"""ISSUE-005：queue_only「仅投递队列」隐藏岗位——广场可见性、发布回广场、队列清理。

覆盖：
- 岗位广场列表/筛选排除隐藏岗位；按 id 读取仍能取到隐藏岗位；
- 「转为岗位广场」翻转 queue_only=False，幂等，缺失回 None；
- 移出队列时：无引用的隐藏岗位连同自动数据一并清理，有引用或可见岗位保留。
"""

from app.models.apply import ApplyQueueItem
from app.models.job import JOB_STATUS_OPEN, Job
from app.models.referral import Referral
from app.services.apply._queue import remove_queue_item
from app.services.job.job_queries import filtered_query, jobs_by_ids
from app.services.job.job_service import publish_to_square
from app.services.stats import dashboard_stats


def _job(db_session, **overrides) -> Job:
    data = {
        "title": "后端开发",
        "company": "A公司",
        "source": "BOSS直聘",
        "source_url": "https://www.zhipin.com/job/1",
        "status": JOB_STATUS_OPEN,
    }
    data.update(overrides)
    job = Job(**data)
    db_session.add(job)
    db_session.commit()
    return job


def _enqueue(db_session, job: Job) -> ApplyQueueItem:
    item = ApplyQueueItem(
        job_id=job.id,
        job_title=job.title,
        company=job.company,
        sort_order=1,
        status="pending",
    )
    db_session.add(item)
    db_session.commit()
    return item


def test_square_list_excludes_hidden_job(db_session):
    visible = _job(db_session, title="可见岗位")
    hidden = _job(db_session, title="仅队列岗位", queue_only=True)

    rows = filtered_query(db_session, "", "", "", None, "").all()

    ids = {row.id for row in rows}
    assert visible.id in ids
    assert hidden.id not in ids


def test_jobs_by_ids_still_reads_hidden_job(db_session):
    hidden = _job(db_session, title="仅队列岗位", queue_only=True)

    rows, missing = jobs_by_ids(db_session, [hidden.id])

    assert missing == []
    assert [row.id for row in rows] == [hidden.id]


def test_publish_to_square_flips_hidden_flag(db_session):
    hidden = _job(db_session, title="仅队列岗位", queue_only=True)

    published = publish_to_square(db_session, hidden.id)

    assert published is not None
    assert published.queue_only is False
    # 幂等：再调一次仍是可见，不报错。
    again = publish_to_square(db_session, hidden.id)
    assert again is not None
    assert again.queue_only is False


def test_publish_to_square_returns_none_for_missing(db_session):
    assert publish_to_square(db_session, 99999) is None


def test_remove_queue_item_cleans_hidden_job_without_references(db_session):
    hidden = _job(db_session, title="仅队列岗位", queue_only=True)
    item = _enqueue(db_session, hidden)

    remove_queue_item(db_session, item.id)

    assert db_session.query(ApplyQueueItem).count() == 0
    assert db_session.query(Job).filter(Job.id == hidden.id).count() == 0


def test_remove_queue_item_keeps_hidden_job_with_reference(db_session):
    hidden = _job(db_session, title="仅队列岗位", queue_only=True)
    item = _enqueue(db_session, hidden)
    db_session.add(Referral(job_id=hidden.id, job_title=hidden.title, company=hidden.company))
    db_session.commit()

    remove_queue_item(db_session, item.id)

    assert db_session.query(ApplyQueueItem).count() == 0
    retained = db_session.query(Job).filter(Job.id == hidden.id).one()
    assert retained.queue_only is True


def test_remove_queue_item_keeps_visible_job(db_session):
    visible = _job(db_session, title="可见岗位", queue_only=False)
    item = _enqueue(db_session, visible)

    remove_queue_item(db_session, item.id)

    assert db_session.query(ApplyQueueItem).count() == 0
    retained = db_session.query(Job).filter(Job.id == visible.id).one()
    assert retained.id == visible.id


def test_publish_endpoint_flips_and_returns_200(client, db_session):
    hidden = _job(db_session, title="仅队列岗位", queue_only=True)

    response = client.post(f"/api/jobs/{hidden.id}/publish-to-square")

    assert response.status_code == 200, response.text
    assert response.json()["queue_only"] is False


def test_publish_endpoint_returns_404_for_missing(client):
    response = client.post("/api/jobs/99999/publish-to-square")

    assert response.status_code == 404


def test_stats_counts_exclude_hidden_jobs(db_session):
    _job(db_session, title="可见岗位", favorite=True)
    _job(db_session, title="仅队列岗位", queue_only=True, favorite=True)

    stats = dashboard_stats(db_session)

    assert stats.job_count == 1
    assert stats.open_job_count == 1
    assert stats.favorite_job_count == 1
    assert len(stats.latest_jobs) == 1
