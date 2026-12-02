# SPDX-License-Identifier: Apache-2.0
"""联网搜索额度：设置化、用完暂停、阶段性总结与「继续」接续。

钉住的性质（每一条都对应一个会被用户看见的假信息）：

- 额度来自设置项，默认 5；``min(设置值, 工具轮次上限 - 2)`` 封顶，**每轮重读**；
- 到额度时第 N+1 次搜索**不执行**，也不再往对话里塞"次数已用完"的假工具结果；
- 暂停时补一次**无工具**模型调用给阶段性总结，并在 ``done`` 前下发 ``budget_paused``；
- 暂停状态写进助手消息 ``context.search_budget``（刷新后前端据此还原卡片）；
- 「继续」从 ``used`` 起算（``limit = used + 设置值``）、把已执行查询注入"不要重复"、
  重复继续 / 非最后一条 / 非暂停消息一律 409；暂停的那条回答真的进了模型历史。
"""

from __future__ import annotations

import json

import pytest
from app.services.assistant import assistant_search_budget
from app.services.assistant_limits import get_max_web_searches
from app.services.llm.base import LLMDelta
from test_assistant import (
    _configure_llm,
    _create_conversation,
    _events,
    _ScriptedProvider,
    _tool_call,
)


def _search(query: str, call_id: str = "call_1"):
    return _tool_call("web_search", {"query": query}, call_id=call_id)


def _round(*deltas) -> list:
    """一轮的增量序列（``_ScriptedProvider`` 按轮取一个 list）。"""
    return list(deltas)


def _text(content: str):
    return LLMDelta(text=content)


def _set_limit(client, value: int) -> None:
    response = client.put("/api/settings/assistant-search-limit", json={"max_web_searches": value})
    assert response.status_code == 200


def _send(client, conversation_id: int, content: str = "帮我查几家公司") -> list[dict]:
    response = client.post(
        f"/api/assistant/conversations/{conversation_id}/messages",
        json={"content": content, "web_search": True},
    )
    assert response.status_code == 200
    return _events(response)


def _fake_search(monkeypatch, executed: list[str]) -> None:
    async def fake(query: str, _config, limit=None, *, depth=None):
        executed.append(query)
        return [
            {"title": f"结果 {query}", "url": f"https://example.com/{query}", "snippet": "摘要"}
        ]

    monkeypatch.setattr("app.services.search.aggregate_search", fake)


def _scripted(monkeypatch, rounds) -> _ScriptedProvider:
    provider = _ScriptedProvider(rounds)
    # 三个入口各自 import 了 create_provider（发送 / 重新生成 / 继续），都要替换。
    for module in (
        "app.api.assistant.create_provider",
        "app.api.assistant_resume_api.create_provider",
    ):
        monkeypatch.setattr(module, lambda _config: provider)
    return provider


def _messages(client, conversation_id: int) -> list[dict]:
    response = client.get(f"/api/assistant/conversations/{conversation_id}")
    assert response.status_code == 200
    return response.json()["messages"]


# ===== 设置项 =====


def test_default_limit_is_five(client):
    response = client.get("/api/settings/assistant-search-limit")

    assert response.status_code == 200
    assert response.json() == {"max_web_searches": 5}


def test_put_persists_and_reads_back(client):
    _set_limit(client, 10)

    assert client.get("/api/settings/assistant-search-limit").json() == {"max_web_searches": 10}


@pytest.mark.parametrize("value", [0, 51, -3, 1000])
def test_out_of_range_is_rejected_and_not_clamped(client, value):
    response = client.put("/api/settings/assistant-search-limit", json={"max_web_searches": value})

    assert response.status_code == 422
    # 拒绝就是拒绝：库里仍是默认值，没有被静默夹到边界。
    assert client.get("/api/settings/assistant-search-limit").json() == {"max_web_searches": 5}


def test_effective_limit_is_capped_by_tool_rounds(client, db_session):
    _set_limit(client, 50)

    # 工具轮次上限只有 4：搜索要留两轮给"整理回答"，所以实际生效值是 2。
    assert assistant_search_budget.effective_search_limit(db_session, 4) == 2
    # 轮次上限 30 时，搜索最多 28 次（同样留两轮给结论）。
    assert assistant_search_budget.effective_search_limit(db_session, 30) == 28


# ===== 暂停 =====


def test_the_eleventh_search_pauses_when_limit_is_ten(client, db_session, monkeypatch):
    """设成 10：第 10 次仍执行，第 11 次**不执行**并暂停。"""
    _configure_llm(client)
    _set_limit(client, 10)
    executed: list[str] = []
    _fake_search(monkeypatch, executed)
    rounds = [_round(_search(f"公司 {index}", call_id=f"call_{index}")) for index in range(1, 12)]
    provider = _scripted(monkeypatch, [*rounds, _round(_text("阶段性总结"))])
    conversation = _create_conversation(client)

    events = _send(client, conversation["id"])

    assert len(executed) == 10
    assert any(event.get("type") == "budget_paused" for event in events)
    # 暂停后还有一次无工具的模型调用（阶段性总结）：10 轮工具 + 1 轮"想再搜" + 1 轮总结。
    assert len(provider.requests) == 12
    assert provider.requests[-1]["tools"] in (None, [])
    paused = [event for event in events if event.get("type") == "budget_paused"][0]
    assert paused["budget"] == {
        "used": 10,
        "limit": 10,
        "paused": True,
        "queries": [f"公司 {index}" for index in range(1, 11)],
        "resumed_count": 0,
    }
    # 本轮仍正常收尾（status=complete），正文里带上了阶段性总结。
    messages = _messages(client, conversation["id"])
    assert messages[-1]["status"] == "complete"
    assert "阶段性总结" in messages[-1]["content"]
    assert messages[-1]["context"]["search_budget"]["paused"] is True


def test_pause_does_not_return_a_fake_tool_result(client, db_session, monkeypatch):
    _configure_llm(client)
    _set_limit(client, 2)
    executed: list[str] = []
    _fake_search(monkeypatch, executed)
    provider = _scripted(
        monkeypatch,
        [
            _round(_search("一")),
            _round(_search("二", "call_2")),
            _round(_search("三", "call_3")),
            _round(_text("总结")),
        ],
    )
    conversation = _create_conversation(client)

    _send(client, conversation["id"])

    assert executed == ["一", "二"]
    # 第三次调用的参数根本没进工具结果：不再有"次数已用完"这条假消息。
    assert not any(
        "次数已用完" in str(message.get("content", ""))
        for request in provider.requests
        for message in request["messages"]
        if message.get("role") == "tool"
    )


def test_limit_is_reread_every_round(client, db_session, monkeypatch):
    """生成途中改设置，下一轮立即生效（不是请求开始时的快照）。"""
    _configure_llm(client)
    _set_limit(client, 1)
    executed: list[str] = []
    _fake_search(monkeypatch, executed)
    calls = {"count": 0}

    def rising_limit(db):
        calls["count"] += 1
        # 第 1 轮读 1（用完）；下一轮重读成 3 → 第 2 次搜索仍执行。
        return 1 if calls["count"] == 1 else 3

    monkeypatch.setattr(assistant_search_budget, "get_max_web_searches", rising_limit)
    _scripted(
        monkeypatch,
        [_round(_search("一")), _round(_search("二", "call_2")), _round(_text("结论"))],
    )
    conversation = _create_conversation(client)

    events = _send(client, conversation["id"])

    # 第 1 轮上限 1、用完；第 2 轮重读成 3 → 第 2 次搜索仍执行。
    assert executed == ["一", "二"]
    assert not any(event.get("type") == "budget_paused" for event in events)


# ===== 继续 =====


def _pause_at_one_search(client, monkeypatch) -> tuple[int, int, _ScriptedProvider]:
    """跑一轮到暂停（设置 2 次搜索），返回 (conversation_id, paused_message_id, provider)。"""
    _configure_llm(client)
    _set_limit(client, 2)
    executed: list[str] = []
    _fake_search(monkeypatch, executed)
    provider = _scripted(
        monkeypatch,
        [
            _round(_search("一")),
            _round(_search("二", "call_2")),
            _round(_search("三", "call_3")),
            _round(_text("阶段性总结")),
        ],
    )
    conversation = _create_conversation(client)
    _send(client, conversation["id"])
    messages = _messages(client, conversation["id"])
    return conversation["id"], messages[-1]["id"], provider


def test_resume_continues_from_used_and_carries_history(client, db_session, monkeypatch):
    conversation_id, paused_id, provider = _pause_at_one_search(client, monkeypatch)
    # 继续时设置的额度是 3：limit = 已用 2 + 3 = 5，从 used=2 起算。
    _set_limit(client, 3)
    resume_provider = _scripted(
        monkeypatch, [_round(_search("四", "call_4")), _round(_text("接着答完"))]
    )

    response = client.post(
        f"/api/assistant/conversations/{conversation_id}/messages/{paused_id}/resume", json={}
    )

    assert response.status_code == 200
    events = _events(response)
    assert any(event.get("type") == "done" for event in events), [
        event.get("type") for event in events
    ]
    # 暂停那条回答真的进了模型历史（总结正文在 messages 里）。
    sent = resume_provider.requests[0]["messages"]
    assert any("阶段性总结" in str(message.get("content", "")) for message in sent)
    # 已执行查询被注入成"不要重复"。
    current = [message for message in sent if message["role"] == "user"][-1]
    assert "不要重复" in current["content"]
    assert "一" in current["content"] and "二" in current["content"]

    messages = _messages(client, conversation_id)
    resumed = messages[-1]
    assert resumed["status"] == "complete"
    assert resumed["context"]["search_budget"]["used"] == 3
    assert resumed["context"]["search_budget"]["limit"] == 5
    assert resumed["context"]["search_budget"]["paused"] is False
    assert resumed["context"]["search_budget"]["resumed_count"] == 1
    # 旧回答被标记"已继续"，同一张卡片不会再让用户点第二次。
    assert messages[-2]["context"]["search_budget"]["paused"] is False
    assert messages[-2]["context"]["search_budget"]["resumed_by"] == resumed["id"]


def test_duplicate_resume_is_conflict(client, db_session, monkeypatch):
    conversation_id, paused_id, _provider = _pause_at_one_search(client, monkeypatch)
    _scripted(monkeypatch, [_round(_text("继续一次"))])
    first = client.post(
        f"/api/assistant/conversations/{conversation_id}/messages/{paused_id}/resume", json={}
    )
    assert first.status_code == 200

    second = client.post(
        f"/api/assistant/conversations/{conversation_id}/messages/{paused_id}/resume", json={}
    )

    assert second.status_code == 409


def test_resume_rejects_non_last_and_non_paused(client, db_session, monkeypatch):
    conversation_id, paused_id, _provider = _pause_at_one_search(client, monkeypatch)
    # 一条普通的完整回答：没暂停过，不能"继续"。
    normal = client.post(
        f"/api/assistant/conversations/{conversation_id}/messages",
        json={"content": "普通问题", "web_search": False},
    )
    assert normal.status_code == 200
    assert (
        client.post(
            f"/api/assistant/conversations/{conversation_id}/messages/{paused_id}/resume",
            json={},
        ).status_code
        == 409
    )


def test_resume_rejects_a_paused_message_that_is_not_last(client, db_session, monkeypatch):
    conversation_id, paused_id, _provider = _pause_at_one_search(client, monkeypatch)
    # 暂停消息后面又补了一条（伪造一条更晚的消息，模拟"不是最后一条"）。
    from app.models.assistant import ChatMessage

    db_session.add(
        ChatMessage(
            conversation_id=conversation_id,
            role="user",
            content="更晚的追问",
            attachments=[],
            context={},
            status="complete",
        )
    )
    db_session.commit()

    response = client.post(
        f"/api/assistant/conversations/{conversation_id}/messages/{paused_id}/resume", json={}
    )

    assert response.status_code == 409


def test_resume_rejects_unknown_message(client, db_session, monkeypatch):
    conversation_id, _paused_id, _provider = _pause_at_one_search(client, monkeypatch)

    response = client.post(
        f"/api/assistant/conversations/{conversation_id}/messages/999999/resume", json={}
    )

    assert response.status_code == 404


def test_setting_default_matches_service_constant(db_session):
    from app.services.assistant_limits import DEFAULT_MAX_WEB_SEARCHES

    assert DEFAULT_MAX_WEB_SEARCHES == 5
    assert get_max_web_searches(db_session) == 5


def test_budget_payload_shape_is_json_serializable():
    budget = assistant_search_budget.SearchBudget(limit=5)
    budget.record_search({"function": {"arguments": json.dumps({"query": "某个公司"})}})

    assert json.loads(json.dumps(budget.payload()))["queries"] == ["某个公司"]
