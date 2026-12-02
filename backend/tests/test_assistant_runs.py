# SPDX-License-Identifier: Apache-2.0
"""#10 助手后台 run 注册表、断流重连（after=seq / Last-Event-ID）、显式取消与启动恢复测试。"""

from __future__ import annotations

import asyncio
import json
import threading
from types import SimpleNamespace

import pytest
from app import database
from app.api.assistant import send_message
from app.models.assistant import ChatMessage
from app.models.llm_usage import LLMUsageRecord
from app.runtime import dataset_scope
from app.schemas.assistant import AssistantMessageCreate
from app.services import datasets as datasets_service
from app.services.assistant import assistant_run_registry as registry_mod
from app.services.assistant.assistant_persistence import (
    INTERRUPTED_MESSAGE_REASON,
    interrupt_orphaned_assistant_messages,
)
from app.services.assistant.assistant_run_registry import get_assistant_run_registry
from app.services.llm.base import LLMDelta
from app.services.llm.usage import build_usage
from app.services.llm.usage_ledger import record_provider_usage
from tests.test_assistant import _configure_llm, _create_conversation, _events
from tests.test_assistant_stream_paths import _EventsProvider


@pytest.fixture(autouse=True)
def _reset_run_registry():
    get_assistant_run_registry().clear_all_for_tests()
    yield
    get_assistant_run_registry().clear_all_for_tests()


def _parse_sse_with_ids(text: str) -> list[tuple[int | None, dict]]:
    """解析 SSE 文本，返回 [(id, payload), ...] 以便校验 id: seq 与 JSON seq。"""
    frames: list[tuple[int | None, dict]] = []
    cur_id: int | None = None
    for line in text.splitlines():
        if not line.strip():
            cur_id = None
            continue
        if line.startswith("id:"):
            val = line[3:].strip()
            cur_id = int(val) if val.isdigit() else None
        elif line.startswith("data:"):
            raw = line[5:].lstrip(" ")
            frames.append((cur_id, json.loads(raw)))
    return frames


@pytest.mark.asyncio
async def test_client_disconnect_keeps_background_run_alive_and_completes(client, monkeypatch):
    """客户端断开只退订、不取消后台任务；回答继续跑完落库为 complete。"""
    _configure_llm(client)
    gate = asyncio.Event()

    class _TwoPartProvider(_EventsProvider):
        async def stream_chat_events(self, messages, tools=None):
            yield LLMDelta(text="第一段")
            await gate.wait()
            yield LLMDelta(text="第二段")

    monkeypatch.setattr("app.api.assistant.create_provider", lambda _c: _TwoPartProvider())
    conv = _create_conversation(client)

    with database.SessionLocal() as db:
        response = await send_message(conv["id"], AssistantMessageCreate(content="长回答"), db)

    stream = response.body_iterator
    first = await anext(stream)
    second = await anext(stream)
    third = await anext(stream)
    assert '"type": "start"' in first
    assert '"type": "context_usage"' in second
    assert '"第一段"' in third
    msg_id = json.loads(first.split("data: ", 1)[1])["assistant_message_id"]

    # 模拟浏览器刷新/关标签：关闭响应迭代器（绝不取消后台 task）。
    await stream.aclose()
    run = get_assistant_run_registry().get_run(msg_id)
    assert run is not None and run.status == "running"

    gate.set()
    await asyncio.wait_for(run.done_event.wait(), timeout=3.0)

    assert run.status == "done"
    assert dataset_scope.leases_pending() == 0
    assistant = client.get(f"/api/assistant/conversations/{conv['id']}").json()["messages"][1]
    assert assistant["status"] == "complete"
    assert assistant["content"] == "第一段第二段"
    assert assistant["error"] == ""


@pytest.mark.asyncio
async def test_reconnect_after_seq_and_last_event_id_replays_missing_only(client, monkeypatch):
    """after=seq 与 Last-Event-ID 均只回放缺失事件，无重复、含 id 与 JSON seq。"""
    _configure_llm(client)
    gate = asyncio.Event()

    class _GatedProvider(_EventsProvider):
        async def stream_chat_events(self, messages, tools=None):
            yield LLMDelta(text="甲")
            await gate.wait()
            yield LLMDelta(text="乙")

    monkeypatch.setattr("app.api.assistant.create_provider", lambda _c: _GatedProvider())
    conv = _create_conversation(client)

    with database.SessionLocal() as db:
        response = await send_message(conv["id"], AssistantMessageCreate(content="测试重连"), db)

    stream = response.body_iterator
    seen_frames = [await anext(stream), await anext(stream), await anext(stream)]
    parsed_init = _parse_sse_with_ids("".join(seen_frames))
    assert [seq for seq, _ in parsed_init] == [1, 2, 3]
    msg_id = parsed_init[0][1]["assistant_message_id"]
    await stream.aclose()

    gate.set()
    run = get_assistant_run_registry().get_run(msg_id)
    assert run is not None
    await asyncio.wait_for(run.done_event.wait(), timeout=3.0)

    # 1) 查询参数 ?after=3 只拿 seq 4(delta 乙) 与 seq 5(done)
    resp_after = client.get(f"/api/assistant/runs/{msg_id}/events?after=3&surface=page")
    assert resp_after.status_code == 200
    frames_after = _parse_sse_with_ids(resp_after.text)
    assert [seq for seq, _ in frames_after] == [4, 5]
    assert [ev["seq"] for _, ev in frames_after] == [4, 5]
    assert [ev["type"] for _, ev in frames_after] == ["delta", "done"]
    assert frames_after[0][1]["text"] == "乙"

    # 2) Last-Event-ID 请求头同样生效
    resp_hdr = client.get(
        f"/api/assistant/runs/{msg_id}/events?surface=page",
        headers={"Last-Event-ID": "3"},
    )
    assert resp_hdr.status_code == 200
    frames_hdr = _parse_sse_with_ids(resp_hdr.text)
    assert [ev["seq"] for _, ev in frames_hdr] == [4, 5]


def test_explicit_cancel_stops_run_and_marks_cancelled(client, monkeypatch):
    """只有显式 POST /runs/{id}/cancel 才中止后台任务并落 cancelled。"""
    _configure_llm(client)
    released = threading.Event()

    class _BlockingProvider(_EventsProvider):
        async def stream_chat_events(self, messages, tools=None):
            yield LLMDelta(text="半截回复")
            await asyncio.to_thread(released.wait, 5.0)
            yield LLMDelta(text="不该出现")  # pragma: no cover

    monkeypatch.setattr("app.api.assistant.create_provider", lambda _c: _BlockingProvider())
    conv = _create_conversation(client)

    msg_id: int | None = None
    with client.stream(
        "POST",
        f"/api/assistant/conversations/{conv['id']}/messages",
        json={"content": "阻塞测试"},
    ) as resp:
        assert resp.status_code == 200
        for line in resp.iter_lines():
            if line.startswith("data: ") and '"type": "start"' in line:
                msg_id = json.loads(line.removeprefix("data: "))["assistant_message_id"]
            if line.startswith("data: ") and '"半截回复"' in line:
                break
    assert msg_id is not None

    # 断开初始 SSE 后 active-run 仍在运行
    active = client.get(f"/api/assistant/conversations/{conv['id']}/active-run").json()
    assert active["message_id"] == msg_id
    assert active["status"] == "running"

    cancel_resp = client.post(f"/api/assistant/runs/{msg_id}/cancel?surface=page")
    released.set()
    assert cancel_resp.status_code == 200
    assert cancel_resp.json() == {"message_id": msg_id, "status": "cancelled", "cancelled": True}
    assert dataset_scope.leases_pending() == 0

    assistant = client.get(f"/api/assistant/conversations/{conv['id']}").json()["messages"][1]
    assert assistant["status"] == "cancelled"
    assert assistant["error"] == "回复已中断"
    assert assistant["content"] == "半截回复"
    assert client.get(f"/api/assistant/conversations/{conv['id']}/active-run").json() is None

    # 取消后再订阅 /events 会收到 cancelled 终态并立即结束
    replay = _parse_sse_with_ids(
        client.get(f"/api/assistant/runs/{msg_id}/events?after=0&surface=page").text
    )
    assert replay[-1][1]["type"] == "cancelled"


@pytest.mark.asyncio
async def test_active_run_tracks_tool_steps_and_validates_surface(client, monkeypatch):
    """active-run 与 /runs/active 统计工具步数；跨 surface 或未知 id 返回 404。"""
    _configure_llm(client)
    gate = asyncio.Event()

    async def fake_execute(db, name, arguments, numberer=None, ctx=None):
        return SimpleNamespace(
            summary="已查岗位", link="/jobs", text="共 0 条", changed=False, sources=[]
        )

    monkeypatch.setattr(
        "app.services.assistant.assistant_tool_exec.execute_tool_async", fake_execute
    )

    class _ToolThenPauseProvider(_EventsProvider):
        def __init__(self):
            self.round = 0

        async def stream_chat_events(self, messages, tools=None):
            self.round += 1
            if self.round == 1:
                yield LLMDelta(
                    tool_calls=[{"id": "c1", "function": {"name": "list_jobs", "arguments": "{}"}}]
                )
            else:
                await gate.wait()
                yield LLMDelta(text="工具查完了")

    monkeypatch.setattr("app.api.assistant.create_provider", lambda _c: _ToolThenPauseProvider())
    conv = _create_conversation(client)

    with database.SessionLocal() as db:
        response = await send_message(conv["id"], AssistantMessageCreate(content="查岗位"), db)

    stream = response.body_iterator
    start_frame = await anext(stream)
    msg_id = _parse_sse_with_ids(start_frame)[0][1]["assistant_message_id"]
    while True:
        chunk = await anext(stream)
        if '"type": "tool"' in chunk:
            break
    await stream.aclose()

    active = client.get(f"/api/assistant/conversations/{conv['id']}/active-run").json()
    assert active["tool_steps"] == 1
    assert active["status"] == "running"
    all_active = client.get("/api/assistant/runs/active?surface=page").json()
    assert [item["message_id"] for item in all_active] == [msg_id]

    # surface / conversation 校验失败返回 404
    assert client.get(f"/api/assistant/runs/{msg_id}/events?surface=floating").status_code == 404
    assert client.post(f"/api/assistant/runs/{msg_id}/cancel?surface=floating").status_code == 404
    assert (
        client.get(f"/api/assistant/runs/{msg_id}/events?conversation_id=999999").status_code == 404
    )
    assert (
        client.get(
            f"/api/assistant/conversations/{conv['id']}/active-run?surface=floating"
        ).status_code
        == 404
    )
    assert client.get("/api/assistant/runs/999999/events").status_code == 404

    gate.set()
    run = get_assistant_run_registry().get_run(msg_id)
    assert run is not None
    await asyncio.wait_for(run.done_event.wait(), timeout=3.0)
    assert client.get("/api/assistant/runs/active").json() == []


def test_buffer_truncation_by_count_and_bytes(client, monkeypatch):
    """事件数/字节数超限时裁剪最早事件、标 truncated=True 并透传信号，DB 完整保留。"""
    _configure_llm(client)

    class _ManyDeltasProvider(_EventsProvider):
        async def stream_chat_events(self, messages, tools=None):
            for idx in range(6):
                yield LLMDelta(text=f"片段{idx}-" + ("X" * 40))

    monkeypatch.setattr("app.api.assistant.create_provider", lambda _c: _ManyDeltasProvider())
    monkeypatch.setattr(registry_mod, "MAX_RUN_EVENTS", 3)
    conv = _create_conversation(client)
    resp = client.post(
        f"/api/assistant/conversations/{conv['id']}/messages",
        json={"content": "多段"},
    )
    assert resp.status_code == 200
    msg_id = _events(resp)[0]["assistant_message_id"]
    run = get_assistant_run_registry().get_run(msg_id)
    assert run is not None
    assert run.truncated is True
    assert len(run.events) <= 3

    replay = _parse_sse_with_ids(
        client.get(f"/api/assistant/runs/{msg_id}/events?after=0&surface=page").text
    )
    assert replay[0][1]["type"] == "truncated"
    assert replay[0][1]["truncated"] is True
    assert replay[-1][1]["type"] == "done"

    # 字节上限裁剪同样触发
    monkeypatch.setattr(registry_mod, "MAX_RUN_EVENTS", 2000)
    monkeypatch.setattr(registry_mod, "MAX_RUN_BYTES", 200)
    resp2 = client.post(
        f"/api/assistant/conversations/{conv['id']}/messages",
        json={"content": "大字节"},
    )
    msg2_id = _events(resp2)[0]["assistant_message_id"]
    run2 = get_assistant_run_registry().get_run(msg2_id)
    assert run2 is not None
    assert run2.truncated is True
    assert run2.buffer_bytes <= 200


def test_startup_recovery_marks_pending_assistant_messages_interrupted(client, db_session):
    """启动恢复：残留 pending 的助手消息标为 interrupted，且 API 可读。"""
    conv = _create_conversation(client)
    pending = ChatMessage(
        conversation_id=conv["id"], role="assistant", content="中途", status="pending"
    )
    complete = ChatMessage(
        conversation_id=conv["id"], role="assistant", content="完整", status="complete"
    )
    db_session.add_all([pending, complete])
    db_session.commit()

    assert interrupt_orphaned_assistant_messages(db_session) == 1
    db_session.expire_all()
    p_row = db_session.get(ChatMessage, pending.id)
    c_row = db_session.get(ChatMessage, complete.id)
    assert p_row is not None and p_row.status == "interrupted"
    assert p_row.error == INTERRUPTED_MESSAGE_REASON
    assert c_row is not None and c_row.status == "complete"

    detail = client.get(f"/api/assistant/conversations/{conv['id']}").json()
    assert [m["status"] for m in detail["messages"]] == ["interrupted", "complete"]


@pytest.mark.asyncio
async def test_running_run_blocks_dataset_switch_and_switch_clears_finished_runs(
    client, monkeypatch, tmp_path
):
    """运行中租约阻塞数据集切换；完成后允许切换并清理已结束的 run 缓冲。"""
    _configure_llm(client)
    monkeypatch.setattr(datasets_service, "_DRAIN_TIMEOUT_SECONDS", 0.05)
    created = client.post("/api/settings/datasets", json={"name": "另一个库"}).json()

    gate = asyncio.Event()

    class _BlockingProvider(_EventsProvider):
        async def stream_chat_events(self, messages, tools=None):
            yield LLMDelta(text="进行中")
            await gate.wait()
            yield LLMDelta(text="收尾")

    monkeypatch.setattr("app.api.assistant.create_provider", lambda _c: _BlockingProvider())
    conv = _create_conversation(client)
    with database.SessionLocal() as db:
        response = await send_message(conv["id"], AssistantMessageCreate(content="切换测试"), db)

    stream = response.body_iterator
    start_frame = await anext(stream)
    msg_id = _parse_sse_with_ids(start_frame)[0][1]["assistant_message_id"]
    await stream.aclose()

    # 运行中切换数据集应被租约拒绝（409）
    with pytest.raises(datasets_service.DatasetError) as exc_info:
        await asyncio.to_thread(datasets_service.activate_dataset, created["id"], database.engine)
    assert exc_info.value.status_code == 409

    gate.set()
    run = get_assistant_run_registry().get_run(msg_id)
    assert run is not None
    await asyncio.wait_for(run.done_event.wait(), timeout=3.0)
    assert dataset_scope.leases_pending() == 0

    await asyncio.to_thread(datasets_service.activate_dataset, created["id"], database.engine)
    assert get_assistant_run_registry().clear_finished_runs() == 0
    assert get_assistant_run_registry().get_run(msg_id) is None


def test_reconnect_replay_does_not_duplicate_llm_usage(client, db_session, monkeypatch):
    """单点记账：重连回放 N 次绝不重复写入 llm_usage。"""
    _configure_llm(client)

    class _UsageProvider(_EventsProvider):
        async def stream_chat_events(self, messages, tools=None):
            self.last_usage = build_usage(
                "assistant-model",
                elapsed_ms=20,
                finish_reason="stop",
                prompt_tokens=100,
                completion_tokens=40,
            )
            with database.SessionLocal() as ledger_db:
                record_provider_usage(
                    ledger_db,
                    task="assistant",
                    provider=self,
                )
            yield LLMDelta(text="单点记账结果")

    monkeypatch.setattr("app.api.assistant.create_provider", lambda _c: _UsageProvider())
    conv = _create_conversation(client)
    resp = client.post(
        f"/api/assistant/conversations/{conv['id']}/messages",
        json={"content": "统计用量"},
    )
    msg_id = _events(resp)[0]["assistant_message_id"]

    # 多次重连回放
    for _ in range(3):
        r = client.get(f"/api/assistant/runs/{msg_id}/events?after=0&surface=page")
        assert r.status_code == 200
        assert '"type": "done"' in r.text

    assert db_session.query(LLMUsageRecord).count() == 1


def test_regenerate_also_survives_disconnect_and_supports_reconnect(
    client, db_session, monkeypatch
):
    """重新生成走同一 run registry：断开不取消、可重连拿回完整结果。"""
    _configure_llm(client)
    conv = _create_conversation(client)
    user = ChatMessage(conversation_id=conv["id"], role="user", content="原问题", status="complete")
    old_ans = ChatMessage(
        conversation_id=conv["id"], role="assistant", content="旧回答", status="complete"
    )
    db_session.add_all([user, old_ans])
    db_session.commit()

    gate = threading.Event()

    class _RegenProvider(_EventsProvider):
        async def stream_chat_events(self, messages, tools=None):
            yield LLMDelta(text="新版")
            await asyncio.to_thread(gate.wait, 5.0)
            yield LLMDelta(text="答案")

    monkeypatch.setattr(
        "app.api.assistant_regenerate_api.create_provider", lambda _c: _RegenProvider()
    )
    new_id: int | None = None
    with client.stream(
        "POST",
        f"/api/assistant/conversations/{conv['id']}/messages/{old_ans.id}/regenerate",
        json={},
    ) as resp:
        assert resp.status_code == 200
        for line in resp.iter_lines():
            if line.startswith("data: ") and '"type": "start"' in line:
                new_id = json.loads(line.removeprefix("data: "))["assistant_message_id"]
                break
    assert new_id is not None

    gate.set()
    replay_resp = client.get(f"/api/assistant/runs/{new_id}/events?after=0&surface=page")
    replay = _parse_sse_with_ids(replay_resp.text)
    assert replay[-1][1]["type"] == "done"
    assert replay[-1][1]["message"]["content"] == "新版答案"
