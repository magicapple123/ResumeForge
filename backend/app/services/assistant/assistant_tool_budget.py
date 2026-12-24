# SPDX-License-Identifier: Apache-2.0
"""本轮工具结果的累计预算（需求 #5 C2）：超了就从**最旧**的只读结果开始遮蔽。

为什么要有这一层：单条工具结果有上限（``assistant_tool_result_max_chars``），但一条
消息里模型可以连打十几轮工具——每条都合规，加起来照样把窗口顶爆。压缩层（
``assistant_compaction``）是按**窗口百分比**触发的，窗口配得大（或用户没配）时它
可能一整轮都不动手，于是"本轮已经读了 8 万字"这件事没有任何地方拦。

三条纪律：

1. **只裁只读工具**：写工具的结果是"我刚改了什么"的证据，裁掉之后再想核对只能重跑
   一次写入（很可能改不到同一个状态）。未注册的工具（MCP 等）按写处理——宁可留全。
2. **从最旧开始，保留最近 3–5 条**：模型正在参照的往往是刚拿到的那几条结果。
3. **复用压缩层的占位与实现**（``mask_tool_results``）：占位文案已经写明"需要时可用
   相同参数重读"，也只换 ``content``、不动 ``tool_call_id``，不会让 tool 消息与
   tool_call 失去配对（那会被真实 API 判 400）。

纯函数：不读库、不发请求、不写日志；算不出来就原样返回（绝不因为预算逻辑挡住回答）。
"""

from __future__ import annotations

from typing import Any

from .assistant_compaction import (
    content_text,
    is_masked,
    mask_tool_results,
    placeholder_for,
    tool_names_by_call_id,
)

#: 一轮里所有工具结果的字符数上限（约 24K 字符 ≈ 12K~24K token，视中英文比例）。
#: 与单条上限（``assistant_tool_result_max_chars``）互补：那条管"一条别太长"，
#: 这条管"一回合加起来别太长"。
# ISSUE-017 实测扩容（2026-12-25）：单轮工具结果汇总上限随工具结果上限上调一档。
TURN_TOOL_RESULT_BUDGET_CHARS = 32_000

#: 最近的工具结果一条都不动。取 4 是"3–5"区间的中点：少到不会挡住刚拿到的资料，
#: 多到不会让一次连打把预算吃穿。
KEEP_RECENT_TOOL_RESULTS = 4

#: 允许区间：再少就保不住正在用的结果，再多遮蔽就基本失效。
_MIN_KEEP_RECENT = 3
_MAX_KEEP_RECENT = 5


def tool_writes(name: str) -> bool:
    """``name`` 是不是写工具；**未注册**（MCP / 临时工具）按写处理（fail-closed）。

    函数内导入 ``_registry``：它反过来导入 ``policy`` 与本模块所属的 assistant 包，
    顶层导入会把循环依赖带进 import 期。
    """
    from ..assistant_tools import _registry

    tool = _registry.get_tool(name)
    return True if tool is None else tool.writes


def turn_tool_result_chars(messages: list[dict[str, Any]]) -> int:
    """本轮工具结果（未被遮蔽的）字符数合计。"""
    return sum(
        len(content_text(message.get("content")))
        for message in messages
        if message.get("role") == "tool" and not is_masked(message)
    )


def enforce_turn_tool_budget(
    messages: list[dict[str, Any]],
    *,
    budget_chars: int = TURN_TOOL_RESULT_BUDGET_CHARS,
    keep_recent: int = KEEP_RECENT_TOOL_RESULTS,
    is_write: Any = tool_writes,
) -> tuple[list[dict[str, Any]], int]:
    """本轮工具结果累计超预算时，遮蔽最旧的只读结果。

    Args:
        messages: 本轮要发给模型的 messages（工具结果是其中 ``role="tool"`` 的条目）。
        budget_chars: 字符预算；``<=0`` = 关闭这一层（沿用单条上限的老行为）。
        keep_recent: 至少保留最近几条工具结果（夹到 3–5）。
        is_write: 名字 → 是否写工具；测试可注入，默认查注册表。

    Returns:
        ``(messages, 遮蔽条数)``——没有可裁的就原样返回同一个列表对象（不复制）。
    """
    if budget_chars <= 0:
        return messages, 0
    tool_indexes = [
        index for index, message in enumerate(messages) if message.get("role") == "tool"
    ]
    # 不够"最近几轮"的条数就没有可裁的：少于 keep+1 条时全算近期。
    keep = min(_MAX_KEEP_RECENT, max(_MIN_KEEP_RECENT, keep_recent))
    if len(tool_indexes) <= keep:
        return messages, 0
    total = turn_tool_result_chars(messages)
    if total <= budget_chars:
        return messages, 0
    names = tool_names_by_call_id(messages)
    chosen: list[int] = []
    released = 0
    for index in tool_indexes[:-keep]:
        message = messages[index]
        if is_masked(message):
            continue
        call_id = str(message.get("tool_call_id") or "")
        name = names.get(call_id) or ""
        if is_write(name):
            continue
        text = content_text(message.get("content"))
        saved = len(text) - len(placeholder_for(name or "工具结果", len(text)))
        chosen.append(index)
        released += max(0, saved)
        if total - released <= budget_chars:
            break
    if not chosen:
        return messages, 0
    return mask_tool_results(messages, chosen, names=names), len(chosen)


__all__ = [
    "KEEP_RECENT_TOOL_RESULTS",
    "TURN_TOOL_RESULT_BUDGET_CHARS",
    "enforce_turn_tool_budget",
    "tool_writes",
    "turn_tool_result_chars",
]
