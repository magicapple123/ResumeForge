# SPDX-License-Identifier: Apache-2.0
"""AI 求职助手会话、附件、上下文与联网搜索的离线测试。

拆分说明：工具调用回路用例已迁至 test_assistant_tool_calls.py；提示表面
（思考开关隔离 / 技能注入 / 联网承诺 / 提示守卫）已迁至 test_assistant_prompt_surface.py。
跨文件共用的 helper（_FakeProvider / _ScriptedProvider / _tool_call / _import_skill 等）
按契约留在本文件，新文件单向导入。
"""

import io
import json
import zipfile

import pytest
from app.api.assistant import send_message
from app.models.assistant import ChatConversation, ChatMessage
from app.schemas.assistant import AssistantMessageCreate
from app.schemas.setting import LLMConfig
from app.services.llm.base import BaseLLMProvider, LLMDelta, LLMError


def _configure_llm(client) -> None:
    config = LLMConfig(
        base_url="https://api.example.com/v1",
        api_key="assistant-secret",
        model="assistant-model",
    )
    response = client.put("/api/settings/llm", json=config.model_dump())
    assert response.status_code == 200


def _create_conversation(client, title: str = "") -> dict:
    response = client.post("/api/assistant/conversations", json={"title": title})
    assert response.status_code == 201
    return response.json()


def _send(client, conversation_id: int, content: str) -> None:
    response = client.post(
        f"/api/assistant/conversations/{conversation_id}/messages", json={"content": content}
    )
    assert response.status_code == 200


def _events(response) -> list[dict]:
    return [
        json.loads(line.removeprefix("data: "))
        for line in response.text.splitlines()
        if line.startswith("data: ")
    ]


class _FakeProvider(BaseLLMProvider):
    """测试用假 Provider。

    继承基类是为了拿到默认的 ``stream_chat_events``（它退化成纯文本流），这样
    只想验证普通对话的用例不必重复实现工具调用那一套。
    """

    def __init__(self, _config=None):  # 假 Provider 不使用配置
        pass

    async def chat(self, _messages, *, thinking: bool = True):  # pragma: no cover - 助手只走流式
        raise NotImplementedError


def _successful_provider(monkeypatch, captured: dict | None = None, reply: str = "建议内容"):
    class Provider(_FakeProvider):
        async def stream_chat(self, messages):
            if captured is not None:
                captured["messages"] = messages
            yield reply[:2]
            yield reply[2:]

    monkeypatch.setattr("app.api.assistant.create_provider", lambda _config: Provider())


class _ScriptedProvider(_FakeProvider):
    """按预设脚本逐轮返回：先给工具调用，再给正文。"""

    def __init__(self, rounds):
        self.rounds = rounds
        self.requests = []

    async def stream_chat_events(self, messages, tools=None):
        self.requests.append({"messages": list(messages), "tools": tools})
        index = min(len(self.requests) - 1, len(self.rounds) - 1)
        for delta in self.rounds[index]:
            yield delta

    async def stream_chat(self, messages):
        async for delta in self.stream_chat_events(messages):
            if delta.text:
                yield delta.text


def _tool_call(name, arguments, call_id="call_1"):
    return LLMDelta(
        tool_calls=[
            {
                "id": call_id,
                "type": "function",
                "function": {
                    "name": name,
                    "arguments": json.dumps(arguments, ensure_ascii=False),
                },
            }
        ],
        finish_reason="tool_calls",
    )


def test_conversation_crud_and_soft_delete(client, db_session, monkeypatch):
    _configure_llm(client)
    _successful_provider(monkeypatch)
    conversation = _create_conversation(client)

    listed = client.get("/api/assistant/conversations")
    assert listed.status_code == 200
    assert listed.json()[0]["title"] == "新对话"
    assert listed.json()[0]["pinned"] is False
    assert listed.json()[0]["favorite"] is False

    renamed = client.patch(
        f"/api/assistant/conversations/{conversation['id']}", json={"title": "  面试 准备  "}
    )
    assert renamed.status_code == 200
    assert renamed.json()["title"] == "面试 准备"

    flagged = client.patch(
        f"/api/assistant/conversations/{conversation['id']}",
        json={"pinned": True, "favorite": True},
    )
    assert flagged.status_code == 200
    assert flagged.json()["pinned"] is True
    assert flagged.json()["favorite"] is True

    sent = client.post(
        f"/api/assistant/conversations/{conversation['id']}/messages",
        json={"content": "帮我准备面试"},
    )
    # context_usage 在第一轮拼装完就下发（需求 #6），早于正文 delta。
    assert [event["type"] for event in _events(sent)] == [
        "start",
        "context_usage",
        "delta",
        "delta",
        "done",
    ]

    detail = client.get(f"/api/assistant/conversations/{conversation['id']}").json()
    assert [item["role"] for item in detail["messages"]] == ["user", "assistant"]
    assert detail["messages"][1]["content"] == "建议内容"

    deleted = client.delete(f"/api/assistant/conversations/{conversation['id']}")
    assert deleted.status_code == 204
    db_session.expire_all()
    # **不再连带真删消息**：删除只是移入回收站，所以会话与消息都还在库里，只是会话不再出现在
    # 列表里、也打不开（下面两行断言的就是这两件事）。这样"恢复"才是真的原样回来——
    # 连消息一起删掉的话，恢复回来的只会是一个空壳。
    assert db_session.query(ChatConversation).count() == 1
    assert db_session.query(ChatMessage).count() == 2
    assert client.get("/api/assistant/conversations").json() == []
    assert client.get(f"/api/assistant/conversations/{conversation['id']}").status_code == 404
    # 而且它在回收站里等着（而不是消失了）。
    trashed = client.get("/api/trash", params={"type": "conversation"}).json()
    assert [item["id"] for item in trashed["items"]] == [conversation["id"]]


def test_conversation_list_places_pinned_items_first_and_supports_partial_flags(client, db_session):
    first = _create_conversation(client, "普通对话")
    second = _create_conversation(client, "重要对话")

    # Make the intended chronological order explicit instead of relying on
    # SQLite timestamp resolution when both conversations are created quickly.
    first_row = db_session.get(ChatConversation, first["id"])
    second_row = db_session.get(ChatConversation, second["id"])
    assert first_row is not None and second_row is not None
    first_row.updated_at = first_row.updated_at.replace(microsecond=1)
    second_row.updated_at = first_row.updated_at.replace(microsecond=0)
    db_session.commit()
    original_second_updated_at = second_row.updated_at

    updated = client.patch(f"/api/assistant/conversations/{second['id']}", json={"pinned": True})
    assert updated.status_code == 200
    assert updated.json()["pinned"] is True
    assert updated.json()["favorite"] is False
    db_session.expire_all()
    assert db_session.get(ChatConversation, second["id"]).updated_at == original_second_updated_at

    listed = client.get("/api/assistant/conversations").json()
    assert [item["id"] for item in listed[:2]] == [second["id"], first["id"]]

    unpinned = client.patch(f"/api/assistant/conversations/{second['id']}", json={"pinned": False})
    assert unpinned.status_code == 200
    listed_after_unpin = client.get("/api/assistant/conversations").json()
    assert [item["id"] for item in listed_after_unpin[:2]] == [first["id"], second["id"]]

    # The first conversation was newer before the second was pinned, so the
    # original order is restored after unpinning.


def test_rename_conversation_keeps_updated_at_until_new_message(client, db_session, monkeypatch):
    from datetime import timedelta

    _configure_llm(client)
    _successful_provider(monkeypatch)
    older = _create_conversation(client, "较早对话")
    newer = _create_conversation(client, "较新对话")

    older_row = db_session.get(ChatConversation, older["id"])
    newer_row = db_session.get(ChatConversation, newer["id"])
    assert older_row is not None and newer_row is not None
    older_row.updated_at = newer_row.updated_at - timedelta(minutes=5)
    db_session.commit()
    original_older_updated_at = older_row.updated_at

    renamed = client.patch(
        f"/api/assistant/conversations/{older['id']}", json={"title": "重命名后的旧对话"}
    )
    assert renamed.status_code == 200
    assert renamed.json()["title"] == "重命名后的旧对话"
    db_session.expire_all()
    assert db_session.get(ChatConversation, older["id"]).updated_at == original_older_updated_at
    listed = client.get("/api/assistant/conversations").json()
    assert [item["id"] for item in listed[:2]] == [newer["id"], older["id"]]

    _send(client, older["id"], "继续讨论这道面试题")
    db_session.expire_all()
    assert db_session.get(ChatConversation, older["id"]).updated_at > original_older_updated_at
    listed_after_send = client.get("/api/assistant/conversations").json()
    assert [item["id"] for item in listed_after_send[:2]] == [older["id"], newer["id"]]


def test_first_message_generates_truncated_local_title(client, monkeypatch):
    _configure_llm(client)
    _successful_provider(monkeypatch)
    conversation = _create_conversation(client)
    question = "请帮我分析这个岗位是否适合我的经历并给出具体改进建议" * 3

    events = _events(
        client.post(
            f"/api/assistant/conversations/{conversation['id']}/messages",
            json={"content": question},
        )
    )
    title = events[0]["conversation_title"]
    assert title.endswith("…")
    assert len(title) == 37
    assert client.get(f"/api/assistant/conversations/{conversation['id']}").json()["title"] == title


def test_selected_context_is_read_only_bounded_and_excludes_profile_identity(client, monkeypatch):
    _configure_llm(client)
    job = client.post(
        "/api/jobs",
        json={
            "title": "数据分析师",
            "company": "示例企业",
            "requirements": "熟悉 SQL 和业务分析",
        },
    ).json()
    profile = client.put(
        "/api/profile",
        json={
            "name": "不应发送的姓名",
            "phone": "13800000000",
            "projects": [{"name": "销售分析项目", "description": "分析区域销售趋势"}],
        },
    )
    assert profile.status_code == 200
    resume = client.post(
        "/api/resumes/manual",
        json={
            "job_id": job["id"],
            "title": "数据岗简历",
            "content": {"name": "简历姓名", "summary": "掌握数据分析"},
        },
    ).json()
    captured: dict = {}
    _successful_provider(monkeypatch, captured)
    conversation = _create_conversation(client)

    response = client.post(
        f"/api/assistant/conversations/{conversation['id']}/messages",
        json={
            "content": "我应该重点准备什么？",
            "job_id": job["id"],
            "resume_id": resume["id"],
            "include_profile": True,
        },
    )
    assert response.status_code == 200
    prompt = captured["messages"][-1]["content"]
    assert "数据分析师" in prompt
    assert "数据岗简历" in prompt
    assert "销售分析项目" in prompt
    assert "不应发送的姓名" not in prompt
    assert "13800000000" not in prompt

    detail = client.get(f"/api/assistant/conversations/{conversation['id']}").json()
    context = detail["messages"][0]["context"]
    assert context["job_id"] == job["id"]
    assert context["resume_id"] == resume["id"]
    assert context["include_profile"] is True
    assert client.get(f"/api/jobs/{job['id']}").json()["title"] == "数据分析师"


@pytest.mark.parametrize(
    ("request_body", "message"),
    [
        ({"content": "问题", "job_id": 999}, "岗位不存在"),
        ({"content": "问题", "resume_id": 999}, "简历不存在"),
    ],
)
def test_missing_selected_context_returns_404(client, request_body, message):
    _configure_llm(client)
    conversation = _create_conversation(client)
    response = client.post(
        f"/api/assistant/conversations/{conversation['id']}/messages", json=request_body
    )
    assert response.status_code == 404
    assert message in response.json()["detail"]


def test_model_failure_emits_error_and_persists_failed_message(client, monkeypatch, caplog):
    _configure_llm(client)

    class FailingProvider(_FakeProvider):
        async def stream_chat(self, _messages):
            raise LLMError("SYNTHETIC_PRIVATE_ERROR sk-synthetic_private_secret C:/private.db")
            yield ""  # pragma: no cover

    monkeypatch.setattr("app.api.assistant.create_provider", lambda _config: FailingProvider())
    conversation = _create_conversation(client)
    response = client.post(
        f"/api/assistant/conversations/{conversation['id']}/messages",
        json={"content": "帮我分析"},
    )
    events = _events(response)
    assert events[-1] == {"type": "error", "message": "模型服务暂时无法处理本次请求，请稍后重试"}
    assert "SYNTHETIC_PRIVATE_ERROR" not in response.text
    assert "SYNTHETIC_PRIVATE_ERROR" not in caplog.text
    assistant = client.get(f"/api/assistant/conversations/{conversation['id']}").json()["messages"][
        1
    ]
    assert assistant["status"] == "error"
    assert assistant["error"] == "模型服务暂时无法处理本次请求，请稍后重试"


@pytest.mark.asyncio
async def test_closing_stream_after_start_keeps_run_alive_until_complete(client, monkeypatch):
    """#10：客户端断开 SSE 只退订，后台 run 继续跑完并落库为 complete。"""
    import asyncio

    from app.database import SessionLocal
    from app.services.assistant.assistant_run_registry import get_assistant_run_registry

    _configure_llm(client)
    _successful_provider(monkeypatch)
    conversation = _create_conversation(client)
    response = await send_message(
        conversation["id"], AssistantMessageCreate(content="帮我分析岗位"), SessionLocal()
    )
    stream = response.body_iterator
    first_event = await anext(stream)
    assert '"type": "start"' in first_event
    msg_id = json.loads(first_event.split("data: ", 1)[1])["assistant_message_id"]
    await stream.aclose()

    run = get_assistant_run_registry().get_run(msg_id)
    assert run is not None
    await asyncio.wait_for(run.done_event.wait(), timeout=3.0)
    assistant = client.get(f"/api/assistant/conversations/{conversation['id']}").json()["messages"][1]
    assert assistant["status"] == "complete" and assistant["content"] == "建议内容"


def _import_skill(client, name: str, prompt: str, files: dict[str, str] | None = None) -> dict:
    if files is None:
        content = f"---\nname: {name}\n---\n\n{prompt}\n".encode()
        content_type = "text/markdown"
    else:
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w") as archive:
            archive.writestr("SKILL.md", f"---\nname: {name}\n---\n\n{prompt}\n")
            for path, body in files.items():
                archive.writestr(path, body)
        content, content_type = buffer.getvalue(), "application/zip"
    response = client.post(
        "/api/assistant/skills/import", content=content, headers={"Content-Type": content_type}
    )
    assert response.status_code == 200
    return response.json()


def test_reasoning_streams_persists_without_relay_for_other_providers(client, monkeypatch):
    """普通服务商保持 SSE 与历史展示；思考不混入正文，也不附加专有协议字段。"""
    _configure_llm(client)
    provider = _ScriptedProvider(
        [
            [LLMDelta(reasoning="我先查一下岗位。"), _tool_call("list_jobs", {})],
            [LLMDelta(reasoning="想清楚了。"), LLMDelta(text="你目前有 0 个岗位。")],
        ]
    )
    monkeypatch.setattr("app.api.assistant.create_provider", lambda _config: provider)
    conversation = _create_conversation(client)

    response = client.post(
        f"/api/assistant/conversations/{conversation['id']}/messages",
        json={"content": "我一共有几个岗位？"},
    )

    reasoning_events = [event for event in _events(response) if event["type"] == "reasoning"]
    assert reasoning_events == [
        {"type": "reasoning", "text": "我先查一下岗位。"},
        {"type": "reasoning", "text": "想清楚了。"},
    ]

    assistant = client.get(f"/api/assistant/conversations/{conversation['id']}").json()["messages"][
        1
    ]
    # 跨轮累积后落库，历史回看才看得到"查看思考过程"的内容。
    assert assistant["context"]["reasoning"] == "我先查一下岗位。想清楚了。"
    assert "reasoning_truncated" not in assistant["context"]

    # 两次发给模型的请求里都不能出现这些思考文本——它们只是给用户看的。
    for request in provider.requests:
        for message in request["messages"]:
            assert "reasoning_content" not in message
            content = str(message.get("content") or "")
            assert "我先查一下岗位。" not in content
            assert "想清楚了。" not in content


def test_deepseek_tool_continuations_relay_each_round_reasoning(client, monkeypatch):
    _configure_llm(client)
    provider = _ScriptedProvider(
        [
            [
                LLMDelta(reasoning="第一段"),
                LLMDelta(reasoning="完整思考"),
                _tool_call("list_jobs", {}),
            ],
            [LLMDelta(reasoning="第二轮思考"), _tool_call("list_jobs", {}, "call_2")],
            [LLMDelta(text="共有 0 个岗位。")],
        ]
    )
    provider.config = LLMConfig(base_url="https://api.deepseek.com/v1", model="deepseek-flash")
    monkeypatch.setattr("app.api.assistant.create_provider", lambda _config: provider)
    conversation = _create_conversation(client)
    response = client.post(
        f"/api/assistant/conversations/{conversation['id']}/messages",
        json={"content": "查一下岗位"},
    )

    assert _events(response)[-1]["type"] == "done"
    assert len(provider.requests) == 3
    continuations = [m for m in provider.requests[2]["messages"] if m.get("tool_calls")]
    assert [m["reasoning_content"] for m in continuations] == ["第一段完整思考", "第二轮思考"]
    assert all(m["content"] is None for m in continuations)
    assistant = client.get(f"/api/assistant/conversations/{conversation['id']}").json()["messages"][
        1
    ]
    assert assistant["context"]["reasoning"] == "第一段完整思考第二轮思考"


def test_reasoning_is_truncated_and_marked_before_storing(client, monkeypatch):
    """思考内容体量可能很大：超过存储上限要**如实截断并打标记**，不能无限存也不能静默丢。"""
    from app.api.assistant_stream import MAX_REASONING_CONTEXT_CHARS

    _configure_llm(client)
    provider = _ScriptedProvider(
        [
            [
                LLMDelta(reasoning="想" * (MAX_REASONING_CONTEXT_CHARS + 5_000)),
                LLMDelta(text="答案。"),
            ]
        ]
    )
    monkeypatch.setattr("app.api.assistant.create_provider", lambda _config: provider)
    conversation = _create_conversation(client)

    client.post(
        f"/api/assistant/conversations/{conversation['id']}/messages",
        json={"content": "问题"},
    )

    context = client.get(f"/api/assistant/conversations/{conversation['id']}").json()["messages"][
        1
    ]["context"]
    assert len(context["reasoning"]) == MAX_REASONING_CONTEXT_CHARS
    assert context["reasoning_truncated"] is True
