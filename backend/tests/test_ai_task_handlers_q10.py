# SPDX-License-Identifier: Apache-2.0
"""Q-10 批次 1 handler：**成功落 result_ref** 与 **取消真的中断模型调用**。

与 ``test_ai_task_handlers.py`` 同一口径：取消用例让模型调用挂住（而不是在检查点上等），
只有挂在 ``await`` 上的调用被 ``ctx.drive`` 跨线程取消打断，"真取消"才算被验证。

反证（去掉协作式取消信号后必须变红）：
- 把 handler 里的 ``ctx.drive(run())`` 换成 ``asyncio.run``，挂起的模型调用无法被跨线程
  打断，``_cancel_and_wait`` 会在 5s 内拿不到 ``canceled`` → 用例变红；
- 或删掉模型调用前的 ``ctx.check_canceled()``，取消检查点失守。
复原后逐字节一致（sha256 相同）。
"""

from __future__ import annotations

import asyncio
import json
import time
from typing import Any

import pytest
from app.models.ai_task import (
    AI_TASK_KIND_AI_POLISH,
    AI_TASK_KIND_CLAIMS_DRAFT,
    AI_TASK_KIND_GREETING_PREVIEW,
    AI_TASK_KIND_MAIL_AI_DRAFT,
    AI_TASK_KIND_QUESTION_BANK,
    AI_TASK_KIND_TRACKER_PARSE,
)
from app.models.job import Job
from app.schemas.setting import LLMConfig
from app.services import ai_task_handlers_q10 as q10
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
    """返回一段预设 JSON 的假模型。"""

    def __init__(self, payload: dict[str, Any]) -> None:
        super().__init__(_config())
        self.payload = payload

    async def chat(self, messages: list[dict], *, thinking: bool = True) -> str:
        return json.dumps(self.payload, ensure_ascii=False)

    async def stream_chat(self, messages: list[dict]):  # pragma: no cover - 未使用
        yield ""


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
    """取消后确认执行线程真的退出（而不是只把数据库状态改成 canceled）。

    这是"真取消"与"只改状态"的可观测分界：``ctx.drive`` 把主 task 登记到可跨线程
    取消的句柄上，取消能打断挂起的模型调用、线程随即退出；若换成 ``asyncio.run``，
    内部 task 藏起来、取消打不到它，线程会一直挂在模型调用上。
    """
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if not get_ai_task_runner().is_running(task_id):
            return
        time.sleep(0.05)
    raise AssertionError(f"任务 {task_id} 取消后执行线程仍未退出")


def _configured(monkeypatch, provider: BaseLLMProvider) -> None:
    monkeypatch.setattr(q10, "get_llm_config", lambda _db: provider.config)
    monkeypatch.setattr(q10, "create_provider", lambda _config: provider)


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


# ===== #24 台账草稿 =====


def test_claims_draft_handler_returns_drafts_in_result_ref(monkeypatch, client, db_session):
    provider = _JsonProvider(
        {
            "claims": [
                {
                    "title": "订单系统后端开发",
                    "subject": "甲公司",
                    "source_fact": "负责订单链路服务端接口",
                    "candidate_wording": "独立负责订单系统后端开发",
                    "responsibility_level": "participated",
                }
            ],
            "notes": ["已提取 1 条"],
        }
    )
    _configured(monkeypatch, provider)

    task_id = _create_task(
        client,
        AI_TASK_KIND_CLAIMS_DRAFT,
        {"category": "项目经历", "subject": "甲公司", "raw_text": "负责订单系统后端开发"},
        "台账草稿",
    )
    done = _wait(client, task_id, "succeeded")

    ref = done["result_ref"]
    assert len(ref["drafts"]) == 1
    assert ref["drafts"][0]["title"] == "订单系统后端开发"
    assert ref["notes"] == ["已提取 1 条"]
    # 草稿不落库：台账表里没有新增条目。
    assert db_session.query(Job).count() == 0


def test_claims_draft_handler_cancel_interrupts_model_call(monkeypatch, client, db_session):
    _configured(monkeypatch, _HangingProvider())

    task_id = _create_task(
        client,
        AI_TASK_KIND_CLAIMS_DRAFT,
        {"category": "项目经历", "raw_text": "负责订单系统后端开发"},
    )
    _wait_progress(client, task_id, 25)
    _cancel_and_wait(client, task_id)
    # 执行线程真的退出（取消打断了挂起的模型调用），不是只改数据库状态。
    _wait_thread_exited(task_id)

    db_session.expire_all()
    # 取消后不写库：没有任何台账条目被创建。
    from app.models.claim import ClaimRecord

    assert db_session.query(ClaimRecord).count() == 0


# ===== #26 求职信预览 =====


def test_greeting_preview_handler_returns_greeting(monkeypatch, client, db_session):
    job = _job(db_session)
    provider = _JsonProvider({"greeting": "您好，我应聘后端开发工程师岗位。"})
    _configured(monkeypatch, provider)

    task_id = _create_task(client, AI_TASK_KIND_GREETING_PREVIEW, {"job_id": job.id}, "求职信预览")
    done = _wait(client, task_id, "succeeded")

    ref = done["result_ref"]
    assert "后端开发工程师" in ref["greeting"]
    assert ref["source"] == "generated"


def test_greeting_preview_handler_cancel_interrupts_model_call(monkeypatch, client, db_session):
    job = _job(db_session)
    _configured(monkeypatch, _HangingProvider())

    task_id = _create_task(client, AI_TASK_KIND_GREETING_PREVIEW, {"job_id": job.id})
    _wait_progress(client, task_id, 25)
    _cancel_and_wait(client, task_id)


# ===== #25 求职进度解析 =====


def test_tracker_parse_handler_returns_previews(monkeypatch, client, db_session):
    provider = _JsonProvider(
        {
            "records": [
                {
                    "company": "甲公司",
                    "title": "后端工程师",
                    "status": "applied",
                    "evidence": "感谢投递",
                }
            ],
            "notes": [],
        }
    )
    _configured(monkeypatch, provider)

    task_id = _create_task(
        client,
        AI_TASK_KIND_TRACKER_PARSE,
        {"source_text": "甲公司 后端工程师 感谢投递", "image_data_urls": []},
        "进度解析",
    )
    done = _wait(client, task_id, "succeeded")

    ref = done["result_ref"]
    # 结果与同步端点 ``POST /tracker/parse`` 同形：合并预览 + 引擎标识。
    assert ref["parse_engine"] == "ai"
    assert len(ref["items"]) == 1
    item = ref["items"][0]
    assert item["record"]["company"] == "甲公司"
    assert item["action"] == "created"
    assert item["reason"], "预览必须说明为什么新增"
    # 兼容旧字段名不再存在：只剩一种形状，前端不会读到两套。
    assert "records" not in ref


def test_tracker_parse_handler_cancel_interrupts_model_call(monkeypatch, client, db_session):
    _configured(monkeypatch, _HangingProvider())

    task_id = _create_task(
        client,
        AI_TASK_KIND_TRACKER_PARSE,
        {"source_text": "甲公司 后端工程师 感谢投递"},
    )
    _wait_progress(client, task_id, 25)
    _cancel_and_wait(client, task_id)


# ===== #17 题库生成 =====


def test_question_bank_handler_returns_groups(monkeypatch, client, db_session):
    job = _job(db_session)
    provider = _JsonProvider(
        {
            "基础题": [
                {"question": "讲一个你主导的项目", "purpose": "考察经历", "answer_hint": "STAR"}
            ],
            "项目深挖题": [],
            "反问HR题": [],
        }
    )
    _configured(monkeypatch, provider)

    task_id = _create_task(
        client,
        AI_TASK_KIND_QUESTION_BANK,
        {"job_id": job.id, "job_text": "后端开发工程师", "resume_text": "", "claims_json": ""},
        "题库生成",
    )
    done = _wait(client, task_id, "succeeded")

    ref = done["result_ref"]
    assert any(group["questions"] for group in ref["groups"])
    # 元信息随结果回来：前端历史记录不必再靠发起时的快照兜底。
    # 显式给了 job_text → 记「临时岗位」且 job_id 置空（与同步端点同一口径）。
    assert ref["job_title"] == "临时岗位"
    assert ref["job_id"] is None


def test_question_bank_handler_cancel_interrupts_model_call(monkeypatch, client, db_session):
    job = _job(db_session)
    _configured(monkeypatch, _HangingProvider())

    task_id = _create_task(
        client,
        AI_TASK_KIND_QUESTION_BANK,
        {"job_id": job.id, "job_text": "后端开发工程师"},
    )
    _wait_progress(client, task_id, 25)
    _cancel_and_wait(client, task_id)


# ===== #16 AI 润色 =====


def test_ai_polish_handler_returns_result(monkeypatch, client, db_session):
    provider = _JsonProvider({"result": "独立负责订单系统的后端开发与性能优化。"})
    _configured(monkeypatch, provider)

    task_id = _create_task(
        client,
        AI_TASK_KIND_AI_POLISH,
        {"text": "负责订单系统后端开发", "instruction": "更专业"},
        "AI 润色",
    )
    done = _wait(client, task_id, "succeeded")

    assert "后端开发" in done["result_ref"]["result"]


def test_ai_polish_handler_cancel_interrupts_model_call(monkeypatch, client, db_session):
    _configured(monkeypatch, _HangingProvider())

    task_id = _create_task(client, AI_TASK_KIND_AI_POLISH, {"text": "负责订单系统后端开发"})
    _wait_progress(client, task_id, 25)
    _cancel_and_wait(client, task_id)


# ===== #21 邮件写信：缺上下文时走服务层结构化降级，结果仍落 result_ref =====


def test_mail_ai_draft_handler_degrades_without_context(client, db_session):
    # 未配置邮件 LLM / 缺少上下文：服务层返回 degraded 草稿，handler 不把它当失败抛掉。
    task_id = _create_task(
        client,
        AI_TASK_KIND_MAIL_AI_DRAFT,
        {"mode": "compose", "to": [], "subject": "面试跟进", "body_text": ""},
        "邮件写信",
    )
    done = _wait(client, task_id, "succeeded")
    ref = done["result_ref"]
    assert ref is not None
    assert "degraded" in ref
    # handler 必须把整份 payload 交给 MailAiDraftIn；忽略 payload 时 subject 会退回空串。
    assert ref["subject"] == "面试跟进"


# ===== 注册表：本轮新 kind 都必须有人认领 =====


def test_q10_kinds_are_registered():
    from app.services.ai_task_registry import get_ai_task_handler

    for kind in (
        AI_TASK_KIND_AI_POLISH,
        AI_TASK_KIND_CLAIMS_DRAFT,
        AI_TASK_KIND_GREETING_PREVIEW,
        AI_TASK_KIND_MAIL_AI_DRAFT,
        AI_TASK_KIND_QUESTION_BANK,
        AI_TASK_KIND_TRACKER_PARSE,
    ):
        assert get_ai_task_handler(kind) is not None, kind
