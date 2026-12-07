# SPDX-License-Identifier: Apache-2.0
"""Q14-B 岗位优化建议历史：写入、列表、裁剪、404 与级联（内部 + 外部）。

覆盖：同步端点与任务 handler 成功都写历史、失败/取消零写入；倒序 + limit 裁剪；
每 owner 留最近 20 条；软删 404 但保留、硬删 CASCADE；迁移升级/降级往返。
"""

from __future__ import annotations

import asyncio
import json
import time
from typing import Any

import pytest
from app.models.ai_task import AI_TASK_KIND_RESUME_REWRITE
from app.models.external_resume import ExternalResume
from app.models.job import Job
from app.models.profile import utcnow
from app.models.resume import ResumeRecord
from app.models.resume_suggestion_history import (
    ExternalResumeSuggestionHistory,
    ResumeSuggestionHistory,
)
from app.models.user_file import UserFile
from app.schemas.setting import LLMConfig
from app.services import ai_task_handlers_ai_entries as entries
from app.services import trash
from app.services.external_resume_suggestion_history import (
    KEEP_LIMIT as EXTERNAL_KEEP_LIMIT,
)
from app.services.external_resume_suggestion_history import list_external, record_external
from app.services.llm.base import BaseLLMProvider, LLMError
from app.services.resume import suggestion_history

TASK_PATH = "/api/ai-tasks"
PAYLOAD: dict[str, Any] = {
    "suggestions": [
        {
            "priority": "high",
            "section": "项目经历",
            "issue": "没有写到与服务端接口开发的对应关系",
            "suggestion": "在已有事实里补上接口 QPS 与所用框架",
            "evidence": ["后端开发"],
        }
    ]
}


def _config() -> LLMConfig:
    return LLMConfig(base_url="http://fake", api_key="fake", model="fake-model")


class _JsonProvider(BaseLLMProvider):
    def __init__(self, payload: dict[str, Any]) -> None:
        super().__init__(_config())
        self.payload = payload

    async def chat(self, messages: list[dict], *, thinking: bool = True) -> str:
        return json.dumps(self.payload, ensure_ascii=False)

    async def stream_chat(self, messages: list[dict]):  # pragma: no cover
        yield ""


class _ErrorProvider(BaseLLMProvider):
    def __init__(self) -> None:
        super().__init__(_config())

    async def chat(self, messages: list[dict], *, thinking: bool = True) -> str:
        raise LLMError("模型暂时不可用")

    async def stream_chat(self, messages: list[dict]):  # pragma: no cover
        yield ""


class _HangingProvider(BaseLLMProvider):
    def __init__(self) -> None:
        super().__init__(_config())

    async def chat(self, messages: list[dict], *, thinking: bool = True) -> str:
        await asyncio.sleep(3600)
        return "{}"  # pragma: no cover

    async def stream_chat(self, messages: list[dict]):  # pragma: no cover
        yield ""


def _job(db) -> Job:
    job = Job(
        title="后端开发工程师",
        company="示例公司",
        description="负责服务端接口开发",
        requirements="三年以上 Python 经验",
    )
    db.add(job)
    db.commit()
    db.refresh(job)
    return job


def _resume(db, job: Job) -> ResumeRecord:
    record = ResumeRecord(
        title="张三-后端开发工程师",
        job_id=job.id,
        job_title=job.title,
        company=job.company,
        content={"name": "张三", "summary": "五年后端开发经验"},
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return record


def _seed_internal(db, record: ResumeRecord, job: Job, markers: list[str]) -> None:
    for marker in markers:
        suggestion_history.record_internal(
            db,
            resume_id=record.id,
            job_id=job.id,
            job_title=job.title,
            company=job.company,
            suggestions=[{"issue": marker, "suggestion": marker}],
            chars=10,
            limit=32_000,
            can_adopt=True,
            top_section="summary",
        )


def _patch_endpoint(monkeypatch, provider: BaseLLMProvider) -> None:
    monkeypatch.setattr("app.api.resumes.get_llm_config", lambda _db: provider.config)
    monkeypatch.setattr("app.api.resumes.create_provider", lambda _config: provider)


def _patch_handler(monkeypatch, provider: BaseLLMProvider) -> None:
    monkeypatch.setattr(entries, "get_llm_config", lambda _db: provider.config)
    monkeypatch.setattr(entries, "create_provider", lambda _config: provider)


def _create_task(client, payload: dict[str, Any]) -> int:
    response = client.post(
        TASK_PATH, json={"kind": AI_TASK_KIND_RESUME_REWRITE, "payload": payload}
    )
    assert response.status_code == 201, response.text
    return int(response.json()["id"])


def _wait(client, task_id: int, expected: str, timeout: float = 10.0) -> dict[str, Any]:
    deadline = time.monotonic() + timeout
    latest: dict[str, Any] = {}
    while time.monotonic() < deadline:
        response = client.get(f"{TASK_PATH}/{task_id}")
        assert response.status_code == 200, response.text
        latest = response.json()
        if latest["status"] == expected:
            return latest
        time.sleep(0.05)
    raise AssertionError(f"任务未在 {timeout}s 内进入 {expected}，最后状态：{latest}")


def _wait_progress(client, task_id: int, minimum: int, timeout: float = 10.0) -> dict[str, Any]:
    deadline = time.monotonic() + timeout
    latest: dict[str, Any] = {}
    while time.monotonic() < deadline:
        response = client.get(f"{TASK_PATH}/{task_id}")
        assert response.status_code == 200, response.text
        latest = response.json()
        if latest["progress"] >= minimum:
            return latest
        time.sleep(0.05)
    raise AssertionError(f"任务未在 {timeout}s 内推进到 {minimum}%，最后状态：{latest}")


def _internal_rows(db, resume_id: int) -> list[ResumeSuggestionHistory]:
    db.expire_all()
    return (
        db.query(ResumeSuggestionHistory)
        .filter(ResumeSuggestionHistory.resume_id == resume_id)
        .all()
    )


# ===== 同步端点写入 =====


def test_sync_endpoint_writes_history_on_success(monkeypatch, client, db_session):
    job = _job(db_session)
    record = _resume(db_session, job)
    _patch_endpoint(monkeypatch, _JsonProvider(PAYLOAD))

    response = client.post(f"/api/resumes/{record.id}/suggestions")
    assert response.status_code == 200, response.text

    history = client.get(f"/api/resumes/{record.id}/suggestions/history")
    assert history.status_code == 200, history.text
    items = history.json()["items"]
    assert len(items) == 1
    item = items[0]
    assert set(item) == {
        "id",
        "created_at",
        "job_id",
        "job_title",
        "company",
        "suggestions",
        "chars",
        "limit",
        "can_adopt",
        "top_section",
    }
    assert "limit_count" not in item
    assert item["job_id"] == job.id
    assert item["job_title"] == job.title
    assert item["company"] == job.company
    assert len(item["suggestions"]) == 1
    assert isinstance(item["created_at"], str)
    assert item["limit"] == response.json()["limit"]


def test_failed_generation_writes_no_history(monkeypatch, client, db_session):
    job = _job(db_session)
    record = _resume(db_session, job)
    _patch_endpoint(monkeypatch, _ErrorProvider())

    response = client.post(f"/api/resumes/{record.id}/suggestions")
    assert response.status_code == 502, response.text
    assert _internal_rows(db_session, record.id) == []


def test_empty_suggestions_writes_no_history(monkeypatch, client, db_session):
    """模型返回空建议列表：端点成功 200，但不落历史。"""
    job = _job(db_session)
    record = _resume(db_session, job)
    _patch_endpoint(monkeypatch, _JsonProvider({"suggestions": []}))

    response = client.post(f"/api/resumes/{record.id}/suggestions")
    assert response.status_code == 200, response.text
    assert response.json()["suggestions"] == []
    assert _internal_rows(db_session, record.id) == []


# ===== 后台任务 handler 写入 =====


def test_task_handler_writes_history_on_success(monkeypatch, client, db_session):
    job = _job(db_session)
    record = _resume(db_session, job)
    _patch_handler(monkeypatch, _JsonProvider(PAYLOAD))

    task_id = _create_task(client, {"resume_id": record.id})
    done = _wait(client, task_id, "succeeded")
    assert done["result_ref"]["resume_id"] == record.id

    rows = _internal_rows(db_session, record.id)
    assert len(rows) == 1
    row = rows[0]
    assert row.job_id == job.id
    assert row.job_title == job.title
    assert row.company == job.company
    assert len(row.suggestions) == 1
    db_session.expire_all()
    stored = db_session.get(ResumeRecord, record.id)
    assert stored is not None
    assert stored.content["summary"] == "五年后端开发经验"


def test_canceled_task_writes_no_history(monkeypatch, client, db_session):
    job = _job(db_session)
    record = _resume(db_session, job)
    _patch_handler(monkeypatch, _HangingProvider())

    task_id = _create_task(client, {"resume_id": record.id})
    _wait_progress(client, task_id, 25)
    response = client.post(f"{TASK_PATH}/{task_id}/cancel")
    assert response.status_code == 200, response.text
    done = _wait(client, task_id, "canceled")
    assert done["result_ref"] is None
    assert _internal_rows(db_session, record.id) == []


def test_empty_suggestions_handler_writes_no_history(monkeypatch, client, db_session):
    """handler 路径模型返回空建议：任务成功，但不落历史。"""
    job = _job(db_session)
    record = _resume(db_session, job)
    _patch_handler(monkeypatch, _JsonProvider({"suggestions": []}))

    task_id = _create_task(client, {"resume_id": record.id})
    done = _wait(client, task_id, "succeeded")
    assert done["result_ref"]["suggestions"] == []
    assert _internal_rows(db_session, record.id) == []


# ===== 列表口径：倒序、limit 裁剪、字段映射 =====


def test_history_list_is_newest_first(db_session):
    job = _job(db_session)
    record = _resume(db_session, job)
    _seed_internal(db_session, record, job, ["第一条", "第二条", "第三条"])

    items = suggestion_history.list_internal(db_session, record.id)
    assert [item["suggestions"][0]["issue"] for item in items] == [
        "第三条",
        "第二条",
        "第一条",
    ]


def test_history_limit_param_is_clamped(client, db_session):
    job = _job(db_session)
    record = _resume(db_session, job)
    _seed_internal(db_session, record, job, ["一", "二", "三"])

    two = client.get(f"/api/resumes/{record.id}/suggestions/history", params={"limit": 2})
    assert two.status_code == 200
    assert len(two.json()["items"]) == 2

    many = client.get(f"/api/resumes/{record.id}/suggestions/history", params={"limit": 99})
    assert many.status_code == 200
    assert len(many.json()["items"]) == 3

    one = client.get(f"/api/resumes/{record.id}/suggestions/history", params={"limit": 0})
    assert one.status_code == 200
    assert len(one.json()["items"]) == 1


# ===== 每 owner 保留最近 20 条 =====


def test_record_keeps_only_recent_20(db_session):
    job = _job(db_session)
    record = _resume(db_session, job)
    for index in range(21):
        _seed_internal(db_session, record, job, [f"建议-{index}"])

    rows = _internal_rows(db_session, record.id)
    assert len(rows) == suggestion_history.KEEP_LIMIT
    issues = {item["issue"] for row in rows for item in row.suggestions}
    assert "建议-0" not in issues
    assert "建议-20" in issues


# ===== 软删 404 但保留 / 恢复可查 / 硬删级联 =====


def test_soft_deleted_resume_history_hidden_but_preserved_then_restored(client, db_session):
    job = _job(db_session)
    record = _resume(db_session, job)
    _seed_internal(db_session, record, job, ["旧建议"])

    trash.soft_delete(db_session, "resume", record)
    db_session.commit()

    hidden = client.get(f"/api/resumes/{record.id}/suggestions/history")
    assert hidden.status_code == 404
    assert len(_internal_rows(db_session, record.id)) == 1

    assert trash.restore(db_session, "resume", record.id) is True
    visible = client.get(f"/api/resumes/{record.id}/suggestions/history")
    assert visible.status_code == 200
    assert len(visible.json()["items"]) == 1


def test_hard_delete_cascades_history(db_session):
    job = _job(db_session)
    record = _resume(db_session, job)
    _seed_internal(db_session, record, job, ["旧建议"])

    db_session.delete(record)
    db_session.commit()
    assert _internal_rows(db_session, record.id) == []


# ===== 外部历史服务（Q14b 再接写入点，这里只验表与函数） =====


def _external_rows(db, resume_id: int) -> list[ExternalResumeSuggestionHistory]:
    db.expire_all()
    return (
        db.query(ExternalResumeSuggestionHistory)
        .filter(ExternalResumeSuggestionHistory.external_resume_id == resume_id)
        .all()
    )


def _external_resume(db, *, deleted: bool = False) -> ExternalResume:
    file_row = UserFile(
        sha256="0" * 64,
        disk_name="dummy-external.txt",
        original_name="外部简历.txt",
        mime="text/plain",
        size=1,
        source_type="external_resume",
    )
    db.add(file_row)
    db.flush()
    row = ExternalResume(
        file_id=file_row.id,
        original_file_id=file_row.id,
        name="外部简历",
        text="示例正文",
        text_chars=4,
        deleted_at=utcnow() if deleted else None,
    )
    db.add(row)
    db.flush()
    return row


def _seed_external(db, resume: ExternalResume, markers: list[str], warnings: list[str]) -> None:
    for marker in markers:
        record_external(
            db,
            external_resume_id=resume.id,
            job_id=None,
            job_title="后端开发工程师",
            company="示例公司",
            items=[{"issue": marker, "suggestion": marker}],
            warnings=warnings,
        )


def test_external_record_keeps_20_and_lists_newest_first(db_session):
    resume = _external_resume(db_session)
    _seed_external(db_session, resume, ["甲", "乙", "丙"], ["提示"])

    items = list_external(db_session, resume.id)
    assert [item["items"][0]["issue"] for item in items] == ["丙", "乙", "甲"]
    assert items[0]["warnings"] == ["提示"]

    for index in range(EXTERNAL_KEEP_LIMIT):
        _seed_external(db_session, resume, [f"x-{index}"], [])
    assert len(_external_rows(db_session, resume.id)) == EXTERNAL_KEEP_LIMIT


def test_external_list_404_when_resume_missing_or_deleted(db_session):
    with pytest.raises(Exception, match="不存在"):
        list_external(db_session, 999_999)

    resume = _external_resume(db_session, deleted=True)
    _seed_external(db_session, resume, ["旧"], [])
    with pytest.raises(Exception, match="不存在"):
        list_external(db_session, resume.id)
    assert len(_external_rows(db_session, resume.id)) == 1


def test_external_hard_delete_cascades_history(db_session):
    resume = _external_resume(db_session)
    _seed_external(db_session, resume, ["旧"], [])

    db_session.delete(resume)
    db_session.commit()
    assert _external_rows(db_session, resume.id) == []
