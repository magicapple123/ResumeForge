# SPDX-License-Identifier: Apache-2.0
"""Q14/Q15 守卫：args_preview *_id 白名单与 tool_calls[*].result_text 按需投影。"""

from __future__ import annotations

from app.models.assistant import ChatConversation, ChatMessage
from app.services.assistant.assistant_message_projection import (
    project_chat_message,
    project_message_context,
)
from app.services.assistant.assistant_tool_exec import build_args_preview
from app.services.assistant_tools import get_tool


def test_args_preview_includes_all_star_id_values_and_protects_body_and_secrets():
    preview = build_args_preview(
        {
            "job_id": 27,
            "tracker_id": 12,
            "empty_id": "",
            "none_id": None,
            "text": "不应泄露的正文",
            "content": "简历原文",
            "api_key": "sk-secret",
            "token": "tok-secret",
        }
    )
    by_key = {item["key"]: item for item in preview}
    assert by_key["job_id"] == {"key": "job_id", "value": "27"}
    assert by_key["tracker_id"] == {"key": "tracker_id", "value": "12"}
    assert by_key["empty_id"] == {"key": "empty_id"}
    assert by_key["none_id"] == {"key": "none_id"}
    assert by_key["text"] == {"key": "text"}
    assert by_key["content"] == {"key": "content"}
    assert "api_key" not in by_key
    assert "token" not in by_key


def test_project_message_context_never_mutates_source_and_handles_empty_result():
    source = {
        "tool_calls": [
            {"name": "get_job", "result_text": "岗位详情原文", "ok": True},
            {"name": "list_jobs", "result_text": "", "ok": True},
            {"name": "get_overview", "ok": True},
        ]
    }
    projected = project_message_context(source, with_tool_results=False)
    calls = projected["tool_calls"]
    assert "result_text" not in calls[0]
    assert calls[0]["has_result_text"] is True
    assert "result_text" not in calls[1]
    assert "has_result_text" not in calls[1]
    assert "result_text" not in calls[2]
    assert "has_result_text" not in calls[2]
    # 原对象绝不被就地改写。
    assert source["tool_calls"][0]["result_text"] == "岗位详情原文"
    assert "has_result_text" not in source["tool_calls"][0]


def _seed_conversation_with_tool_results(db_session) -> tuple[ChatConversation, list[ChatMessage]]:
    conversation = ChatConversation(title="工具输出投影", surface="page")
    db_session.add(conversation)
    db_session.flush()
    msgs = [
        ChatMessage(
            conversation_id=conversation.id,
            role="assistant",
            content="第一轮回答",
            status="complete",
            context={
                "tool_calls": [
                    {
                        "name": "get_job",
                        "arguments": {"job_id": 27},
                        "args_preview": [{"key": "job_id", "value": "27"}],
                        "summary": "查看岗位 27",
                        "link": "/jobs/27",
                        "ok": True,
                        "error": "",
                        "result_text": "较早消息的工具完整返回",
                    }
                ]
            },
        ),
        ChatMessage(
            conversation_id=conversation.id,
            role="assistant",
            content="第二轮回答",
            status="complete",
            context={
                "tool_calls": [
                    {
                        "name": "get_job",
                        "arguments": {"job_id": 28},
                        "args_preview": [{"key": "job_id", "value": "28"}],
                        "summary": "查看岗位 28",
                        "link": "/jobs/28",
                        "ok": True,
                        "error": "",
                        "result_text": "最新消息的工具完整返回",
                    },
                    {
                        "name": "list_jobs",
                        "arguments": {},
                        "args_preview": [],
                        "summary": "列出岗位",
                        "link": "",
                        "ok": True,
                        "error": "",
                        "result_text": "",
                    },
                ]
            },
        ),
    ]
    db_session.add_all(msgs)
    db_session.commit()
    for msg in msgs:
        db_session.refresh(msg)
    return conversation, msgs


def test_conversation_detail_strips_result_text_by_default_and_preserves_db(client, db_session):
    conversation, msgs = _seed_conversation_with_tool_results(db_session)

    default_resp = client.get(f"/api/assistant/conversations/{conversation.id}")
    assert default_resp.status_code == 200, default_resp.text
    default_msgs = default_resp.json()["messages"]
    latest_calls = default_msgs[1]["context"]["tool_calls"]
    assert "result_text" not in latest_calls[0]
    assert latest_calls[0]["has_result_text"] is True
    assert "result_text" not in latest_calls[1]
    assert "has_result_text" not in latest_calls[1]

    # 库内原始 result_text 保持完好未丢失。
    db_session.expire_all()
    refreshed = db_session.get(ChatMessage, msgs[1].id)
    assert refreshed is not None
    assert refreshed.context["tool_calls"][0]["result_text"] == "最新消息的工具完整返回"
    # 直接调用 project_chat_message 也不改动 ORM 实例。
    out = project_chat_message(refreshed, with_tool_results=False)
    assert out.context["tool_calls"][0]["has_result_text"] is True
    assert refreshed.context["tool_calls"][0]["result_text"] == "最新消息的工具完整返回"

    full_resp = client.get(
        f"/api/assistant/conversations/{conversation.id}",
        params={"with_tool_results": 1},
    )
    assert full_resp.status_code == 200, full_resp.text
    full_calls = full_resp.json()["messages"][1]["context"]["tool_calls"]
    assert full_calls[0]["result_text"] == "最新消息的工具完整返回"


def test_earlier_messages_also_respect_with_tool_results_param(client, db_session):
    conversation, msgs = _seed_conversation_with_tool_results(db_session)

    default_earlier = client.get(
        f"/api/assistant/conversations/{conversation.id}/messages/earlier",
        params={"before_id": msgs[1].id, "limit": 10},
    )
    assert default_earlier.status_code == 200, default_earlier.text
    call_default = default_earlier.json()["items"][0]["context"]["tool_calls"][0]
    assert "result_text" not in call_default
    assert call_default["has_result_text"] is True

    full_earlier = client.get(
        f"/api/assistant/conversations/{conversation.id}/messages/earlier",
        params={"before_id": msgs[1].id, "limit": 10, "with_tool_results": 1},
    )
    assert full_earlier.status_code == 200, full_earlier.text
    call_full = full_earlier.json()["items"][0]["context"]["tool_calls"][0]
    assert call_full["result_text"] == "较早消息的工具完整返回"


def test_historical_resume_photo_is_omitted_in_full_and_truncated_results(client, db_session):
    conversation, msgs = _seed_conversation_with_tool_results(db_session)
    full = '{"content":{"header":{"items":[{"value":"data:image/png;base64,iVBORw=="}]}},"tail":"kept"}'
    truncated = '{"content":{"photo":"data:IMAGE/JPEG;BASE64,/9j/4AAQ…'
    for row, result_text in zip(msgs, (full, truncated), strict=True):
        row.context = {"tool_calls": [{"name": "get_resume", "result_text": result_text}]}
    db_session.commit()

    response = client.get(
        f"/api/assistant/conversations/{conversation.id}", params={"with_tool_results": 1}
    )
    assert response.status_code == 200
    results = [
        row["context"]["tool_calls"][0]["result_text"] for row in response.json()["messages"]
    ]
    assert results == [
        full.replace("data:image/png;base64,iVBORw==", "照片已省略"),
        truncated.replace("data:IMAGE/JPEG;BASE64,/9j/4AAQ", "照片已省略"),
    ]
    db_session.expire_all()
    assert [row.context["tool_calls"][0]["result_text"] for row in msgs] == [full, truncated]


def test_with_tool_results_is_hidden_from_agent_tool_schema():
    tool = get_tool("get_chat_conversation")
    assert tool is not None
    assert "with_tool_results" not in tool.parameters["properties"]
