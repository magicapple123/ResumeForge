# SPDX-License-Identifier: Apache-2.0
"""W18（ISSUE-017/018 补丁）助手侧回归：写工具豁免、检索分词、截断、错误文案与内推备注。

每一项都钉住 WAVE2_PATCH_SPECS 的验收点，且不改已有强断言（只在新文件里加守卫）。
"""

from __future__ import annotations

import inspect
import json
from typing import Any

import pytest
from app.services import assistant_limits
from app.services.actions import ActionError, get_action
from app.services.assistant import assistant_tool_dispatch, assistant_tool_exec
from app.services.assistant.assistant_error_detail import tool_error_text
from app.services.assistant_tools import get_tool
from app.services.assistant_tools import policy as tool_policy
from app.services.assistant_tools.tool_discovery import (
    _tool_load_tool_schema,
    _tool_search_tools,
    assemble_turn_tools,
)
from sqlalchemy.orm import Session
from test_assistant import (
    _configure_llm,
    _create_conversation,
    _events,
    _ScriptedProvider,
    _tool_call,
)

NATURAL_WRITE_INTENTS = (
    "帮我回退到上周的版本",
    "帮我分析一下这个岗位和我的匹配度",
    "打包一份可发出去的简历",
    "把这次面试复盘记下来",
    "拍个简历快照",
)
PURE_DISCUSSION = (
    "给我讲讲简历版本功能是什么",
    "上周那个版本你还记得吗",
    "复盘和总结有什么区别",
    "这个功能怎么用",
    "你好",
)


def _ctx(*, relaxed: bool = False) -> tool_policy.ToolExecutionContext:
    return tool_policy.ToolExecutionContext(
        dataset_id="main",
        dataset_generation=1,
        web_search=False,
        fetch_pages=0,
        relaxed=relaxed,
        writable=False,
    )


def _factory(db: Session):
    class _Ctx:
        def __enter__(self) -> Session:
            return db

        def __exit__(self, *_exc: Any) -> bool:
            return False

    return lambda: _Ctx()


def _names(defs: list[dict[str, Any]]) -> list[str]:
    return [item["function"]["name"] for item in defs]


@pytest.mark.parametrize("text", NATURAL_WRITE_INTENTS)
def test_natural_chinese_write_intents_are_recognized(text: str):
    assert tool_policy.WRITE_INTENT_RE.search(text), text


@pytest.mark.parametrize("text", PURE_DISCUSSION)
def test_pure_discussion_is_not_misclassified_as_write_intent(text: str):
    assert not tool_policy.WRITE_INTENT_RE.search(text), text


def test_loaded_write_tool_exempt_in_current_run_but_filtered_next_turn(db_session: Session):
    """W18 P1-1：本轮 load 成功的写工具下一步可调用；跨轮「你好」仍正常剔除。"""
    ctx = _ctx()
    factory = _factory(db_session)
    discovered = ["restore_resume_version"]
    turn0 = assemble_turn_tools(
        ctx=ctx,
        factory=factory,
        discovered=discovered,
        latest_user_text="帮我看看简历",
        relaxed=False,
        session_used_writes=False,
    )
    assert "restore_resume_version" not in _names(turn0)

    loaded = _tool_load_tool_schema(db_session, {"name": "restore_resume_version"}, ctx=ctx)
    assert loaded.discovered_tools == ["restore_resume_version"]
    records = [{"name": "load_tool_schema", "discovered_tools": list(loaded.discovered_tools)}]
    loaded_writes = [
        name
        for record in records
        if record["name"] == "load_tool_schema"
        for name in record["discovered_tools"]
    ]
    turn1 = assemble_turn_tools(
        ctx=ctx,
        factory=factory,
        discovered=loaded.discovered_tools,
        latest_user_text="帮我看看简历",
        relaxed=False,
        session_used_writes=False,
        loaded_writes=loaded_writes,
    )
    assert "restore_resume_version" in _names(turn1)
    for item in turn1:
        assert set(item) == {"type", "function"}
        assert "writes" not in item and "writes" not in item["function"]
    # 跨轮：新一轮没有 load 记录、用户只发「你好」→ 仍剔除写工具。
    next_turn = assemble_turn_tools(
        ctx=ctx,
        factory=factory,
        discovered=loaded.discovered_tools,
        latest_user_text="你好",
        relaxed=False,
        session_used_writes=False,
    )
    assert "restore_resume_version" not in _names(next_turn)


def test_stream_run_exempts_loaded_write_tool_then_filters_next_user_message(client, monkeypatch):
    """真实流式链路：第 1 轮 load 后第 2 轮工具含它并可生成提案；下一条「你好」恢复剔除。"""
    _configure_llm(client)
    resume = client.post(
        "/api/resumes/manual", json={"title": "W18 写工具豁免", "content": {"name": "张三"}}
    )
    assert resume.status_code in (200, 201), resume.text
    resume_id = int(resume.json()["id"])
    version = client.post(f"/api/resumes/{resume_id}/versions", json={"name": "基线"})
    assert version.status_code == 201, version.text
    version_id = int(version.json()["id"])
    conversation = _create_conversation(client)
    provider = _ScriptedProvider(
        [
            [_tool_call("load_tool_schema", {"name": "restore_resume_version"}, "c1")],
            [
                _tool_call(
                    "restore_resume_version",
                    {"resume_id": resume_id, "version_id": version_id},
                    "c2",
                )
            ],
            [],
        ]
    )
    monkeypatch.setattr("app.api.assistant.create_provider", lambda _config: provider)
    response = client.post(
        f"/api/assistant/conversations/{conversation['id']}/messages",
        json={"content": "帮我看看简历"},
    )
    assert response.status_code == 200, response.text
    names0 = _names(provider.requests[0]["tools"])
    names1 = _names(provider.requests[1]["tools"])
    assert "restore_resume_version" not in names0
    assert "restore_resume_version" in names1
    events = _events(response)
    proposals = [event["proposal"] for event in events if event.get("type") == "write_proposal"]
    assert any(item["tool_name"] == "restore_resume_version" for item in proposals)

    provider2 = _ScriptedProvider([[]])
    monkeypatch.setattr("app.api.assistant.create_provider", lambda _config: provider2)
    second = client.post(
        f"/api/assistant/conversations/{conversation['id']}/messages",
        json={"content": "你好"},
    )
    assert second.status_code == 200, second.text
    assert "restore_resume_version" not in _names(provider2.requests[0]["tools"])


@pytest.mark.parametrize(
    "query",
    ["内推 更新", "更新内推", "岗位 匹配"],
)
def test_search_tools_tokenized_query_hits_relevant_tool(db_session: Session, query: str):
    result = _tool_search_tools(db_session, {"query": query, "limit": 10}, ctx=_ctx())
    names = [entry["name"] for entry in json.loads(result.text)["tools"]]
    assert names, f"{query} 应至少命中一个工具"


def test_search_tools_reordered_query_ranks_update_referral(db_session: Session):
    result = _tool_search_tools(db_session, {"query": "内推 更新", "limit": 10}, ctx=_ctx())
    names = [entry["name"] for entry in json.loads(result.text)["tools"]]
    assert "update_referral" in names[:3], names


def test_truncate_tool_result_strict_limit_and_honest_note():
    long_text = "x" * 20_000
    for limit in (8_000, 300, 12, 1):
        out = assistant_limits.truncate_tool_result(long_text, limit)
        assert len(out) <= limit
    no_pagination = assistant_limits.truncate_tool_result(
        long_text, 12_000, supports_pagination=False
    )
    assert len(no_pagination) <= 12_000
    assert "分页/筛选参数重读" not in no_pagination
    assert "无分页参数" in no_pagination
    with_pagination = assistant_limits.truncate_tool_result(
        long_text, 12_000, supports_pagination=True
    )
    assert len(with_pagination) <= 12_000
    assert "分页/筛选参数重读" in with_pagination


def test_dispatch_passes_real_pagination_capability_for_new_read_tools(db_session: Session):
    assert assistant_tool_dispatch.supports_pagination("get_question_bank") is False
    assert assistant_tool_dispatch.supports_pagination("get_interview_review") is False
    assert assistant_tool_dispatch.supports_pagination("list_jobs") is True
    src = inspect.getsource(assistant_tool_dispatch.round_tool_events)
    assert "supports_pagination=supports_pagination(" in src


def _seed_review(client, *, huge_analysis: bool) -> int:
    payload = {
        "job_title": "后端工程师",
        "company": "示例公司",
        "questions": ["讲讲缓存穿透"],
        "analysis": {"transcript": "长复盘记录" * (2800 if huge_analysis else 2)},
        "suggestions": [{"title": "补充量化指标", "detail": "W18-SUGGESTION-MARKER"}],
    }
    resp = client.post("/api/interview/reviews", json=payload)
    assert resp.status_code == 201, resp.text
    return int(resp.json()["id"])


def test_long_review_truncation_keeps_suggestions_and_stays_within_limit(
    client, db_session: Session
):
    """QA-3：19.5k 长复盘经真实截断链路后 ≤12000 且仍能看到 suggestions，不提示假分页参数。"""
    review_id = _seed_review(client, huge_analysis=True)
    tool = get_tool("get_interview_review")
    result = tool.handler(db_session, {"review_id": review_id})
    assert len(result.text) > 12_000
    truncated = assistant_limits.truncate_tool_result(
        result.text,
        12_000,
        supports_pagination=assistant_tool_dispatch.supports_pagination("get_interview_review"),
    )
    assert len(truncated) <= 12_000
    assert "W18-SUGGESTION-MARKER" in truncated
    assert "分页/筛选参数重读" not in truncated


def test_question_bank_text_is_compact_and_groups_first(client, db_session: Session):
    bank = client.post(
        "/api/interview/question-banks",
        json={
            "job_title": "后端工程师",
            "company": "甲公司",
            "groups": [
                {
                    "type": "基础",
                    "questions": [
                        {"question": "Q1 缓存穿透？", "purpose": "基础", "answer_hint": "布隆"}
                    ],
                }
            ],
        },
    )
    assert bank.status_code == 201, bank.text
    outcome = get_action("get_question_bank").run(
        db_session, get_action("get_question_bank").input_model(record_id=bank.json()["id"])
    )
    text = outcome.text
    assert text.index('"groups"') < text.index('"created_at"')
    assert ": " not in text and ", " not in text.split('"transcript"')[0][:400]
    assert isinstance(outcome.data, dict) and outcome.data["groups"]


def test_tool_error_text_exposes_action_error_reason_but_never_plain_exception_secret():
    action_text = tool_error_text(
        "invalid_input: 文件已损坏，无法读取\nTraceback",
        exc=ActionError("invalid_input", "文件已损坏，无法读取"),
    )
    assert action_text == "文件已损坏，无法读取"
    assert "\n" not in action_text and len(action_text) <= 200
    secret = "sk-secret-token stack trace /tmp/x"
    assert "sk-secret" not in tool_error_text(secret, exc=RuntimeError(secret))
    long_action = tool_error_text("x", exc=ActionError("invalid_input", "长" * 500))
    assert len(long_action) <= 200


def _raw_call(name: str, arguments: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": "call_w18",
        "type": "function",
        "function": {"name": name, "arguments": json.dumps(arguments, ensure_ascii=False)},
    }


async def test_run_tool_call_error_results_are_readable_and_do_not_leak(
    db_session: Session, monkeypatch
):
    async def raise_action(*_args, **_kwargs):
        raise ActionError("invalid_request", "文件已损坏，无法读取")

    monkeypatch.setattr(assistant_tool_exec, "execute_tool_async", raise_action)
    record = await assistant_tool_exec.run_tool_call(
        _raw_call("get_overview", {}),
        None,
        _factory(db_session),
        _ctx(),
    )
    assert record["ok"] is False
    assert record["result_text"] == "工具执行失败：文件已损坏，无法读取"
    assert "工具执行失败：工具执行失败" not in record["result_text"]

    async def raise_secret(*_args, **_kwargs):
        raise RuntimeError("sk-secret-token stack trace")

    monkeypatch.setattr(assistant_tool_exec, "execute_tool_async", raise_secret)
    leaked = await assistant_tool_exec.run_tool_call(
        _raw_call("get_overview", {}),
        None,
        _factory(db_session),
        _ctx(),
    )
    assert leaked["result_text"] == "工具执行失败，请稍后重试"
    assert "sk-secret-token" not in leaked["result_text"]
    assert "sk-secret-token" not in leaked["error"]


def _create_referral(client, *, note: str) -> int:
    resp = client.post(
        "/api/referrals",
        json={"company": "乙公司", "referrer_name": "李四", "status": "active", "note": note},
    )
    assert resp.status_code == 201, resp.text
    return int(resp.json()["id"])


def test_referral_note_null_clears_in_legacy_route_and_action(client, db_session: Session):
    rid = _create_referral(client, note="原备注")
    updated = client.patch(f"/api/referrals/{rid}", json={"note": None})
    assert updated.status_code == 200, updated.text
    db_session.expire_all()
    row = db_session.get(__import__("app.models.referral", fromlist=["Referral"]).Referral, rid)
    assert row is not None and row.note == ""

    rid2 = _create_referral(client, note="第二条备注")
    spec = get_action("update_referral")
    payload = spec.input_model(referral_id=rid2, note=None)
    preview = spec.preview(db_session, payload)
    note_change = next(change for change in preview.changes if change.field == "备注")
    assert note_change.after == "（清空）"
    spec.run(db_session, payload)
    db_session.expire_all()
    row2 = db_session.get(__import__("app.models.referral", fromlist=["Referral"]).Referral, rid2)
    assert row2 is not None and row2.note == ""

    rid3 = _create_referral(client, note="保留备注")
    keep = client.patch(f"/api/referrals/{rid3}", json={"status": "submitted"})
    assert keep.status_code == 200, keep.text
    db_session.expire_all()
    row3 = db_session.get(__import__("app.models.referral", fromlist=["Referral"]).Referral, rid3)
    assert row3 is not None and row3.note == "保留备注"


def test_referral_note_null_assistant_proposal_approve_succeeds(client, db_session: Session):
    from app.services.assistant_tools import policy as policy_mod

    rid = _create_referral(client, note="待清空备注入库")
    tool = get_tool("update_referral")
    assert tool.preview is not None
    preview = tool.preview(db_session, {"referral_id": rid, "note": None})
    created = __import__("app.services.assistant_tools.proposal_store", fromlist=["create"]).create(
        policy_mod.build_context(writable=False),
        "update_referral",
        {"referral_id": rid, "note": None},
        preview,
    )
    approved = client.post(f"/api/assistant/write-proposals/{created.proposal_id}/approve")
    assert approved.status_code == 200, approved.text
    assert approved.json()["proposal"]["status"] == "executed"
    db_session.expire_all()
    row = db_session.get(__import__("app.models.referral", fromlist=["Referral"]).Referral, rid)
    assert row is not None and row.note == ""
