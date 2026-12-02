# SPDX-License-Identifier: Apache-2.0
"""本轮工具结果的累计预算（需求 #5 C2）：纯函数层，毫秒级。

守四件事：

1. 没超预算时**一条都不动**（原样返回同一份列表，不做无意义的复制）；
2. 超了就从**最旧**的只读结果开始遮蔽，最近的几条（3–5）不动；
3. **写工具**与未注册工具（MCP 等）的结果永不裁——那是"我刚改了什么"的证据；
4. 占位文案写明「可用相同参数重读」，且已经遮蔽过的不重复遮蔽（幂等）。
"""

from __future__ import annotations

from app.services.assistant.assistant_compaction import PLACEHOLDER_PREFIX
from app.services.assistant.assistant_tool_budget import (
    KEEP_RECENT_TOOL_RESULTS,
    TURN_TOOL_RESULT_BUDGET_CHARS,
    enforce_turn_tool_budget,
    tool_writes,
    turn_tool_result_chars,
)


def _round(messages: list[dict], *, name: str, call_id: str, chars: int) -> list[dict]:
    """追加"一次工具调用 + 结果"的两条消息（结构要能配对上，占位文案靠它认名字）。"""
    messages.append(
        {
            "role": "assistant",
            "content": "",
            "tool_calls": [
                {"id": call_id, "type": "function", "function": {"name": name, "arguments": "{}"}}
            ],
        }
    )
    messages.append({"role": "tool", "tool_call_id": call_id, "content": "结" * chars})
    return messages


def _tool_contents(messages: list[dict]) -> list[str]:
    return [str(message["content"]) for message in messages if message.get("role") == "tool"]


def test_under_budget_returns_the_same_list_untouched():
    messages = [{"role": "system", "content": "pin"}] + _round(
        [], name="get_resume_status", call_id="c1", chars=1_000
    )
    same, masked = enforce_turn_tool_budget(messages)
    assert masked == 0
    assert same is messages
    assert turn_tool_result_chars(messages) == 1_000


def test_zero_budget_disables_the_layer():
    """``budget_chars<=0`` = 关闭这一层（沿用单条上限的老行为），不是"全裁掉"。"""
    messages = _round([], name="get_resume_status", call_id="c1", chars=50_000)
    same, masked = enforce_turn_tool_budget(messages, budget_chars=0)
    assert masked == 0 and same is messages


def test_over_budget_masks_from_the_oldest_and_keeps_the_recent_ones():
    messages: list[dict] = [{"role": "system", "content": "pin"}]
    for index in range(8):
        _round(messages, name="get_resume_status", call_id=f"c{index}", chars=5_000)
    before = turn_tool_result_chars(messages)
    assert before > TURN_TOOL_RESULT_BUDGET_CHARS

    masked_messages, masked = enforce_turn_tool_budget(messages)
    assert masked > 0
    assert turn_tool_result_chars(masked_messages) <= TURN_TOOL_RESULT_BUDGET_CHARS
    contents = _tool_contents(masked_messages)
    # 最近 KEEP_RECENT_TOOL_RESULTS 条原样保留。
    for text in contents[-KEEP_RECENT_TOOL_RESULTS:]:
        assert not text.startswith(PLACEHOLDER_PREFIX)
    # 遮蔽从最旧开始：被换掉的一定是最前面那几条，不会越过中间的保留窗口。
    replaced = [index for index, text in enumerate(contents) if text.startswith(PLACEHOLDER_PREFIX)]
    assert replaced == list(range(len(replaced)))
    assert replaced[-1] < len(contents) - KEEP_RECENT_TOOL_RESULTS
    # 占位文案要告诉模型"还能拿回来"（否则它以为数据没了）。
    assert "可用相同参数重读" in contents[0]
    # 只换 content：消息条数与 tool_call_id 一个都不动（否则真实 API 会 400）。
    assert len(masked_messages) == len(messages)
    original_ids = [m.get("tool_call_id") for m in messages if m.get("role") == "tool"]
    assert [
        m.get("tool_call_id") for m in masked_messages if m.get("role") == "tool"
    ] == original_ids


def test_recent_results_alone_can_exceed_the_budget_and_we_accept_the_residual():
    """保留窗口里的结果不裁——即使它们自己就超预算。

    这是刻意选的取舍：刚拿到的结果正在被引用，裁掉等于让模型重新跑一遍工具（还可能
    拿到不同的数据）。宁可这一轮超一点，也不动最近几条。
    """
    messages: list[dict] = []
    for index in range(6):
        _round(messages, name="get_resume_status", call_id=f"c{index}", chars=10_000)
    masked_messages, masked = enforce_turn_tool_budget(messages, budget_chars=5_000)
    contents = _tool_contents(masked_messages)
    # 只裁掉了保留窗口之前的 2 条，剩下 4 条（40,000 字符）仍在预算之上。
    assert masked == 2
    assert all(text.startswith(PLACEHOLDER_PREFIX) for text in contents[:2])
    assert not any(text.startswith(PLACEHOLDER_PREFIX) for text in contents[2:])


def test_write_tool_results_are_never_trimmed():
    """写工具的结果是"我刚改了什么"的证据：裁掉就只能重跑一次写入。"""
    messages: list[dict] = []
    _round(messages, name="update_resume_field", call_id="w1", chars=30_000)
    for index in range(5):
        _round(messages, name="get_resume_status", call_id=f"c{index}", chars=1_000)
    masked_messages, masked = enforce_turn_tool_budget(messages, budget_chars=5_000)
    contents = _tool_contents(masked_messages)
    assert masked >= 1
    # 写工具那条（最旧）原样保留；被裁的是只读结果。
    assert not contents[0].startswith(PLACEHOLDER_PREFIX)
    assert any(text.startswith(PLACEHOLDER_PREFIX) for text in contents[1:])


def test_unregistered_tools_are_treated_as_writers():
    """MCP / 未注册工具 fail-closed：按写处理，宁可不裁也不误伤。"""
    assert tool_writes("update_resume_field") is True
    assert tool_writes("get_resume_status") is False
    assert tool_writes("mcp__some_server__thing") is True
    messages: list[dict] = []
    _round(messages, name="mcp__some_server__thing", call_id="m1", chars=30_000)
    for index in range(4):
        _round(messages, name="get_resume_status", call_id=f"c{index}", chars=1_000)
    masked_messages, masked = enforce_turn_tool_budget(messages, budget_chars=4_000)
    contents = _tool_contents(masked_messages)
    assert masked == 0 or not contents[0].startswith(PLACEHOLDER_PREFIX)


def test_already_masked_results_are_not_counted_or_masked_again():
    """幂等：第二轮再调一次不会把占位文案当结果、也不会重复裁。"""
    messages: list[dict] = []
    for index in range(8):
        _round(messages, name="get_resume_status", call_id=f"c{index}", chars=10_000)
    once, first = enforce_turn_tool_budget(messages)
    chars_after_once = turn_tool_result_chars(once)
    twice, second = enforce_turn_tool_budget(once)
    assert first > 0
    assert second == 0
    assert turn_tool_result_chars(twice) == chars_after_once


def test_keep_recent_is_clamped_into_the_documented_range():
    """``keep_recent`` 夹到 3–5：传 0 或 99 都不会把最近的结果全裁掉或全保住。"""
    messages: list[dict] = []
    for index in range(10):
        _round(messages, name="get_resume_status", call_id=f"c{index}", chars=10_000)
    kept_few, _ = enforce_turn_tool_budget(messages, keep_recent=0)
    kept_many, _ = enforce_turn_tool_budget(messages, keep_recent=99)
    # keep_recent 夹到 3 时至少保住最近 3 条；夹到 5 时至少保住最近 5 条。
    assert not _tool_contents(kept_few)[-3].startswith(PLACEHOLDER_PREFIX)
    assert not _tool_contents(kept_many)[-5].startswith(PLACEHOLDER_PREFIX)
    assert len(_tool_contents(kept_many)) == 10
