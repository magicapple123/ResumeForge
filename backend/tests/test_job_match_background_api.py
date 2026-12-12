# SPDX-License-Identifier: Apache-2.0
"""岗位批量匹配：孤儿任务回收与 API 入口（从 test_job_match_background 拆出，压行数预算）。"""

from _job_match_batch_helpers import _job, _seed_profile
from app.services.job import job_match_background as background


def test_orphaned_background_task_is_marked_failed(db_session):
    task = background.create_job_match_background_task(db_session, [1], force=False)
    db_session.expire_all()
    current = background.get_job_match_background_task(db_session, task.task_id)
    assert current is not None
    background._write_task(db_session, current.model_copy(update={"status": "running"}))

    background.JobMatchBackgroundRunner().fail_orphaned_task(db_session)

    saved = background.get_job_match_background_task(db_session, task.task_id)
    assert saved is not None
    assert saved.status == "failed"
    assert "上次退出" in saved.error


def test_background_api_creates_task_and_starts_runner(client, db_session, monkeypatch):
    _seed_profile(db_session)
    job = _job(db_session)
    started: list[str] = []

    class FakeRunner:
        def start(self, task_id: str) -> None:
            started.append(task_id)

    monkeypatch.setattr("app.api.job_match.get_job_match_background_runner", lambda: FakeRunner())

    response = client.post(
        "/api/jobs/match-batch-tasks",
        json={"job_ids": [job.id]},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "pending"
    assert started == [body["task_id"]]
    assert client.get("/api/jobs/match-batch-tasks").json()[0]["task_id"] == body["task_id"]
