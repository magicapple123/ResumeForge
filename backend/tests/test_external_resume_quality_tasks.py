# SPDX-License-Identifier: Apache-2.0
"""Q3 外部简历的两个任务入口（``external_resume_rewrite`` / ``external_resume_risk``）。

验收两条：**结果真的跟着 result_ref 回去**（外部简历 id 字段，绝不写 resume_id），
以及**取消真的打断模型调用**（只改数据库状态不算取消）。
"""

from __future__ import annotations

import asyncio
import json
import time
from typing import Any

import pytest
from app.models.ai_task import (
    AI_TASK_KIND_EXTERNAL_RESUME_REWRITE,
    AI_TASK_KIND_EXTERNAL_RESUME_RISK,
)
from app.models.job import Job
from app.schemas.setting import LLMConfig
from app.services import ai_task_handlers_external_quality as handlers
from app.services.ai_task_runner import reset_ai_task_runner
from app.services.llm.base import BaseLLMProvider

TASK_PATH = "/api/ai-tasks"


@pytest.fixture(autouse=True)
def _reset_runner():
    yield
    reset_ai_task_runner()


def _config() -> LLMConfig:
    return LLMConfig(base_url="http://fake", api_key="fake", model="fake-model")


class _HangingProvider(BaseLLMProvider):
    def __init__(self) -> None:
        super().__init__(_config())

    async def chat(self, messages: list[dict], *, thinking: bool = True) -> str:
        await asyncio.sleep(3600)
        return "{}"  # pragma: no cover - 被取消后不可达

    async def stream_chat(self, messages: list[dict]):  # pragma: no cover - 未使用
        yield ""


class _JsonProvider(BaseLLMProvider):
    def __init__(self, payload: dict[str, Any]) -> None:
        super().__init__(_config())
        self.payload = payload

    async def chat(self, messages: list[dict], *, thinking: bool = True) -> str:
        return json.dumps(self.payload, ensure_ascii=False)

    async def stream_chat(self, messages: list[dict]):  # pragma: no cover - 未使用
        yield ""


def _configured(monkeypatch, provider: BaseLLMProvider) -> None:
    monkeypatch.setattr(handlers, "get_llm_config", lambda _db: provider.config)
    monkeypatch.setattr(handlers, "create_provider", lambda _config: provider)


def _job(db_session) -> Job:
    job = Job(
        title="后端开发工程师",
        company="示例公司",
        description="负责服务端接口开发与性能优化",
        requirements="三年以上 Python 经验",
    )
    db_session.add(job)
    db_session.commit()
    db_session.refresh(job)
    return job


def _external(client, text: str, *, job_id: int | None = None) -> dict:
    data = {"job_id": str(job_id)} if job_id is not None else {}
    response = client.post(
        "/api/external-resumes",
        files={"file": ("resume.txt", text.encode(), "text/plain")},
        data=data,
    )
    assert response.status_code == 201, response.text
    return response.json()


def _scan_png(client) -> dict:
    response = client.post(
        "/api/external-resumes",
        files={"file": ("scan.png", b"\x89PNG\r\n\x1a\n" + b"0" * 16, "image/png")},
    )
    assert response.status_code == 201, response.text
    return response.json()


def _create_task(client, kind: str, payload: dict[str, Any]) -> int:
    response = client.post(TASK_PATH, json={"kind": kind, "payload": payload, "label": ""})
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


def _cancel_and_wait(client, task_id: int, timeout: float = 10.0) -> dict[str, Any]:
    started = time.monotonic()
    response = client.post(f"{TASK_PATH}/{task_id}/cancel")
    assert response.status_code == 200, response.text
    done = _wait(client, task_id, "canceled", timeout=timeout)
    assert time.monotonic() - started < 5.0
    return done


# ===== 岗位化建议 =====


def test_external_rewrite_returns_suggestions_with_external_id(monkeypatch, client, db_session):
    job = _job(db_session)
    record = _external(client, "张三 负责接口开发 性能优化 30%", job_id=job.id)
    _configured(
        monkeypatch,
        _JsonProvider(
            {
                "suggestions": [
                    {
                        "priority": "high",
                        "issue": "没有写到接口开发",
                        "suggestion": "补上接口 QPS 与所用框架",
                        "fragment": "负责接口开发",
                    }
                ]
            }
        ),
    )

    task_id = _create_task(
        client, AI_TASK_KIND_EXTERNAL_RESUME_REWRITE, {"external_resume_id": record["id"]}
    )
    done = _wait(client, task_id, "succeeded")

    ref = done["result_ref"]
    # 外部简历的落点标识只能是 external_resume_id：写 resume_id 会让通知跳到另一份简历。
    assert ref["external_resume_id"] == record["id"]
    assert "resume_id" not in ref
    assert ref["job_id"] == job.id
    assert ref["suggestions"][0]["fragment"] == "负责接口开发"


def test_external_rewrite_no_text_fails_with_precondition_message(monkeypatch, client):
    record = _scan_png(client)
    _configured(monkeypatch, _JsonProvider({"suggestions": []}))

    task_id = _create_task(
        client, AI_TASK_KIND_EXTERNAL_RESUME_REWRITE, {"external_resume_id": record["id"]}
    )
    done = _wait(client, task_id, "failed")
    assert done["error"] == "这份简历没有提取到文字，无法生成岗位化建议"


def test_external_rewrite_cancel_interrupts_model_call(monkeypatch, client, db_session):
    job = _job(db_session)
    record = _external(client, "张三 负责接口开发", job_id=job.id)
    _configured(monkeypatch, _HangingProvider())

    task_id = _create_task(
        client, AI_TASK_KIND_EXTERNAL_RESUME_REWRITE, {"external_resume_id": record["id"]}
    )
    _wait_progress(client, task_id, 25)
    done = _cancel_and_wait(client, task_id)
    assert done["result_ref"] is None


# ===== 风险扫描 =====


def test_external_risk_returns_report_with_external_id(client):
    # 「精通」是绝对化表述，本地规则一定能抓到：不配模型也能断言"有结果"。
    record = _external(client, "张三\n精通 Python 服务端开发")

    task_id = _create_task(
        client, AI_TASK_KIND_EXTERNAL_RESUME_RISK, {"external_resume_id": record["id"]}
    )
    done = _wait(client, task_id, "succeeded")

    ref = done["result_ref"]
    assert ref["external_resume_id"] == record["id"]
    assert "resume_id" not in ref
    assert ref["risk_scan"]["points"], ref
    # 外部 id 绝不进入内部字段（撞号会让面板挂错简历）。
    assert ref["risk_scan"]["resume_id"] == 0


def test_external_risk_no_text_fails(client):
    record = _scan_png(client)

    task_id = _create_task(
        client, AI_TASK_KIND_EXTERNAL_RESUME_RISK, {"external_resume_id": record["id"]}
    )
    done = _wait(client, task_id, "failed")
    assert done["error"] == "这份简历没有提取到文字，无法进行风险扫描"


def test_external_risk_cancel_interrupts_model_call(monkeypatch, client):
    record = _external(client, "张三\n精通 Python 服务端开发\n负责接口开发")
    _configured(monkeypatch, _HangingProvider())

    task_id = _create_task(
        client, AI_TASK_KIND_EXTERNAL_RESUME_RISK, {"external_resume_id": record["id"]}
    )
    _wait_progress(client, task_id, 25)
    done = _cancel_and_wait(client, task_id)
    assert done["error"] == "已取消"


def test_external_kinds_are_registered():
    from app.services.ai_task_registry import get_ai_task_handler

    for kind in (AI_TASK_KIND_EXTERNAL_RESUME_REWRITE, AI_TASK_KIND_EXTERNAL_RESUME_RISK):
        assert get_ai_task_handler(kind) is not None, kind
