# SPDX-License-Identifier: Apache-2.0
"""ISSUE-017 工具按需发现：两个元工具与本轮工具装配。

## 背景

首屏全量下发 90+ 个工具的 schema 是输入侧最大的静态块。这里把工具分成两类：

- **常驻核心**：两个发现元工具 + 10 个高频只读工具（:data:`RESIDENT_CORE_NAMES`），
  首屏直接下发；
- **按需加载**：其余内置工具与 MCP 工具，模型先调 :func:`_tool_search_tools` 检索目录，
  再调 :func:`_tool_load_tool_schema` 按名取完整定义；本轮已发现的工具追加在常驻集合之后。

## 边界

- 目录检索与按名加载都**复用** ``policy`` / ``mcp.dispatch`` 的可见性判定，不在本模块
  复制第二份权限逻辑；当前 ctx 不可见的工具搜不到、也加载不出来。
- 发现状态挂在本次运行（:class:`StreamRun.discovered_tools`），从消息上下文元数据种子
  恢复；不写全局、不跨用户共享。
- 写工具的按需下发规则（``policy.tools_for_turn``）保留，装配末尾统一过一遍。
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any

from sqlalchemy.orm import Session

from ..mcp import dispatch as mcp_dispatch
from . import policy as tool_policy
from ._types import Tool, ToolPermission, ToolResult

logger = logging.getLogger(__name__)

#: 首屏常驻的内置只读工具（不含两个元工具）。名字与 ``CORE_TOOLS`` 里的高频只读条目一致。
RESIDENT_CORE_NAMES: tuple[str, ...] = (
    "search_product_docs",
    "read_skill_knowledge",
    "get_overview",
    "list_jobs",
    "get_job",
    "list_resumes",
    "get_resume",
    "get_profile",
    "list_application_tracks",
    "get_application_track",
)

#: 工具发现元工具名（始终常驻，不受数据范围/放宽模式门禁）。
DISCOVERY_TOOL_NAMES: tuple[str, ...] = ("search_tools", "load_tool_schema")

_SEARCH_DEFAULT_LIMIT = 10
#: 目录检索硬上限（手册 §1370：``limit?: int≤10``；空查询概览同样 ≤10）。
_SEARCH_MAX_LIMIT = 10


def _parameter_haystack(tool: Tool) -> str:
    """参数名与参数描述拼接进检索文本（手册 §1370：按参数名匹配）。"""
    props = (tool.parameters or {}).get("properties") or {}
    parts: list[str] = []
    for param_name, schema in props.items():
        parts.append(str(param_name))
        if isinstance(schema, dict):
            parts.append(str(schema.get("description") or ""))
    return " ".join(parts)


def _builtin_catalog(ctx: tool_policy.ToolExecutionContext | None) -> list[dict[str, Any]]:
    """当前 ctx 可见的内置工具目录（剔除元工具自身）。"""
    # 函数级导入：_registry 顶层导入本模块，避免模块环。
    from ._registry import _TOOLS, get_tool, tool_category

    # ctx=None 是受信调用方/测试路径：不做可见性过滤，枚举注册表。
    visible = [tool.name for tool in _TOOLS] if ctx is None else tool_policy.allowed_tools(ctx)
    out: list[dict[str, Any]] = []
    for name in visible:
        if name in DISCOVERY_TOOL_NAMES:
            continue
        tool = get_tool(name)
        if tool is None:
            continue
        group = tool_category(name)
        # 检索文本覆盖：工具名（含下划线拆分词）、用途描述（含中文别名语义）、
        # 分组名、参数名与参数描述；目录条目本身仍只回 name + 一句描述 + 组。
        haystack = " ".join(
            (name, name.replace("_", " "), tool.description, group, _parameter_haystack(tool))
        )
        out.append(
            {
                "name": name,
                "description": tool.description,
                "group": group,
                "haystack": haystack,
            }
        )
    return out


def _score_phrase(entry: dict[str, Any], q: str) -> int:
    """单个短语的相关度：名称精确 > 前缀 > 分词 > 子串 > 分组 > 描述 > 参数/其它文本。"""
    name = str(entry.get("name") or "").lower()
    group = str(entry.get("group") or "").lower()
    desc = str(entry.get("description") or "").lower()
    haystack = str(entry.get("haystack") or f"{name} {desc} {group}").lower()
    if name == q:
        return 100
    if name.startswith(q):
        return 60
    if q in name.split("_"):
        return 40
    if q in name:
        return 25
    if q in group:
        return 18
    if q in desc:
        return 10
    return 4 if q in haystack else 0


_QUERY_SPLIT_RE = re.compile(r"[\s,，、/|]+")
_CJK_RUN_RE = re.compile(r"[\u4e00-\u9fff]{3,}")


def _query_terms(q: str) -> list[str]:
    """把 query 切成检索词：空白/标点分词；无空格的中文长词再补二元切片。"""
    tokens = [token for token in _QUERY_SPLIT_RE.split(q) if token]
    if len(tokens) > 1 or not tokens:
        return tokens
    terms = list(tokens)
    for match in _CJK_RUN_RE.finditer(tokens[0]):
        run = match.group(0)
        terms.extend(run[index : index + 2] for index in range(len(run) - 1))
    return terms


def _score_entry(entry: dict[str, Any], query: str) -> int:
    """相关度打分：保留整串短语匹配，同时对分词/中文二元切片累加命中分数。

    W18 P2-3：查询「内推 更新」「更新内推」「岗位 匹配」这类多关键词写法以前整串
    匹配 0 命中，按词典检索的常规做法切词累加，整串短语命中仍取最高分。
    """
    q = query.strip().lower()
    if not q:
        return 0
    best = _score_phrase(entry, q)
    terms = _query_terms(q)
    if terms and not (len(terms) == 1 and terms[0] == q):
        best = max(best, sum(_score_phrase(entry, term) for term in terms))
    return best


#: 空查询概览优先展示的常用代表工具（全部是可立即 load 的只读/常用工具名，覆盖不同分组）。
_OVERVIEW_PREFERRED_NAMES: tuple[str, ...] = (
    "list_jobs",
    "get_resume",
    "list_resumes",
    "list_referrals",
    "list_versions",
    "get_question_bank",
    "list_reviews",
    "list_share_packages",
    "list_user_files",
    "list_application_tracks",
)


def _overview_entries(entries: list[dict[str, Any]], limit: int) -> list[dict[str, Any]]:
    """空查询：常用分组的代表工具概览（≤limit 条，每组最多一个代表工具）。

    条目保持 ``{name, description, group}`` 结构（不返回 schema，且列出的名字可直接给
    ``load_tool_schema`` 加载）；同时带 ``group`` 信息让模型看到各分组代表。
    """
    by_name = {entry["name"]: entry for entry in entries}
    chosen: list[dict[str, Any]] = []
    seen_groups: set[str] = set()
    for name in _OVERVIEW_PREFERRED_NAMES:
        entry = by_name.get(name)
        if entry is None:
            continue
        group = str(entry.get("group") or "")
        if group not in seen_groups and len(chosen) < limit:
            chosen.append(entry)
            seen_groups.add(group)
    # 补满剩余名额：按目录顺序补尚未覆盖的分组（每组最多 1 个代表）。
    for entry in entries:
        if len(chosen) >= limit:
            break
        group = str(entry.get("group") or "")
        if group in seen_groups:
            continue
        chosen.append(entry)
        seen_groups.add(group)
    return chosen


def _tool_search_tools(
    db: Session, arguments: dict[str, Any], *, ctx: tool_policy.ToolExecutionContext | None = None
) -> ToolResult:
    """在当前权限可用的工具目录里检索工具（名称/描述/参数名/分组/中文别名匹配）。"""
    query = str(arguments.get("query") or "").strip()
    try:
        limit = int(arguments.get("limit") or _SEARCH_DEFAULT_LIMIT)
    except (TypeError, ValueError):
        limit = _SEARCH_DEFAULT_LIMIT
    limit = max(1, min(limit, _SEARCH_MAX_LIMIT))

    entries = _builtin_catalog(ctx) + mcp_dispatch.tool_catalog(db)
    if query:
        scored = [(_score_entry(entry, query), idx, entry) for idx, entry in enumerate(entries)]
        scored = [item for item in scored if item[0] > 0]
        scored.sort(key=lambda item: (-item[0], item[1]))
        matched = [entry for _, _, entry in scored[:limit]]
    else:
        matched = _overview_entries(entries, limit)
    if not matched:
        return ToolResult(
            text="当前权限下没有匹配的工具。若你要找的是写操作，先说明你要改什么；"
            "也可以用 load_tool_schema 按名字加载目录里列出的工具。",
            summary="检索工具目录",
        )
    # 对外只回 name + 一句描述 + 组；内部检索文本（haystack）不下发。
    public = [
        {"name": entry["name"], "description": entry["description"], "group": entry["group"]}
        for entry in matched
    ]
    return ToolResult(
        text=json.dumps({"tools": public}, ensure_ascii=False, indent=2),
        summary=f"检索到 {len(public)} 个可用工具",
    )


def _tool_load_tool_schema(
    db: Session, arguments: dict[str, Any], *, ctx: tool_policy.ToolExecutionContext | None = None
) -> ToolResult:
    """按名加载仍可见的工具完整定义；不可见的工具结构化拒绝并给原因。"""
    from ._registry import get_tool, tool_definitions

    raw_names = arguments.get("name") or arguments.get("names")
    if isinstance(raw_names, str):
        names = [raw_names]
    elif isinstance(raw_names, list):
        names = [str(item) for item in raw_names if item]
    else:
        raise ValueError("需要提供要加载的工具名（name 或 names）")
    if not names:
        raise ValueError("需要提供要加载的工具名（name 或 names）")

    # 完整定义与首屏装配同源：走 ``tool_definitions(ctx)``，保证 web_search 这类
    # 描述随 ``fetch_pages`` / ``max_results`` 动态生成的工具，按需加载时拿到的仍是
    # 当前 ctx 的动态描述，而不是注册表上的静态文案（见 ISSUE-018 返工）。
    dynamic_defs = {
        definition["function"]["name"]: definition for definition in tool_definitions(ctx)
    }

    builtin_defs: dict[str, Tool] = {}
    for name in names:
        if name in DISCOVERY_TOOL_NAMES:
            continue
        tool = get_tool(name)
        if tool is not None and (ctx is None or tool_policy.is_allowed(ctx, name)):
            builtin_defs[name] = tool

    mcp_defs = mcp_dispatch.definitions_by_names(db, names)
    mcp_by_name = {definition["function"]["name"]: definition for definition in mcp_defs}

    loaded: list[dict[str, Any]] = []
    refused: list[dict[str, Any]] = []
    for name in names:
        if name in DISCOVERY_TOOL_NAMES:
            refused.append({"name": name, "reason": "工具目录自身"})
            continue
        tool = builtin_defs.get(name)
        if tool is not None:
            definition = dynamic_defs.get(name) or {
                "type": "function",
                "function": {
                    "name": name,
                    "description": tool.description,
                    "parameters": tool.parameters,
                },
            }
            loaded.append({"name": name, "definition": definition})
        elif name in mcp_by_name:
            loaded.append({"name": name, "definition": mcp_by_name[name]})
        else:
            reason = "未在本次请求的授权清单里"
            if ctx is not None:
                reason = tool_policy.scope_refusal_reason(ctx, name) or reason
            refused.append({"name": name, "reason": reason})

    discovered = [item["name"] for item in loaded]
    return ToolResult(
        text=json.dumps({"loaded": loaded, "refused": refused}, ensure_ascii=False, indent=2),
        summary=f"加载 {len(loaded)} 个工具定义",
        discovered_tools=discovered,
    )


#: 检索目录元工具声明。
SEARCH_TOOL = Tool(
    name="search_tools",
    description=(
        "在当前权限可用的工具目录里检索工具（按名称/用途/参数名/分组/中文别名匹配）。首屏只"
        "下发了核心只读工具；需要其它工具时先检索，再用 load_tool_schema 按名字取它的完整定义。"
        "返回候选的名字、一句话用途与所属分组；不要凭工具名猜测参数。"
    ),
    parameters={
        "type": "object",
        "properties": {
            "query": {
                "type": "string",
                "description": "可选，关键词（工具名/用途/参数名/分组）；不填返回目录概览",
            },
            "limit": {"type": "integer", "description": "可选，最多返回 10 个（硬上限 10）"},
        },
    },
    handler=_tool_search_tools,
    service_entry=None,
    service_reason="工具目录检索，只读注册表与 MCP 元数据，无业务 services 收口",
    permission=ToolPermission.READ_ONLY,
)

#: 按名加载定义元工具声明。
LOAD_TOOL_SCHEMA = Tool(
    name="load_tool_schema",
    description=(
        "按名字加载已在检索目录里列出的工具完整定义（入参 schema 与用途）。"
        "一次可传一个或多个工具名；当前权限不可见的工具会被拒绝并说明原因。"
        "加载后即可按定义调用该工具；不要加载未在目录里出现过的名字。"
    ),
    parameters={
        "type": "object",
        "properties": {
            "name": {"type": "string", "description": "要加载的工具名（与 names 二选一）"},
            "names": {
                "type": "array",
                "items": {"type": "string"},
                "description": "批量加载的工具名",
            },
        },
    },
    handler=_tool_load_tool_schema,
    service_entry=None,
    service_reason="工具定义按需装配，只读注册表与 MCP 元数据，无业务 services 收口",
    permission=ToolPermission.READ_ONLY,
)

DISCOVERY_TOOLS: tuple[Tool, ...] = (SEARCH_TOOL, LOAD_TOOL_SCHEMA)


def has_used_write_tool(records: list[dict[str, Any]]) -> bool:
    """本次运行工具记录里是否已调用过写工具（供 ``session_used_writes`` 真实接线）。"""
    from ._registry import tool_writes

    return any(tool_writes(str(item.get("name") or "")) for item in (records or []))


def assemble_turn_tools(
    *,
    ctx: tool_policy.ToolExecutionContext,
    factory: Any,
    discovered: list[str],
    latest_user_text: str,
    relaxed: bool,
    session_used_writes: bool,
    loaded_writes: list[str] | frozenset[str] = frozenset(),
) -> list[dict[str, Any]]:
    """组装本轮下发给模型的工具声明（ISSUE-017）。

    - 常驻：两个元工具 + :data:`RESIDENT_CORE_NAMES`（保持注册表相对顺序，固定 12 个）；
    - 按需：``discovered`` 里仍被当前 ctx 允许的内置工具；MCP 工具同样只在被发现后追加，
      不在首屏常驻；
    - 末尾统一过 ``policy.tools_for_turn`` 的写工具按需规则（写工具按需下发保留）。
      ``loaded_writes`` 是本轮 run 内刚由 ``load_tool_schema`` 加载的写工具：本轮豁免
      剔除、跨轮不再豁免（W18 P1-1）。

    放宽模式 / 联网开关只影响目录检索与执行白名单的可见性，**不改变常驻集合**：
    其余工具一律经 ``search_tools → load_tool_schema`` 按需加载后追加在末尾。
    """
    from ._registry import tool_definitions

    builtin = tool_definitions(ctx)
    by_name = {definition["function"]["name"]: definition for definition in builtin}

    resident_names = (*DISCOVERY_TOOL_NAMES, *RESIDENT_CORE_NAMES)
    resident = [by_name[name] for name in resident_names if name in by_name]

    discovered_defs: list[dict[str, Any]] = []
    seen = {definition["function"]["name"] for definition in resident}
    for name in discovered:
        definition = by_name.get(name)
        if definition is None or name in seen:
            continue
        seen.add(name)
        discovered_defs.append(definition)
    # MCP 按需：只追加本次会话已发现的 MCP 工具，不随常驻集合下发。
    with factory() as db:
        mcp_defs = mcp_dispatch.definitions_by_names(db, discovered)
    for definition in mcp_defs:
        name = definition["function"]["name"]
        if name in seen:
            continue
        seen.add(name)
        discovered_defs.append(definition)

    tools = resident + discovered_defs

    return tool_policy.tools_for_turn(
        tools,
        latest_user_text=latest_user_text,
        session_used_writes=session_used_writes,
        relaxed=relaxed,
        loaded_writes=frozenset(loaded_writes or ()),
    )


__all__ = [
    "DISCOVERY_TOOL_NAMES",
    "DISCOVERY_TOOLS",
    "LOAD_TOOL_SCHEMA",
    "RESIDENT_CORE_NAMES",
    "SEARCH_TOOL",
    "assemble_turn_tools",
]
