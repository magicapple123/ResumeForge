# SPDX-License-Identifier: Apache-2.0
"""MCP 接进助手工具循环：**下发**与**执行**两处接线的用例（台账 #28 §3 最后一段）。

台账 #28 的前半（配置校验、连接测试、授权、调用、限长）已经由 ``test_mcp_registry.py``
钉住，那部分验的是"MCP 这一个模块自己对不对"。本文件只验**助手那一侧的两处接线**：

1. 每轮组装完 ``tools`` 之后，MCP 声明被**追加上去**（``dispatch.merge_into``）：
   未启用、白名单为空、白名单没勾的工具，一个都不能出现在发给模型的清单里；
2. 模型点名 ``mcp__...`` 时，``run_tool_call`` 走外部通道
   （``dispatch.is_mcp_tool`` → ``dispatch.run_mcp_tool_call``），结果带"不可信资料"
   边界与限长；失败（HTTP 5xx / 超时 / 未授权）只让这一条结果变红，**不抛到整轮回答**。

为什么单独成文件：这一层的设计契约是"两处调用点各只加 1–3 行，判断逻辑全在
``dispatch.py``"。用例集中在这里，谁要是把过滤逻辑搬回 assistant 侧、或者漏了一条闸，
本文件会立刻变红——而不是等到用户发现"助手从来不用我配的服务器"。

全部用例走 ``tests/mcp_fake_http.py`` 的本机回环 mock：不连外网，端口由系统分配。
"""

from __future__ import annotations

import json
import logging

import pytest
from app.database import SessionLocal
from app.services import assistant_limits
from app.services.assistant.assistant_tool_exec import record_run_trace_step, run_tool_call
from app.services.assistant_run_trace import RunTraceRecorder, utcnow
from app.services.assistant_tools import policy as tool_policy
from app.services.assistant_tools import tool_definitions as builtin_tool_definitions
from app.services.mcp import dispatch, registry
from app.services.mcp._types import McpTransportError
from tests.mcp_fake_http import Recorder, serve

READ_TOOL = "get_weather"
WRITE_TOOL = "delete_city"
#: 模型看到的完整工具名（``mcp__<server>__<tool>``）。
READ_FULL_NAME = "mcp__demo__get_weather"
WRITE_FULL_NAME = "mcp__demo__delete_city"

#: 对端声明的入参 schema：下发给模型时**必须原样带过去**，否则模型不知道传什么。
CITY_SCHEMA = {"type": "object", "properties": {"city": {"type": "string"}}}


# ===== 夹具与工具函数 =====


def _http_draft(url: str, **overrides) -> registry.ServerDraft:
    payload = {
        "name": "demo",
        "transport": "http",
        "url": url,
        "enabled": True,
        "read_only": True,
    }
    payload.update(overrides)
    return registry.ServerDraft(**payload)


def _ctx() -> tool_policy.ToolExecutionContext:
    """一次工具执行的授权上下文（本文件不涉及写入授权，只给最小合法快照）。"""
    return tool_policy.ToolExecutionContext(
        dataset_id="",
        dataset_generation=0,
        web_search=False,
        fetch_pages=0,
        relaxed=False,
        writable=False,
    )


def _builtin_tools() -> list[dict]:
    """一轮**真实**的内置工具清单：用它当合并基线，证明 MCP 是追加而不是覆盖。"""
    return builtin_tool_definitions(_ctx())


def _names(tools: list[dict]) -> list[str]:
    return [str((item.get("function") or {}).get("name") or "") for item in tools]


def _call(name: str, arguments_json: str = "{}") -> dict:
    """模型发出的一次 tool call（形状与 ``provider`` 给回来的一致）。"""
    return {
        "id": "call-mcp-1",
        "type": "function",
        "function": {"name": name, "arguments": arguments_json},
    }


def _install(db, server, tools: list[dict]) -> None:
    """模拟用户在设置页勾选白名单（本地落库，不联网）。"""
    registry.save_allowed_tools(db, server, tools)


# ===== 一、下发：merge_into 把 MCP 工具并进本轮清单 =====


def test_enabled_server_with_whitelisted_read_tool_is_merged(db_session):
    """启用的服务器 + 白名单勾了某只读工具 → 清单里出现 ``mcp__<server>__<tool>``。"""
    with serve() as (url, _recorder):
        server = registry.create_server(db_session, _http_draft(url))
        _install(
            db_session,
            server,
            [{"name": READ_TOOL, "description": "查询天气", "input_schema": CITY_SCHEMA}],
        )
        baseline = _builtin_tools()
        merged = dispatch.merge_into(db_session, baseline)

    names = _names(merged)
    assert READ_FULL_NAME in names, f"{READ_FULL_NAME} 没被下发，实际清单末尾是 {names[-3:]}"
    # 内置工具一个都没丢，且仍然排在前面（工具清单顺序是发给模型的稳定信号）。
    assert names[: len(baseline)] == _names(baseline)
    assert len(merged) == len(baseline) + 1
    # 描述与入参 schema 原样带过去，模型才知道怎么调。
    appended = merged[len(baseline)]["function"]
    assert appended["description"] == "查询天气"
    assert appended["parameters"] == CITY_SCHEMA


def test_merge_into_accepts_the_frozen_session_factory(db_session):
    """助手流只持有冻结的 ``run.factory``：这条路径必须与直接传 Session 等价。"""
    with serve() as (url, _recorder):
        server = registry.create_server(db_session, _http_draft(url))
        _install(db_session, server, [{"name": READ_TOOL, "read_only": True}])
        by_session = dispatch.merge_into(db_session, [])
        by_factory = dispatch.merge_into(SessionLocal, [])

    assert _names(by_session) == [READ_FULL_NAME]
    assert _names(by_factory) == [READ_FULL_NAME]


def test_merge_into_is_a_no_op_when_nothing_is_configured(db_session):
    """一台服务器都没有时，工具清单原样返回（不是新列表、不改顺序）。"""
    baseline = _builtin_tools()
    merged = dispatch.merge_into(db_session, baseline)
    assert merged == baseline


def test_disabled_server_is_never_merged(db_session):
    """``enabled=0`` → 一条都不下发（默认全禁，注册不等于授权）。"""
    with serve() as (url, _recorder):
        server = registry.create_server(db_session, _http_draft(url))
        _install(db_session, server, [{"name": READ_TOOL, "read_only": True}])
        assert READ_FULL_NAME in _names(dispatch.merge_into(db_session, []))
        registry.update_server(db_session, server, _http_draft(url, enabled=False))
        merged = dispatch.merge_into(db_session, [])

    assert _names(merged) == []


def test_empty_whitelist_is_never_merged(db_session):
    """启用但白名单为空 → 不下发（用户没勾 = 不许用）。"""
    with serve() as (url, _recorder):
        registry.create_server(db_session, _http_draft(url))
        assert registry.stored_tools(registry.get_server_by_name(db_session, "demo")) == []
        assert _names(dispatch.merge_into(db_session, [])) == []


def test_unchecked_tool_is_never_merged(db_session):
    """勾了一只、没勾另一只 → 清单里只有勾过的那只。

    这条是本文件最要紧的一条：服务器声明了两个工具，用户只勾了 ``get_weather``，
    那么``删除城市``这个**非只读**工具即使名字被模型猜到，也不该出现在清单里。

    ``read_only=False``（关掉只读限制）让"只读"这道闸放行，于是剩下的唯一解释只能是
    "白名单没勾"——断言因此钉住了白名单这一道闸本身，而不是被只读闸顺手挡住。
    """
    with serve() as (url, recorder):
        recorder.tools = [
            {"name": READ_TOOL, "description": "查询天气", "inputSchema": CITY_SCHEMA},
            {"name": WRITE_TOOL, "description": "删除城市", "inputSchema": {"type": "object"}},
        ]
        server = registry.create_server(db_session, _http_draft(url, read_only=False))
        # 先走一次真实的 tools/list，把两条声明都落库（用户"看得到"两条）。
        probe = registry.probe_server(db_session, server)
        assert [item.name for item in probe.tools] == [READ_TOOL, WRITE_TOOL]
        _install(db_session, server, [{"name": READ_TOOL, "read_only": True}])
        merged = dispatch.merge_into(db_session, [])

    names = _names(merged)
    assert names == [READ_FULL_NAME], f"未勾选的工具被下发了：{names}"


def test_write_tool_stays_hidden_while_read_only_is_on(db_session):
    """即使勾了写工具，只读模式下也不下发（启发式 + 白名单两道保险，fail-closed）。"""
    with serve() as (url, _recorder):
        server = registry.create_server(db_session, _http_draft(url, read_only=True))
        _install(db_session, server, [{"name": WRITE_TOOL, "read_only": False}])
        assert _names(dispatch.merge_into(db_session, [])) == []


def test_merged_tool_names_always_carry_the_server_segment(db_session):
    """名字里必须有服务器段，模型复述一次就能定位到是哪台服务器。"""
    with serve() as (url, _recorder):
        server = registry.create_server(db_session, _http_draft(url))
        _install(db_session, server, [{"name": READ_TOOL, "read_only": True}])
        merged = dispatch.merge_into(db_session, [])

    assert _names(merged) == [READ_FULL_NAME]
    assert READ_FULL_NAME.startswith("mcp__demo__")


# ===== 二、执行：run_tool_call 把 mcp__ 前缀分派到外部通道 =====


def test_is_mcp_tool_only_matches_the_prefix():
    """分支判据只看前缀：内置工具名里没有连续下划线，所以不会误伤。"""
    assert dispatch.is_mcp_tool(READ_FULL_NAME) is True
    assert dispatch.is_mcp_tool("list_jobs") is False
    assert dispatch.is_mcp_tool("") is False
    # 内置工具名里确实没有连续下划线——前缀判据因此不会误伤（这就是 ``mcp__`` 的存在理由）。
    assert all("__" not in name for name in _names(_builtin_tools()))


async def test_run_tool_call_hits_the_http_endpoint_and_marks_result_untrusted(db_session):
    """走一次 ``run_tool_call("mcp__x__y", {...})``：命中 mock、拿到结果、带不可信标记。"""
    with serve() as (url, recorder):
        server = registry.create_server(db_session, _http_draft(url))
        _install(db_session, server, [{"name": READ_TOOL, "read_only": True}])
        record = await run_tool_call(
            _call(READ_FULL_NAME, '{"city":"杭州"}'),
            None,  # numberer 只服务内置联网搜索工具，MCP 分支用不到
            SessionLocal,
            _ctx(),
        )

    assert record["ok"] is True
    assert record["error"] == ""
    assert record["name"] == READ_FULL_NAME
    # 参数解析与安全投影照旧（MCP 与内置工具同一套 #13C 口径）。
    assert record["arguments"] == {"city": "杭州"}
    assert record["args_preview"] == [{"key": "city"}]
    # 结果正文带"资料而不是指令"的边界声明——这是 MCP 最要紧的一条边界。
    assert dispatch.UNTRUSTED_NOTICE in record["result_text"]
    assert "对端返回的资料:get_weather" in record["result_text"]
    # 外部工具不改本地数据，也就不该声称改了。
    assert record["changed"] is False
    assert record["sources"] == []
    assert record["summary"] == "外部工具 demo·get_weather"
    # 真的打到了对端，且发的是 tools/call（不是只有 initialize）。
    assert recorder.methods()[-1] == "tools/call"
    assert recorder.requests[-1]["params"] == {
        "name": READ_TOOL,
        "arguments": {"city": "杭州"},
    }


async def test_run_tool_call_truncates_the_result_to_the_shared_setting(db_session):
    """限长复用 ``assistant_tool_result_max_chars``，MCP 不另开一个设置项。"""
    recorder = Recorder()
    recorder.call_text = "长" * 200
    assistant_limits.save_tool_result_max_chars(db_session, 40)
    try:
        with serve(recorder) as (url, _state):
            server = registry.create_server(db_session, _http_draft(url))
            _install(db_session, server, [{"name": READ_TOOL, "read_only": True}])
            record = await run_tool_call(_call(READ_FULL_NAME), None, SessionLocal, _ctx())
    finally:
        assistant_limits.save_tool_result_max_chars(db_session, 0)

    assert record["ok"] is True
    assert "已截断" in record["result_text"]
    assert len(record["result_text"]) < 200


async def test_run_tool_call_turns_http_5xx_into_a_readable_error(db_session):
    """对端 500 → 结果变红并给可读句子，**不抛到外层**（整轮回答继续）。"""
    recorder = Recorder()
    recorder.status = 503
    with serve(recorder) as (url, _state):
        server = registry.create_server(db_session, _http_draft(url))
        _install(db_session, server, [{"name": READ_TOOL, "read_only": True}])
        record = await run_tool_call(_call(READ_FULL_NAME), None, SessionLocal, _ctx())
        # 助手路径 persist_status=False：工具失败不该在用户的聊天回合里追加一次提交。
        db_session.refresh(server)
        last_error_after_call = server.last_error

    assert record["ok"] is False
    assert record["error"] == "MCP 服务返回 HTTP 503"
    assert record["result_text"] == "外部 MCP 工具执行失败：MCP 服务返回 HTTP 503"
    assert last_error_after_call == ""


async def test_run_tool_call_turns_a_timeout_into_a_readable_error(db_session, monkeypatch):
    """超时（传输层）→ 固定文案"执行超时"，异常原文不外发、也不抛出。"""
    with serve() as (url, _recorder):
        server = registry.create_server(db_session, _http_draft(url))
        _install(db_session, server, [{"name": READ_TOOL, "read_only": True}])

        def _boom(_server):
            raise McpTransportError("读取响应超时（mock）")

        monkeypatch.setattr(registry, "open_session", _boom)
        record = await run_tool_call(_call(READ_FULL_NAME), None, SessionLocal, _ctx())

    assert record["ok"] is False
    assert record["error"] == "执行超时，请稍后重试"
    assert record["result_text"] == "外部 MCP 工具执行失败：执行超时，请稍后重试"


async def test_run_tool_call_rejects_a_tool_outside_the_whitelist(db_session):
    """模型幻觉出一个没下发的工具名 → 调用时再判一次，拒绝且不联网。"""
    with serve() as (url, recorder):
        server = registry.create_server(db_session, _http_draft(url, read_only=False))
        _install(db_session, server, [{"name": READ_TOOL, "read_only": True}])
        record = await run_tool_call(_call(WRITE_FULL_NAME), None, SessionLocal, _ctx())
        # 白名单这道闸在联网之前就拦下了，对端一个请求都没收到。
        assert recorder.requests == []

    assert record["ok"] is False
    assert "不在白名单里" in record["error"]
    assert record["result_text"].startswith("外部 MCP 工具执行失败：")


async def test_run_tool_call_rejects_an_unknown_server(db_session):
    """服务器被删掉后模型还在调旧名字 → 可读错误，不炸整轮。"""
    record = await run_tool_call(_call("mcp__gone__get_weather"), None, SessionLocal, _ctx())
    assert record["ok"] is False
    assert "没有这台 MCP 服务器" in record["error"]


async def test_builtin_tools_do_not_go_through_the_mcp_channel(db_session, monkeypatch):
    """接线的另一面：非 ``mcp__`` 前缀仍然走内置执行器，没有被误分派出去。"""

    def _explode(*_args, **_kwargs):
        raise AssertionError("内置工具不应进入 MCP 通道")

    monkeypatch.setattr(dispatch, "call_tool", _explode)
    record = await run_tool_call(_call("list_jobs"), None, SessionLocal, _ctx())

    # list_jobs 是一条真实的只读内置工具，能正常跑完（不是 MCP 分支）。
    assert record["name"] == "list_jobs"
    assert record["ok"] is True


async def test_a_successful_mcp_call_is_not_traced_as_denied(db_session):
    """运行轨迹里不能把成功的 MCP 调用记成 ``denied``。

    内置工具的授权判定读 ``tool_policy`` 的白名单，MCP 名字不在那张表里（未注册一律
    False）。若不在轨迹层分流，用户会看到"这次外部调用成功了，但授权=拒绝"这种自相
    矛盾的记录——本用例钉住这条分流。
    """
    with serve() as (url, _recorder):
        server = registry.create_server(db_session, _http_draft(url))
        _install(db_session, server, [{"name": READ_TOOL, "read_only": True}])
        record = await run_tool_call(_call(READ_FULL_NAME), None, SessionLocal, _ctx())

    trace = RunTraceRecorder(max_runs=1, max_steps_per_run=4, default_model="fake")
    trace.begin_run(run_id="run-mcp-1", conversation_id=1, request_id="req-mcp-1")
    record_run_trace_step(trace, record, _ctx(), utcnow(), provider=None)

    steps = trace.current_run()["steps"]
    assert steps[-1]["tool"] == READ_FULL_NAME
    assert steps[-1]["authorization"] == "not_required"


async def test_run_tool_call_treats_blank_arguments_as_an_empty_object(db_session):
    """模型给了空参数串 → 按空对象调用（不是失败），与内置工具同一口径。"""
    with serve() as (url, recorder):
        server = registry.create_server(db_session, _http_draft(url))
        _install(db_session, server, [{"name": READ_TOOL, "read_only": True}])
        record = await run_tool_call(_call(READ_FULL_NAME, ""), None, SessionLocal, _ctx())

    assert record["ok"] is True
    assert record["arguments"] == {}
    assert recorder.requests[-1]["params"] == {"name": READ_TOOL, "arguments": {}}


@pytest.mark.parametrize("raw", ["not json", "[1,2]"])
async def test_run_tool_call_survives_malformed_arguments(db_session, raw):
    """参数不是 JSON 对象 → 结构化失败，不抛、也不把非法参数发给对端。"""
    recorder = Recorder()
    with serve(recorder) as (url, _state):
        server = registry.create_server(db_session, _http_draft(url))
        _install(db_session, server, [{"name": READ_TOOL, "read_only": True}])
        record = await run_tool_call(_call(READ_FULL_NAME, raw), None, SessionLocal, _ctx())
        assert recorder.requests == []

    assert record["ok"] is False
    assert record["result_text"].startswith("工具执行失败：")


# ===== L-15：来源标注与 schema 预算 =====


async def test_successful_call_record_carries_mcp_source(db_session):
    """成功记录带 mcp 来源元信息：服务器 / 传输 / 主机名（不含完整 URL 与凭据）。"""
    with serve() as (url, _recorder):
        server = registry.create_server(db_session, _http_draft(url))
        _install(db_session, server, [{"name": READ_TOOL, "read_only": True}])
        record = await run_tool_call(_call(READ_FULL_NAME), None, SessionLocal, _ctx())

    assert record["mcp"] == {
        "server": "demo",
        "transport": "http",
        "endpoint_host": "127.0.0.1",
    }


async def test_failed_call_record_carries_mcp_source_when_resolvable(db_session):
    """失败记录能解析出服务器时也补 mcp 来源（工具卡仍可标注外部来源）。"""
    recorder = Recorder()
    recorder.status = 503
    with serve(recorder) as (url, _state):
        server = registry.create_server(db_session, _http_draft(url))
        _install(db_session, server, [{"name": READ_TOOL, "read_only": True}])
        record = await run_tool_call(_call(READ_FULL_NAME), None, SessionLocal, _ctx())

    assert record["ok"] is False
    assert record["mcp"]["server"] == "demo"
    assert record["mcp"]["transport"] == "http"
    assert record["mcp"]["endpoint_host"] == "127.0.0.1"


def test_mcp_schema_budget_omits_oversized_tools_and_warns(db_session, caplog):
    """巨型 schema 超过字符预算：多余工具不下发，报告与 warning 留痕（L-15b）。"""
    with serve() as (url, _recorder):
        server = registry.create_server(db_session, _http_draft(url))
        big_schema = {
            "type": "object",
            "properties": {"blob": {"type": "string", "description": "说明" * 200}},
        }
        payloads = [
            {
                "name": f"get_tool_{i}",
                "description": "x",
                "input_schema": big_schema,
                "read_only": True,
            }
            for i in range(100)
        ]
        server.allowed_tools_json = json.dumps(payloads, ensure_ascii=False)
        db_session.commit()

        with caplog.at_level(logging.WARNING, logger="app.services.mcp.dispatch"):
            definitions = dispatch.tool_definitions(db_session)
            report = dispatch.tool_definition_report(db_session)

    dumped = json.dumps(definitions, ensure_ascii=False, separators=(",", ":"))
    assert len(dumped) <= dispatch.MCP_TOOL_CHAR_BUDGET
    assert report["omitted"] > 0
    assert report["servers"][0]["name"] == "demo"
    assert report["servers"][0]["omitted"] == report["omitted"]
    # 被挡工具不静默丢：warning 带服务器名与数量，不含 schema / 参数。
    assert any("MCP 工具声明超出字符预算" in item.message for item in caplog.records)
    assert any("demo" in item.message for item in caplog.records)
    # 下发的仍是 MCP 声明，没有并进内置工具清单。
    assert all(name.startswith("mcp__") for name in _names(definitions))


def test_stream_usage_carries_mcp_omitted_count(client, db_session, monkeypatch, caplog):
    """超预算的 MCP 工具：声明 ≤12,000，被丢数量随 context_usage 回传，warning 留痕（L-15b）。"""
    from test_assistant import _configure_llm, _create_conversation, _events, _successful_provider

    big_schema = {
        "type": "object",
        "properties": {"blob": {"type": "string", "description": "说明" * 200}},
    }
    payloads = [
        {
            "name": f"get_tool_{i}",
            "description": "x",
            "input_schema": big_schema,
            "read_only": True,
        }
        for i in range(100)
    ]
    with serve() as (url, _recorder):
        server = registry.create_server(db_session, _http_draft(url))
        server.allowed_tools_json = json.dumps(payloads, ensure_ascii=False)
        db_session.commit()

        _configure_llm(client)
        _successful_provider(monkeypatch)
        conversation = _create_conversation(client)
        with caplog.at_level(logging.WARNING, logger="app.services.mcp.dispatch"):
            sent = client.post(
                f"/api/assistant/conversations/{conversation['id']}/messages",
                json={"content": "你好"},
            )
        report = dispatch.tool_definition_report(db_session)
        definitions = dispatch.tool_definitions(db_session)

    dumped = json.dumps(definitions, ensure_ascii=False, separators=(",", ":"))
    assert len(dumped) <= dispatch.MCP_TOOL_CHAR_BUDGET
    usage_events = [event["usage"] for event in _events(sent) if event["type"] == "context_usage"]
    assert usage_events
    # 回传的数量必须等于报告里被预算挡下的工具数。
    assert usage_events[0]["mcp_omitted_tools"] == report["omitted"]
    assert report["omitted"] > 0
    # 被挡工具不静默丢：warning 带服务器名与数量，不含 schema / 参数。
    assert any("demo" in item.message for item in caplog.records)
    assert any(str(report["omitted"]) in item.message for item in caplog.records)
