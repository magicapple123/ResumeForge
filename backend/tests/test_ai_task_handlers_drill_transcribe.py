# SPDX-License-Identifier: Apache-2.0
"""Q-10 面试域 handler 的第二批（#15 深挖 / #28 语音转写）。

与 ``test_ai_task_handlers_interview.py`` 共用 ``ai_task_interview_support`` 里的替身与
轮询小工具；分文件只是为了两个测试文件都留在 500 行预算内。
"""

from __future__ import annotations

import asyncio
import base64
from typing import Any

from app.models.ai_task import AI_TASK_KIND_DRILL_ANSWER, AI_TASK_KIND_TRANSCRIBE
from app.models.claim import VERIFICATION_CONFIRMED
from app.models.interview import InterviewSession
from app.schemas.asr import AsrSettings
from app.services import ai_task_handlers_drill as handlers_drill  # noqa: F401 - 导入即注册
from app.services import ai_task_handlers_transcribe as transcribe_handlers
from app.services.drill import ai_task_units as drill_units
from app.services.llm.base import BaseLLMProvider
from tests.ai_task_interview_support import (
    _cancel_and_wait,
    _create_task,
    _HangingProvider,
    _JsonProvider,
    _reset_runner,  # noqa: F401 - pytest 通过模块命名空间发现 autouse fixture
    _wait,
    _wait_progress,
    _wait_thread_exited,
)

# ===== #15 面试深挖 =====

_DRILL_PLAN = {
    "intent": "验证个人边界",
    "required_evidence": ["说清两条召回路径各自的分工"],
    "followup_triggers": ["只罗列名词"],
    "stop_condition": "证据齐了就结束",
    "question": "为什么用混合召回？",
}

_DRILL_VERDICT_FOLLOWUP = {
    "status": "partial",
    "evidence_found": ["说明了分工"],
    "missing": ["没有说明本人负责的范围"],
    "contradictions": [],
    "feedback": "还差个人边界",
    "done": False,
    "action": "followup",
    "followup_kind": "responsibility",
    "question": "这块具体是谁写的？",
}

_DRILL_VERDICT_DONE = {
    "status": "verified",
    "evidence_found": ["说明了分工", "说明了个人范围"],
    "missing": [],
    "contradictions": [],
    "feedback": "讲得清楚",
    "done": True,
    "action": "finish_claim",
    "followup_kind": "",
    "question": "",
}

_DRILL_REVIEW = {
    "review": {"covered": "问了 1 条主张", "verified_summary": "一条讲得清", "gaps_summary": ""},
    "actions": [],
    "rehearsal": [],
}


def _open_drill(client, monkeypatch, provider: BaseLLMProvider, **payload) -> int:
    """用接口开一场深挖（第一题由 provider 生成），返回会话 id。"""
    claim = client.post(
        "/api/claims",
        json={
            "title": "检索接口",
            "category": "项目经历",
            "subject": "检索平台",
            "source_fact": "负责检索接口的实现与联调。",
            "candidate_wording": "实现检索接口并联调上线",
            "responsibility_level": "负责模块",
            "verification_status": VERIFICATION_CONFIRMED,
            "boundary": "接口由本人实现。",
            "sources": [{"type": "link", "location": "x", "public": True}],
        },
    )
    assert claim.status_code == 201, claim.text
    # handler 侧的 provider 由深挖任务单元解析（服务层不得 import 路由层）。
    monkeypatch.setattr(drill_units, "get_llm_config", lambda _db: provider.config)
    monkeypatch.setattr(drill_units, "create_provider", lambda _config: provider)
    monkeypatch.setattr("app.api.drill.get_llm_config", lambda _db: provider.config)
    monkeypatch.setattr("app.api.drill.create_provider", lambda _config: provider)
    response = client.post("/api/drill", json={"max_questions": 2, **payload})
    assert response.status_code == 201, response.text
    return int(response.json()["id"])


def test_drill_answer_handler_returns_followup(monkeypatch, client, db_session):
    provider = _JsonProvider([_DRILL_PLAN, _DRILL_VERDICT_FOLLOWUP])
    session_id = _open_drill(client, monkeypatch, provider)

    task_id = _create_task(
        client,
        AI_TASK_KIND_DRILL_ANSWER,
        {"session_id": session_id, "answer": "因为关键词召回不够。"},
        "深挖追问",
    )
    done = _wait(client, task_id, "succeeded")

    result = done["result_ref"]
    assert result["status"] == "partial"
    assert result["missing"] == ["没有说明本人负责的范围"]
    assert result["finished"] is False
    # 追问仍然在这条任务里生成并落库：切页回来看到的是"当前这一问"。
    assert result["session"]["pending"]["question"] == "这块具体是谁写的？"


def test_drill_answer_handler_finishes_and_writes_review(monkeypatch, client, db_session):
    provider = _JsonProvider([_DRILL_PLAN, _DRILL_VERDICT_DONE, _DRILL_REVIEW])
    session_id = _open_drill(client, monkeypatch, provider, max_questions=1)

    task_id = _create_task(
        client,
        AI_TASK_KIND_DRILL_ANSWER,
        {"session_id": session_id, "answer": "两条召回路径分工是……"},
    )
    done = _wait(client, task_id, "succeeded")

    result = done["result_ref"]
    assert result["finished"] is True
    assert result["session"]["status"] == "finished"
    assert result["session"]["review"]["covered"] == "问了 1 条主张"


def test_drill_answer_handler_cancel_interrupts_model_call(monkeypatch, client, db_session):
    session_id = _open_drill(client, monkeypatch, _JsonProvider([_DRILL_PLAN]))
    monkeypatch.setattr(drill_units, "create_provider", lambda _config: _HangingProvider())

    task_id = _create_task(
        client,
        AI_TASK_KIND_DRILL_ANSWER,
        {"session_id": session_id, "answer": "因为关键词召回不够。"},
    )
    _wait_progress(client, task_id, 20)
    _cancel_and_wait(client, task_id)
    _wait_thread_exited(task_id)

    db_session.expire_all()
    stored = db_session.get(InterviewSession, session_id)  # noqa: F841 - 会话仍可读
    from app.models.drill import DrillSession

    drill = db_session.get(DrillSession, session_id)
    # 取消发生在判定之前：这场深挖仍在进行（判定没写、下一题也没生成）。
    assert drill is not None and drill.status == "active"


# ===== #28 语音转写 =====

_AUDIO = b"RIFF" + b"\x00" * 64


def _asr_runtime(**overrides) -> AsrSettings:
    values = {
        "base_url": "http://asr.local/v1",
        "api_key": "sk-test",
        "model": "whisper-1",
        "protocol": "openai",
    }
    values.update(overrides)
    return AsrSettings(**values)


def _configure_asr(monkeypatch, *, runtime: AsrSettings | None = None, transcribe=None) -> list:
    """把语音配置与转写客户端换成桩，返回被调用参数（校验 payload → 请求体的映射）。"""
    calls: list[dict[str, Any]] = []
    runtime = runtime or _asr_runtime()

    async def fake_transcribe(**kwargs):
        calls.append(kwargs)
        if transcribe is not None:
            return await transcribe(**kwargs)
        return "这段是转写出来的文字"

    monkeypatch.setattr(transcribe_handlers, "get_asr_runtime_settings", lambda _db: runtime)
    monkeypatch.setattr(transcribe_handlers, "transcribe_audio", fake_transcribe)
    # 计量是旁路：测试不落账，避免给用量表造噪声。
    monkeypatch.setattr(transcribe_handlers, "_record_usage", lambda *_a, **_k: None)
    return calls


def test_transcribe_handler_returns_text_and_maps_payload(monkeypatch, client):
    calls = _configure_asr(monkeypatch)
    audio = base64.b64encode(_AUDIO).decode()

    task_id = _create_task(
        client,
        AI_TASK_KIND_TRANSCRIBE,
        {
            "audio_base64": audio,
            "content_type": "audio/wav",
            "language": "zh",
            "duration_ms": 3200,
        },
        "语音转写",
    )
    done = _wait(client, task_id, "succeeded")

    assert done["result_ref"]["text"] == "这段是转写出来的文字"
    assert done["result_ref"]["provider_host"] == "asr.local"
    # payload 的字段真的落到了上游请求上（音频字节、类型与语言都没丢）。
    assert calls[0]["content"] == _AUDIO
    assert calls[0]["content_type"] == "audio/wav"
    assert calls[0]["language"] == "zh"


def test_transcribe_handler_rejects_when_asr_not_configured(monkeypatch, client):
    _configure_asr(monkeypatch, runtime=_asr_runtime(api_key=""))

    task_id = _create_task(
        client,
        AI_TASK_KIND_TRANSCRIBE,
        {"audio_base64": base64.b64encode(_AUDIO).decode(), "duration_ms": 1200},
    )
    done = _wait(client, task_id, "failed")
    assert "未配置语音服务" in done["error"]


def test_transcribe_handler_cancel_interrupts_upstream_request(monkeypatch, client):
    async def hanging(**_kwargs):
        await asyncio.sleep(3600)
        return ""  # pragma: no cover - 被取消后不可达

    _configure_asr(monkeypatch, transcribe=hanging)

    task_id = _create_task(
        client,
        AI_TASK_KIND_TRANSCRIBE,
        {"audio_base64": base64.b64encode(_AUDIO).decode(), "duration_ms": 1200},
    )
    _wait_progress(client, task_id, 30)
    _cancel_and_wait(client, task_id)
    # 上游请求真的被打断（执行线程退出），不是只把任务行改成 canceled。
    _wait_thread_exited(task_id)
