# SPDX-License-Identifier: Apache-2.0
"""ISSUE-017 工具按需发现：元工具、目录检索、按名加载与本轮装配的守卫测试。

覆盖手册 §5 反证点：
- 常驻集合固定为 2 个元工具 + 10 个高频只读工具；
- 当前 ctx 不可见的工具搜不到、也加载不出来；
- 已发现工具追加在常驻集合之后，前缀不变；
- 每轮按当前 ctx 重新校验，范围关闭的工具从已发现集合里剔除；
- 发现状态不进全局、不跨用户。
"""

from __future__ import annotations

import json
from typing import Any

from app.services.assistant_tools import policy as tool_policy
from app.services.assistant_tools.policy import ToolExecutionContext
from app.services.assistant_tools.tool_discovery import (
    DISCOVERY_TOOL_NAMES,
    RESIDENT_CORE_NAMES,
    assemble_turn_tools,
)
from app.services.mcp import dispatch as mcp_dispatch
from sqlalchemy.orm import Session


def _ctx(
    *,
    web_search: bool = False,
    relaxed: bool = False,
    scopes: frozenset[str] | None = None,
) -> ToolExecutionContext:
    return ToolExecutionContext(
        dataset_id="main",
        dataset_generation=1,
        web_search=web_search,
        fetch_pages=0,
        relaxed=relaxed,
        writable=False,
        scopes=scopes,
    )


def _factory(db: Session):
    """``assemble_turn_tools`` 用的会话工厂：复用测试会话，不开真实事务。"""

    class _SessionCtx:
        def __enter__(self) -> Session:
            return db

        def __exit__(self, *_exc: Any) -> bool:
            return False

    return lambda: _SessionCtx()


def _names(definitions: list[dict[str, Any]]) -> list[str]:
    return [item["function"]["name"] for item in definitions]


def test_resident_tools_are_exactly_the_twelve(db_session: Session):
    """首屏常驻：2 个元工具 + 10 个高频只读工具，顺序固定、前缀不被发现集合改动。"""
    tools = assemble_turn_tools(
        ctx=_ctx(),
        factory=_factory(db_session),
        discovered=[],
        latest_user_text="你好",
        relaxed=False,
        session_used_writes=False,
    )
    assert _names(tools) == [*DISCOVERY_TOOL_NAMES, *RESIDENT_CORE_NAMES]


def test_search_excludes_relaxed_only_tools_when_switch_off(db_session: Session):
    """放宽模式关闭时，敏感读取工具不在检索目录里；开启后才出现。"""
    from app.services.assistant_tools.tool_discovery import _tool_search_tools

    closed = _tool_search_tools(db_session, {"limit": 20}, ctx=_ctx(relaxed=False))
    opened = _tool_search_tools(db_session, {"query": "form", "limit": 20}, ctx=_ctx(relaxed=True))
    closed_names = {entry["name"] for entry in json.loads(closed.text)["tools"]}
    opened_names = {entry["name"] for entry in json.loads(opened.text)["tools"]}

    assert "list_web_form_fills" not in closed_names
    assert "list_web_form_fills" in opened_names
    # 元工具自身不出现在目录里，避免模型把目录当业务工具调用。
    assert set(DISCOVERY_TOOL_NAMES).isdisjoint(closed_names)


def test_search_limit_is_capped_at_ten(db_session: Session):
    """``limit`` 硬上限 10：即使传 20，概览返回也不超过 10 条。"""
    from app.services.assistant_tools.tool_discovery import _tool_search_tools

    result = _tool_search_tools(db_session, {"limit": 20}, ctx=_ctx())
    entries = json.loads(result.text)["tools"]
    assert len(entries) <= 10
    for entry in entries:
        # 目录条目只回 name + 一句描述 + 组，不泄露完整 schema。
        assert set(entry) == {"name", "description", "group"}


def test_search_matches_parameter_names_and_chinese_purpose(db_session: Session):
    """检索覆盖参数名与用途描述（中文别名语义）；不返回 schema。"""
    from app.services.assistant_tools.tool_discovery import _tool_search_tools

    # 参数名 incomplete_only 属于 list_jobs 的声明参数。
    by_param = _tool_search_tools(db_session, {"query": "incomplete_only"}, ctx=_ctx())
    param_names = {entry["name"] for entry in json.loads(by_param.text)["tools"]}
    assert "list_jobs" in param_names

    # 中文用途关键词命中 list_jobs 的描述。
    by_cn = _tool_search_tools(db_session, {"query": "岗位"}, ctx=_ctx())
    cn_names = {entry["name"] for entry in json.loads(by_cn.text)["tools"]}
    assert "list_jobs" in cn_names


def test_load_tool_schema_refuses_invisible_tool(db_session: Session):
    """不可见工具按名加载被结构化拒绝，且不进已发现集合。"""
    from app.services.assistant_tools.tool_discovery import _tool_load_tool_schema

    result = _tool_load_tool_schema(
        db_session, {"name": "list_web_form_fills"}, ctx=_ctx(relaxed=False)
    )
    payload = json.loads(result.text)
    assert payload["loaded"] == []
    assert payload["refused"][0]["name"] == "list_web_form_fills"
    assert result.discovered_tools == []


def test_load_tool_schema_returns_definition_and_discovered(db_session: Session):
    """可见工具按名加载返回完整定义，并在回执里带出已发现工具名。"""
    from app.services.assistant_tools.tool_discovery import _tool_load_tool_schema

    result = _tool_load_tool_schema(
        db_session, {"names": ["list_web_form_fills", "not_a_tool"]}, ctx=_ctx(relaxed=True)
    )
    payload = json.loads(result.text)
    loaded_names = [item["name"] for item in payload["loaded"]]
    assert loaded_names == ["list_web_form_fills"]
    assert payload["loaded"][0]["definition"]["function"]["name"] == "list_web_form_fills"
    assert result.discovered_tools == ["list_web_form_fills"]
    assert payload["refused"][0]["name"] == "not_a_tool"


def test_assembly_resident_prefix_is_twelve_under_any_channel_switch(db_session: Session):
    """放宽模式 / 联网开关都不改变常驻集合：固定 12 个，其余工具走按需加载。"""
    for ctx in (
        _ctx(relaxed=False),
        _ctx(relaxed=True),
        _ctx(web_search=True),
    ):
        tools = assemble_turn_tools(
            ctx=ctx,
            factory=_factory(db_session),
            discovered=[],
            latest_user_text="",
            relaxed=ctx.relaxed,
            session_used_writes=False,
        )
        names = _names(tools)
        assert names == [*DISCOVERY_TOOL_NAMES, *RESIDENT_CORE_NAMES]
        # 联网工具不因开关开启而自动常驻。
        assert "web_search" not in names


def test_assembly_appends_discovered_after_resident_prefix(db_session: Session):
    """已发现的可见工具追加在常驻集合之后；常驻前缀保持不变。"""
    discovered = ["list_web_form_fills"]
    tools = assemble_turn_tools(
        ctx=_ctx(relaxed=True),
        factory=_factory(db_session),
        discovered=discovered,
        latest_user_text="",
        relaxed=True,
        session_used_writes=False,
    )
    names = _names(tools)
    assert names[: len(RESIDENT_CORE_NAMES) + 2] == [
        *DISCOVERY_TOOL_NAMES,
        *RESIDENT_CORE_NAMES,
    ]
    assert "list_web_form_fills" in names


def test_assembly_revalidates_discovered_scope_each_turn(db_session: Session):
    """已发现集合里当前 ctx 不可见的工具，本轮装配时被剔除。"""
    tools = assemble_turn_tools(
        ctx=_ctx(relaxed=False),
        factory=_factory(db_session),
        discovered=["list_web_form_fills"],
        latest_user_text="",
        relaxed=False,
        session_used_writes=False,
    )
    assert "list_web_form_fills" not in _names(tools)


def test_meta_tools_visible_in_every_context():
    """两个元工具不受放宽模式/数据范围门禁，任何 ctx 下都允许。"""
    for ctx in (_ctx(relaxed=False), _ctx(relaxed=True), _ctx(web_search=True)):
        for name in DISCOVERY_TOOL_NAMES:
            assert tool_policy.is_allowed(ctx, name)


def test_mcp_catalog_and_by_names_are_empty_without_servers(db_session: Session):
    """无 MCP 服务器时目录为空、按名取定义为空（不抛错）。"""
    assert mcp_dispatch.tool_catalog(db_session) == []
    assert mcp_dispatch.definitions_by_names(db_session, ["anything"]) == []


def test_multi_turn_discovery_chain_search_load_then_append(db_session: Session):
    """手册 §1400 多轮链路：普通问题只下发 12 → 检索 → 加载 → 追加末尾 → 调用成功。

    1. 首轮装配：只有常驻 12 个，前缀固定；
    2. ``search_tools("内推")`` 命中 ``list_referrals``；
    3. ``load_tool_schema("list_referrals")`` 返回定义并记入 discovered；
    4. 次轮装配：前 12 个与首轮逐字节一致，list_referrals 追加在末尾；
    5. 直接调用该只读工具成功（不产生写入）。
    """
    from app.services.assistant_tools._registry import get_tool
    from app.services.assistant_tools.tool_discovery import (
        _tool_load_tool_schema,
        _tool_search_tools,
    )

    ctx = _ctx()
    factory = _factory(db_session)

    turn1 = assemble_turn_tools(
        ctx=ctx,
        factory=factory,
        discovered=[],
        latest_user_text="你好",
        relaxed=False,
        session_used_writes=False,
    )
    turn1_names = _names(turn1)
    assert turn1_names == [*DISCOVERY_TOOL_NAMES, *RESIDENT_CORE_NAMES]

    search = _tool_search_tools(db_session, {"query": "内推"}, ctx=ctx)
    search_names = {entry["name"] for entry in json.loads(search.text)["tools"]}
    assert "list_referrals" in search_names

    loaded = _tool_load_tool_schema(db_session, {"names": ["list_referrals"]}, ctx=ctx)
    payload = json.loads(loaded.text)
    assert [item["name"] for item in payload["loaded"]] == ["list_referrals"]
    assert loaded.discovered_tools == ["list_referrals"]

    turn2 = assemble_turn_tools(
        ctx=ctx,
        factory=factory,
        discovered=loaded.discovered_tools,
        latest_user_text="帮我看下内推进展",
        relaxed=False,
        session_used_writes=False,
    )
    turn2_names = _names(turn2)
    # 前缀逐字节不变（prompt cache 友好），已发现工具追加在末尾。
    assert turn2_names[: len(turn1_names)] == turn1_names
    assert turn2_names[-1] == "list_referrals"

    # 调用成功：走注册表 handler，只读工具返回结构化结果。
    tool = get_tool("list_referrals")
    result = tool.handler(db_session, {})
    assert getattr(result, "text", None) is not None


def test_closed_scope_tool_is_not_searchable_and_refused_on_load(db_session: Session):
    """关闭「知识库与技能」范围后：search_knowledge 搜不到，按名加载被拒。"""
    from app.services.assistant_tools.data_scope import SCOPE_KEYS
    from app.services.assistant_tools.tool_discovery import (
        _tool_load_tool_schema,
        _tool_search_tools,
    )

    scopes = frozenset(key for key in SCOPE_KEYS if key != "knowledge")
    ctx = _ctx(scopes=scopes)

    search = _tool_search_tools(db_session, {"query": "knowledge"}, ctx=ctx)
    try:
        search_names = {entry["name"] for entry in json.loads(search.text)["tools"]}
    except json.JSONDecodeError:
        search_names = set()
    assert "search_knowledge" not in search_names

    refused = _tool_load_tool_schema(db_session, {"name": "search_knowledge"}, ctx=ctx)
    payload = json.loads(refused.text)
    assert payload["loaded"] == []
    assert payload["refused"][0]["name"] == "search_knowledge"
    assert refused.discovered_tools == []
