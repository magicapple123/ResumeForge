# SPDX-License-Identifier: Apache-2.0
"""Q-10 解析域 handler（#20 / #18 / #19 / #23）：**成功落 result_ref** 与 **取消真的停**。

与 ``test_ai_task_handlers_q10.py`` 同一口径。取消用例一律让模型调用挂在 ``await`` 上
（而不是在检查点上等），只有挂在 await 上的调用被 ``ctx.drive`` 跨线程取消打断，
"真取消"才算被验证；``_wait_thread_exited`` 再把"执行线程真的退出"与"只改数据库状态"
区分开。

反证（去掉协作式取消信号后必须变红）：把 handler 里的 ``ctx.drive(...)`` 换成
``asyncio.run(...)``，挂起的调用无法被跨线程打断，``_cancel_and_wait`` 拿不到 ``canceled``。
"""

from __future__ import annotations

import asyncio
import json
import time
from typing import Any

import pytest
from app.models.ai_task import (
    AI_TASK_KIND_EXTERNAL_OCR,
    AI_TASK_KIND_JD_PARSE,
    AI_TASK_KIND_PROFILE_PARSE,
    AI_TASK_KIND_RESEARCH_RUN,
    AI_TASK_KIND_WEBFORM_PARSE,
)
from app.models.external_resume import ExternalResume, ExternalResumeRevision
from app.models.user_file import UserFile
from app.schemas.setting import LLMConfig
from app.services import ai_task_handlers_parse as parse_handlers
from app.services import external_resume_recognize as recognize_service
from app.services import job as job_pkg  # noqa: F401 - 触发子模块可导入
from app.services.ai_task_runner import get_ai_task_runner, reset_ai_task_runner
from app.services.llm.base import BaseLLMProvider
from app.services.ocr.policy import OcrContext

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


def _wait(client, task_id: int, expected: str, timeout: float = 15.0) -> dict[str, Any]:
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


def _wait_progress(client, task_id: int, minimum: int, timeout: float = 15.0) -> dict[str, Any]:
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


def _cancel_and_wait(client, task_id: int, timeout: float = 15.0) -> dict[str, Any]:
    started = time.monotonic()
    response = client.post(f"{TASK_PATH}/{task_id}/cancel")
    assert response.status_code == 200, response.text
    done = _wait(client, task_id, "canceled", timeout=timeout)
    assert time.monotonic() - started < 5.0
    return done


def _wait_thread_exited(task_id: int, timeout: float = 3.0) -> None:
    """取消后确认执行线程真的退出（而不是只把数据库状态改成 canceled）。"""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if not get_ai_task_runner().is_running(task_id):
            return
        time.sleep(0.05)
    raise AssertionError(f"任务 {task_id} 取消后执行线程仍未退出")


# ===== #20 JD 粘贴解析 =====

JD_TEXT = (
    "北京后端开发工程师\n示例科技\n工作职责：负责 Python 服务开发。\n"
    "任职要求：本科及以上学历，熟悉 Python。"
)


def test_jd_parse_handler_returns_drafts_in_result_ref(client, db_session):
    # 没有配置模型：走本地规则解析（与 HTTP 端点同一条兜底），草稿仍必须回来。
    task_id = _create_task(client, AI_TASK_KIND_JD_PARSE, {"text": JD_TEXT}, "岗位解析")
    done = _wait(client, task_id, "succeeded")

    ref = done["result_ref"]
    assert ref["items"], "至少一份岗位草稿"
    assert ref["parse_engine"] == "local"
    assert "后端开发工程师" in ref["items"][0]["title"]
    # 草稿不落库：岗位表没有新增。
    from app.models.job import Job

    db_session.expire_all()
    assert db_session.query(Job).count() == 0


def test_jd_parse_handler_cancel_interrupts_model_call(monkeypatch, client, db_session):
    from app.services.job import job_text_parse_service as job_parse

    monkeypatch.setattr(job_parse, "get_llm_config", lambda _db: _config())
    monkeypatch.setattr(job_parse, "create_provider", lambda _config: _HangingProvider())

    task_id = _create_task(client, AI_TASK_KIND_JD_PARSE, {"text": JD_TEXT})
    _wait_progress(client, task_id, 35)
    _cancel_and_wait(client, task_id)
    _wait_thread_exited(task_id)


# ===== #18 外部简历识别 =====


def _make_external_resume(db_session, *, text: str = "") -> int:
    file_row = UserFile(
        sha256="c" * 64,
        disk_name="missing-external.pdf",
        original_name="外部简历.pdf",
        mime="application/pdf",
        source_type="external_resume",
    )
    db_session.add(file_row)
    db_session.flush()
    record = ExternalResume(
        file_id=file_row.id,
        original_file_id=file_row.id,
        name="外部简历.pdf",
        text=text,
        text_chars=len(text),
    )
    db_session.add(record)
    db_session.commit()
    db_session.refresh(record)
    return int(record.id)


def test_external_ocr_handler_writes_result_and_revision(monkeypatch, client, db_session):
    from app.services.interview.interview_material import ExtractedMaterial

    resume_id = _make_external_resume(db_session)
    material = ExtractedMaterial(
        name="外部简历.pdf", text="张三 后端工程师 三年经验", warnings=[], parser="ocr"
    )

    async def _fake_recognize(*_args, **_kwargs):
        return material

    monkeypatch.setattr(recognize_service, "recognize_source", _fake_recognize)
    monkeypatch.setattr(
        recognize_service, "read_source", lambda _db, _row: ("外部简历.pdf", b"%PDF")
    )
    monkeypatch.setattr(
        "app.services.ocr.policy.load_ocr_context",
        lambda _db: OcrContext(engine="auto", api_key="ocr-key"),
    )

    task_id = _create_task(
        client, AI_TASK_KIND_EXTERNAL_OCR, {"external_resume_id": resume_id}, "扫描件识别"
    )
    done = _wait(client, task_id, "succeeded")

    ref = done["result_ref"]
    assert ref["external_resume_id"] == resume_id
    assert ref["text_chars"] > 0
    assert ref["parser"] == "ocr"
    db_session.expire_all()
    record = db_session.get(ExternalResume, resume_id)
    assert record is not None and "后端工程师" in record.text
    # 识别写出一条 source=recognize 的新版本。
    assert db_session.query(ExternalResumeRevision).count() == 1


def test_external_ocr_handler_rejects_resume_that_already_has_text(client, db_session):
    resume_id = _make_external_resume(db_session, text="已有正文")
    task_id = _create_task(client, AI_TASK_KIND_EXTERNAL_OCR, {"external_resume_id": resume_id})
    done = _wait(client, task_id, "failed")
    assert "已有文字" in done["error"]


def test_external_ocr_handler_cancel_interrupts_model_call(monkeypatch, client, db_session):
    resume_id = _make_external_resume(db_session)

    async def _hanging(*_args, **_kwargs):
        await asyncio.sleep(3600)

    monkeypatch.setattr(recognize_service, "recognize_source", _hanging)
    monkeypatch.setattr(
        recognize_service, "read_source", lambda _db, _row: ("外部简历.pdf", b"%PDF")
    )
    monkeypatch.setattr(
        "app.services.ocr.policy.load_ocr_context",
        lambda _db: OcrContext(engine="auto", api_key="ocr-key"),
    )

    task_id = _create_task(client, AI_TASK_KIND_EXTERNAL_OCR, {"external_resume_id": resume_id})
    _wait_progress(client, task_id, 25)
    _cancel_and_wait(client, task_id)
    _wait_thread_exited(task_id)
    # 取消不落版本：业务表保持原样。
    db_session.expire_all()
    assert db_session.query(ExternalResumeRevision).count() == 0


# ===== #19 个人资料文本解析 =====


PROFILE_TEXT = "张三\n电话：13800000000\n求职意向：后端开发工程师"


def test_profile_parse_handler_returns_sections(client, db_session):
    task_id = _create_task(client, AI_TASK_KIND_PROFILE_PARSE, {"text": PROFILE_TEXT}, "资料识别")
    done = _wait(client, task_id, "succeeded")

    ref = done["result_ref"]
    assert ref["parse_engine"] == "local"
    assert isinstance(ref["sections"], list)
    # 目录草稿里带着 basic_info 这一屏（字段值来自本地规则）。
    assert any(section["key"] == "basic_info" for section in ref["sections"])
    # 识别不写库：资料行仍是默认的那一条（或压根没有），没有字段被写进去。
    from app.models.profile import UserProfile

    db_session.expire_all()
    row = db_session.query(UserProfile).first()
    assert row is None or not (row.name or "").strip()


def test_profile_parse_handler_cancel_interrupts_model_call(monkeypatch, client, db_session):
    from app.services.profile import profile_text_parse

    monkeypatch.setattr(profile_text_parse, "get_llm_config", lambda _db: _config())
    monkeypatch.setattr(profile_text_parse, "create_provider", lambda _config: _HangingProvider())

    task_id = _create_task(client, AI_TASK_KIND_PROFILE_PARSE, {"text": PROFILE_TEXT})
    _wait_progress(client, task_id, 35)
    _cancel_and_wait(client, task_id)
    _wait_thread_exited(task_id)


# ===== #19 网申资料解析 =====

WEBFORM_TEXT = "身高：175cm\n政治面貌：中共党员"


def test_webform_parse_handler_returns_values(client, db_session):
    task_id = _create_task(client, AI_TASK_KIND_WEBFORM_PARSE, {"text": WEBFORM_TEXT}, "网申资料")
    done = _wait(client, task_id, "succeeded")

    ref = done["result_ref"]
    assert ref["values"].get("political_status") == "中共党员"
    # 不写库：网申资料条数为 0。
    from app.models.web_form_profile import WebFormProfileEntry

    db_session.expire_all()
    assert db_session.query(WebFormProfileEntry).count() == 0


def test_webform_parse_handler_cancel_interrupts_model_call(monkeypatch, client, db_session):
    from app.services.webform import extra_profile_parse

    monkeypatch.setattr(extra_profile_parse, "get_llm_config", lambda _db: CONFIGURED_CONFIG())
    monkeypatch.setattr(extra_profile_parse, "create_provider", lambda _config: _HangingProvider())

    task_id = _create_task(client, AI_TASK_KIND_WEBFORM_PARSE, {"text": WEBFORM_TEXT})
    _wait_progress(client, task_id, 35)
    _cancel_and_wait(client, task_id)
    _wait_thread_exited(task_id)


def CONFIGURED_CONFIG() -> LLMConfig:  # noqa: N802 - 测试内小工具，命名跟随被测模块
    return _config()


# ===== #23 公司调研 =====


def test_research_run_handler_returns_result(monkeypatch, client, db_session):
    """调研 handler 复用现成服务：这里只钉"结果随 result_ref 回来 + 落历史"。"""
    from app.services.job import company_research_run

    async def _fake_research(payload, _runtime, *, progress=None):
        if progress is not None:
            progress(60, "正在检索公司资料")
        return {
            "company": payload.company,
            "role": payload.role,
            "deep": payload.deep,
            "cards": [{"kind": "official", "title": "官网", "url": "https://example.com"}],
            "brief": {"status": "ok", "markdown": "一句话结论"},
            "sources": [],
            "notes": [],
            "usage": {"deep": payload.deep, "search_calls": 1},
            "knowledge_entry": {"id": 7},
        }

    monkeypatch.setattr(company_research_run, "run_company_research", _fake_research)
    # handler 内部是按名导入的，必须同时替换 handler 看到的那一份。
    monkeypatch.setattr(
        "app.services.ai_task_handlers_parse.handle_research_run",
        parse_handlers.handle_research_run,
    )

    task_id = _create_task(
        client, AI_TASK_KIND_RESEARCH_RUN, {"company": "示例科技", "role": "后端"}, "公司调研"
    )
    done = _wait(client, task_id, "succeeded")
    ref = done["result_ref"]
    assert ref["company"] == "示例科技"
    assert ref["knowledge_entry_id"] == 7
    assert ref["result"]["brief"]["markdown"] == "一句话结论"


def test_research_run_handler_rejects_empty_company(client, db_session):
    task_id = _create_task(client, AI_TASK_KIND_RESEARCH_RUN, {"company": "  "}, "公司调研")
    done = _wait(client, task_id, "failed")
    assert done["error"]


# ===== 注册表：本轮新 kind 都必须有人认领 =====


def test_parse_kinds_are_registered():
    from app.services.ai_task_registry import get_ai_task_handler

    for kind in (
        AI_TASK_KIND_EXTERNAL_OCR,
        AI_TASK_KIND_JD_PARSE,
        AI_TASK_KIND_PROFILE_PARSE,
        AI_TASK_KIND_RESEARCH_RUN,
        AI_TASK_KIND_WEBFORM_PARSE,
    ):
        assert get_ai_task_handler(kind) is not None, kind
