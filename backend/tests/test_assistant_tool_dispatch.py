# SPDX-License-Identifier: Apache-2.0
"""Q-39 / Q-40 / Q-41：工具并发分组、计划自检、失败分级与有限退避。

覆盖口径（对应交接任务书 G5）：
* 只读工具并发（上限 4），写工具与 ``apply_start`` 串行；轨迹/消息回填按模型原顺序；
* 首轮计划块识别、空结果自检汇总；
* 工具错误按失败子码分级：可重试才退避（2 次，200/600ms），不可重试直接返回并标记；
  重试上限设 0 时重试消失。
"""

from __future__ import annotations

import asyncio
import time
from types import SimpleNamespace
from typing import Any

import pytest
from app.services.assistant import assistant_tool_dispatch as dispatch
from app.services.assistant.assistant_plan_check import (
    extract_plan_block,
    summarize_plan_steps,
    summarize_self_check,
)
from app.services.assistant.assistant_sources import SourceNumberer
from app.services.assistant.tool_failure_classify import (
    TOOL_MAX_RETRIES,
    backoff_seconds,
    classify_tool_failure,
)
from app.services.assistant_run_trace import RunTraceRecorder
from app.services.assistant_tools import policy as tool_policy


def _ctx() -> tool_policy.ToolExecutionContext:
    return tool_policy.ToolExecutionContext(
        dataset_id="ds",
        dataset_generation=1,
        web_search=False,
        fetch_pages=0,
        relaxed=True,
        writable=True,
    )


def _call(name: str, call_id: str) -> dict:
    return {"id": call_id, "type": "function", "function": {"name": name, "arguments": {}}}


def _record(
    name: str,
    *,
    ok: bool = True,
    error: str = "",
    result: str = "",
    proposal: dict | None = None,
    sources: list[dict] | None = None,
) -> dict:
    return {
        "name": name,
        "arguments": {},
        "args_preview": [],
        "result_text": result,
        "summary": result[:30],
        "link": None,
        "ok": ok,
        "error": error,
        "changed": bool(proposal),
        "sources": sources or [],
        "proposal": proposal,
        "authorization": "not_required",
        "model": "",
        "revision": None,
    }


def _make_run(trace: RunTraceRecorder) -> SimpleNamespace:
    return SimpleNamespace(
        budget=SimpleNamespace(check=lambda: None),
        numberer=SourceNumberer(),
        factory=object(),
        trace=trace,
        provider=SimpleNamespace(last_usage=None, config=None),
        metadata={},
        tool_records=[],
        conversation_id=1,
        assistant_message_id=2,
        user_message_id=3,
        assistant_context={},
    )


def _make_trace() -> RunTraceRecorder:
    recorder = RunTraceRecorder()
    recorder.begin_run(run_id="run-test", conversation_id=1)
    return recorder


# ===== Q-39：只读并发、写工具串行、顺序保持 =====


async def test_read_only_tools_run_within_read_budget(monkeypatch: pytest.MonkeyPatch) -> None:
    """3 个只读工具各睡 0.2s：并发总耗时 ≈0.2s（串行会是 0.6s）。"""
    started: list[tuple[str, float]] = []

    async def fake_run_tool_call(call, numberer, factory, ctx, *, conversation_id, message_id):
        name = call["function"]["name"]
        started.append((name, time.monotonic()))
        await asyncio.sleep(0.2)
        return _record(name, result="ok")

    monkeypatch.setattr(dispatch, "run_tool_call", fake_run_tool_call)
    run = _make_run(_make_trace())
    calls = [
        _call("list_materials", "a"),
        _call("search_knowledge", "b"),
        _call("list_materials", "c"),
    ]

    t0 = time.monotonic()
    ordered, _ = await dispatch.execute_round_calls(
        run, calls, _ctx(), conversation_id=1, message_id=2
    )
    elapsed = time.monotonic() - t0

    # 串行 0.6s；并发应落在 0.35s 内，给调度抖动留余量。
    assert elapsed < 0.35, f"只读工具疑似串行执行：elapsed={elapsed:.3f}s"
    assert [item["record"]["name"] for item in ordered] == [
        "list_materials",
        "search_knowledge",
        "list_materials",
    ]
    assert all(item["batch"] == dispatch.BATCH_READ for item in ordered)
    assert [item["batch_index"] for item in ordered] == [0, 1, 2]


async def test_write_calls_run_after_read_batch_and_serial(monkeypatch: pytest.MonkeyPatch) -> None:
    """写工具排在只读批之后；两个写工具逐条串行、不交错。"""
    timeline: list[tuple[str, str, float]] = []

    async def fake_run_tool_call(call, numberer, factory, ctx, *, conversation_id, message_id):
        name = call["function"]["name"]
        t0 = time.monotonic()
        timeline.append((name, "start", t0))
        await asyncio.sleep(0.05)
        timeline.append((name, "end", time.monotonic()))
        return _record(name, result="ok", proposal={"title": "改动预览"})

    monkeypatch.setattr(dispatch, "run_tool_call", fake_run_tool_call)
    run = _make_run(_make_trace())
    calls = [
        _call("list_materials", "a"),
        _call("create_material", "b"),
        _call("search_knowledge", "c"),
        _call("apply_start", "d"),
    ]

    ordered, _ = await dispatch.execute_round_calls(
        run, calls, _ctx(), conversation_id=1, message_id=2
    )

    starts = {name: t for name, kind, t in timeline if kind == "start"}
    ends = {name: t for name, kind, t in timeline if kind == "end"}
    read_end = max(ends["list_materials"], ends["search_knowledge"])
    # 写工具在只读批次之后发起。
    assert starts["create_material"] >= read_end
    assert starts["apply_start"] >= read_end
    # 写-写串行：第二条写工具的开始不早于第一条的结束。
    assert starts["apply_start"] >= ends["create_material"]
    # 批次标记：只读批 0，写批 1，批内序号各自计数。
    assert ordered[0]["batch"] == dispatch.BATCH_READ
    assert ordered[1]["batch"] == dispatch.BATCH_WRITE
    assert ordered[2]["batch"] == dispatch.BATCH_READ
    assert ordered[3]["batch"] == dispatch.BATCH_WRITE
    assert ordered[1]["batch_index"] == 0
    assert ordered[3]["batch_index"] == 1


async def test_descriptor_order_follows_model_calls(monkeypatch: pytest.MonkeyPatch) -> None:
    """即使只读工具完成顺序颠倒，回填顺序仍等于模型给出的 tool_calls 顺序。"""

    async def fake_run_tool_call(call, numberer, factory, ctx, *, conversation_id, message_id):
        name = call["function"]["name"]
        # 第一条慢、第二条快：完成顺序与下发顺序相反。
        await asyncio.sleep(0.05 if name == "list_materials" else 0.01)
        return _record(name, result="ok")

    monkeypatch.setattr(dispatch, "run_tool_call", fake_run_tool_call)
    run = _make_run(_make_trace())
    calls = [_call("list_materials", "a"), _call("search_knowledge", "b")]

    ordered, _ = await dispatch.execute_round_calls(
        run, calls, _ctx(), conversation_id=1, message_id=2
    )
    assert [item["record"]["name"] for item in ordered] == ["list_materials", "search_knowledge"]


# ===== Q-40：计划块识别与自检汇总 =====


def test_extract_plan_block_recognizes_numbered_steps() -> None:
    text = "## 执行计划\n1. 检索在招岗位\n2. 比对简历匹配度\n3. 给出投递建议"
    block = extract_plan_block(text)
    assert block is not None
    assert "检索在招岗位" in block
    assert "比对简历匹配度" in block
    assert "给出投递建议" in block


def test_extract_plan_block_returns_none_without_steps() -> None:
    assert extract_plan_block("随便聊聊，没有编号步骤。") is None


def test_summarize_self_check_flags_empty_results() -> None:
    records = [
        _record("list_materials", result="共 0 条结果"),
        _record("search_knowledge", result="命中 3 条", sources=[{"url": "https://example.com"}]),
    ]
    summary = summarize_self_check(records)
    assert summary["tools"] == 2
    assert summary["empty_results"] == ["list_materials"]


def test_summarize_plan_steps_maps_records_in_order() -> None:
    """第 10 项：计划步骤按执行记录顺序拿状态；没跑到的步骤是待执行。"""
    plan = "1. 检索岗位\n2. 读取岗位详情\n3. 给出建议"
    records = [
        _record("list_jobs", ok=True),
        _record("get_job", ok=True),
    ]
    steps = summarize_plan_steps(plan, records, finished=True)
    assert [step["status"] for step in steps] == ["done", "done", "pending"]
    # 前缀只剥编号，不能吃掉步骤首字。
    assert steps[0]["text"] == "检索岗位"


def test_summarize_plan_steps_completes_unmatched_steps_after_success() -> None:
    """成功回答可以完成多个计划步骤，不能把没有一一对应工具的步骤留成待执行。"""
    plan = "1. 查找岗位\n2. 汇总进度\n3. 生成周报"
    records = [_record("create_material", ok=True)]

    steps = summarize_plan_steps(plan, records, finished=True, succeeded=True)

    assert [step["status"] for step in steps] == ["done", "done", "done"]


def test_summarize_plan_steps_failure_keeps_later_steps_pending() -> None:
    """中途失败：该步 failed，后续即使还有记录也不再标已完成。"""
    plan = "1. 检索岗位\n2. 读取岗位详情\n3. 给出建议"
    records = [
        _record("list_jobs", ok=True),
        _record("get_job", ok=False),
        _record("list_materials", ok=True),
    ]
    steps = summarize_plan_steps(plan, records, finished=True)
    assert [step["status"] for step in steps] == ["done", "failed", "pending"]


def test_summarize_plan_steps_running_before_finish() -> None:
    """流式期间：第一条还没有记录对应的步骤是「进行中」，不冒充已完成。"""
    steps = summarize_plan_steps("1. 检索岗位\n2. 给出建议", [], finished=False)
    assert [step["status"] for step in steps] == ["running", "pending"]


# ===== Q-41：失败分级、退避表与重试上限 =====


def test_classify_retryable_by_normalized_copy() -> None:
    assert classify_tool_failure("网络请求失败，请检查连接后重试")["retryable"] is True
    assert classify_tool_failure("执行超时，请稍后重试")["retryable"] is True
    assert classify_tool_failure("对象不存在或已被删除")["retryable"] is False
    assert classify_tool_failure("没有权限执行这个操作")["retryable"] is False
    assert classify_tool_failure("参数不合法，请检查后重试")["retryable"] is False
    assert classify_tool_failure("")["retryable"] is False


def test_backoff_schedule_is_two_then_six_hundred_ms() -> None:
    assert backoff_seconds(0) == pytest.approx(0.2)
    assert backoff_seconds(1) == pytest.approx(0.6)
    assert backoff_seconds(2) == 0.0
    assert backoff_seconds(-1) == 0.0


async def test_retryable_failure_retries_within_budget(monkeypatch: pytest.MonkeyPatch) -> None:
    attempts = {"n": 0}

    async def fake_run_tool_call(call, numberer, factory, ctx, *, conversation_id, message_id):
        attempts["n"] += 1
        if attempts["n"] == 1:
            return _record(
                "list_materials",
                ok=False,
                error="网络请求失败，请检查连接后重试",
                result="工具执行失败：网络请求失败，请检查连接后重试",
            )
        return _record("list_materials", result="ok")

    async def _no_sleep(_seconds: float) -> None:
        return None

    monkeypatch.setattr(dispatch, "run_tool_call", fake_run_tool_call)
    monkeypatch.setattr(dispatch.asyncio, "sleep", _no_sleep)
    run = _make_run(_make_trace())

    ordered, _ = await dispatch.execute_round_calls(
        run, [_call("list_materials", "a")], _ctx(), conversation_id=1, message_id=2
    )
    record = ordered[0]["record"]
    assert attempts["n"] == 2
    assert record["retryable"] is True
    assert record["retries"] == 1


async def test_non_retryable_failure_is_not_retried(monkeypatch: pytest.MonkeyPatch) -> None:
    attempts = {"n": 0}

    async def fake_run_tool_call(call, numberer, factory, ctx, *, conversation_id, message_id):
        attempts["n"] += 1
        return _record(
            "create_material",
            ok=False,
            error="没有权限执行这个操作",
            result="工具执行失败：没有权限执行这个操作",
        )

    monkeypatch.setattr(dispatch, "run_tool_call", fake_run_tool_call)
    run = _make_run(_make_trace())

    ordered, _ = await dispatch.execute_round_calls(
        run, [_call("create_material", "a")], _ctx(), conversation_id=1, message_id=2
    )
    record = ordered[0]["record"]
    assert attempts["n"] == 1
    assert record["retryable"] is False
    assert record["retries"] == 0


async def test_zero_retry_budget_disables_retry(monkeypatch: pytest.MonkeyPatch) -> None:
    """反证：重试上限设 0，可重试错误也只执行一次、不再退避。"""
    attempts = {"n": 0}

    async def fake_run_tool_call(call, numberer, factory, ctx, *, conversation_id, message_id):
        attempts["n"] += 1
        return _record(
            "list_materials",
            ok=False,
            error="执行超时，请稍后重试",
            result="工具执行失败：执行超时，请稍后重试",
        )

    monkeypatch.setattr(dispatch, "run_tool_call", fake_run_tool_call)
    monkeypatch.setattr(dispatch, "TOOL_MAX_RETRIES", 0)
    run = _make_run(_make_trace())

    ordered, _ = await dispatch.execute_round_calls(
        run, [_call("list_materials", "a")], _ctx(), conversation_id=1, message_id=2
    )
    record = ordered[0]["record"]
    assert attempts["n"] == 1
    assert record["retryable"] is True
    assert record["retries"] == 0
    assert TOOL_MAX_RETRIES == 2  # 模块常量本身未被改写


def test_plan_and_self_check_persist_to_message_context(
    client: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    """编排层：首轮计划块与自检汇总落进助手消息 context（复用既有消息流，不开弹窗）。"""
    from app.services.llm.base import LLMDelta
    from tests.test_assistant import (
        _configure_llm,
        _create_conversation,
        _events,
        _ScriptedProvider,
        _tool_call,
    )

    _configure_llm(client)

    async def fake_round_tool_events(
        run,
        calls,
        ctx,
        *,
        messages,
        search_budget,
        seen_source_urls,
        collected_sources,
        tool_result_limit,
        truncate_tool_result,
    ):
        for call in calls:
            record = _record(call["function"]["name"], result="共 0 条结果")
            run.tool_records.append(record)
            messages.append(
                {
                    "role": "tool",
                    "tool_call_id": call.get("id") or "",
                    "content": record["result_text"],
                }
            )
            yield {
                "type": "tool",
                "name": record["name"],
                "arguments": {},
                "args_preview": [],
                "preview": None,
                "summary": record["summary"],
                "link": None,
                "ok": True,
                "error": "",
                "changed": False,
                "retryable": None,
            }

    monkeypatch.setattr(
        "app.services.assistant.assistant_stream_run.round_tool_events", fake_round_tool_events
    )
    provider = _ScriptedProvider(
        [
            [
                LLMDelta(text="## 执行计划\n1. 检索在招岗位\n2. 比对简历匹配度"),
                _tool_call("list_materials", {}),
            ],
            [LLMDelta(text="自检结论：已覆盖在招岗位检索，部分信息待补充。")],
        ]
    )
    monkeypatch.setattr("app.api.assistant.create_provider", lambda _config: provider)
    conversation = _create_conversation(client)

    response = client.post(
        f"/api/assistant/conversations/{conversation['id']}/messages",
        json={"content": "帮我看看在招岗位并比对简历"},
    )
    events = _events(response)
    assert events[-1]["type"] == "done"

    assistant = client.get(f"/api/assistant/conversations/{conversation['id']}").json()["messages"][
        1
    ]
    context = assistant["context"]
    assert "检索在招岗位" in context["plan"]
    assert "比对简历匹配度" in context["plan"]
    assert context["self_check"]["tools"] == 1
    assert context["self_check"]["empty_results"] == ["list_materials"]


def test_prompt_carries_plan_trigger_and_self_check_rules() -> None:
    """计划触发条件写进提示词（多动作 / 写操作 / 跨 3+ 工具），不用步数阈值硬编码。"""
    from pathlib import Path

    prompt = (
        Path(__file__).resolve().parents[1] / "app" / "prompts" / "assistant_system.md"
    ).read_text(encoding="utf-8")
    assert "多动作" in prompt
    assert "写操作" in prompt
    assert "3 个以上工具" in prompt
    assert "没查到" in prompt
    assert "自检" in prompt
