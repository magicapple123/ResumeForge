# SPDX-License-Identifier: Apache-2.0
"""AI 任务 handler 测试的公共替身与轮询小工具（Q-10 面试域）。

文件名不带 ``test_``：它不是用例集，只是被 ``tests/test_ai_task_handlers_interview.py``
与 ``tests/test_ai_task_handlers_drill_transcribe.py`` 共用的夹具（后者是为了让每个
测试文件都留在 500 行预算内而按 kind 域拆出来的）。
"""

from __future__ import annotations

import asyncio
import json
import time
from typing import Any

import pytest
from app.models.interview import InterviewMessage, InterviewSession
from app.schemas.setting import LLMConfig
from app.services import ai_task_handlers_interview as handlers
from app.services.ai_task_runner import get_ai_task_runner, reset_ai_task_runner
from app.services.llm.base import BaseLLMProvider

TASK_PATH = "/api/ai-tasks"


@pytest.fixture(autouse=True)
def _reset_runner():
    yield
    reset_ai_task_runner()


def _config() -> LLMConfig:
    return LLMConfig(base_url="http://fake", api_key="fake", model="fake-model")


class _HangingProvider(BaseLLMProvider):
    """``chat`` 永远不返回：验挂起的模型调用能被跨线程取消打断。"""

    def __init__(self) -> None:
        super().__init__(_config())

    async def chat(self, messages: list[dict], *, thinking: bool = True) -> str:
        await asyncio.sleep(3600)
        return "{}"  # pragma: no cover - 被取消后不可达

    async def stream_chat(self, messages: list[dict]):  # pragma: no cover - 未使用
        yield ""


class _JsonProvider(BaseLLMProvider):
    """返回一段预设 JSON 的假模型（可给多条，按顺序消费）。"""

    def __init__(self, payload: dict[str, Any] | list[dict[str, Any]]) -> None:
        super().__init__(_config())
        self.payloads = payload if isinstance(payload, list) else [payload]

    async def chat(self, messages: list[dict], *, thinking: bool = True) -> str:
        # 多段脚本按顺序消费；只剩一段时重复用它（单步用例的写法不用改）。
        payload = self.payloads.pop(0) if len(self.payloads) > 1 else self.payloads[0]
        return json.dumps(payload, ensure_ascii=False)

    async def stream_chat(self, messages: list[dict]):  # pragma: no cover - 未使用
        yield ""


def _configured(monkeypatch, provider: BaseLLMProvider) -> None:
    monkeypatch.setattr(handlers, "get_llm_config", lambda _db: provider.config)
    monkeypatch.setattr(handlers, "create_provider", lambda _config: provider)


def _session(db, messages: list[tuple[str, str]] | None = None, **overrides) -> InterviewSession:
    values: dict[str, Any] = {
        "title": "后端开发 模拟面试",
        "job_title": "后端开发工程师",
        "company": "示例公司",
        "interview_type": "技术面",
        "difficulty": "中级",
        "rounds": 3,
    }
    values.update(overrides)
    session = InterviewSession(**values)
    db.add(session)
    db.commit()
    db.refresh(session)
    for role, content in messages if messages is not None else [("interviewer", "请先做自我介绍")]:
        session.messages.append(
            InterviewMessage(session_id=session.id, role=role, content=content, context={})
        )
    db.commit()
    db.refresh(session)
    return session


def _create_task(client, kind: str, payload: dict[str, Any], label: str = "") -> int:
    response = client.post(TASK_PATH, json={"kind": kind, "payload": payload, "label": label})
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


def _wait_thread_exited(task_id: int, timeout: float = 3.0) -> None:
    """取消后执行线程真的退出（不是只把任务行改成 canceled）。"""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if not get_ai_task_runner().is_running(task_id):
            return
        time.sleep(0.05)
    raise AssertionError(f"任务 {task_id} 取消后执行线程仍未退出")
