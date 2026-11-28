# SPDX-License-Identifier: Apache-2.0
"""``tool_names``：命名、只读启发式、白名单交集与结果限长（台账 #28 §3）。"""

from __future__ import annotations

import pytest
from app.services.mcp import tool_names


@pytest.mark.parametrize(
    "raw,expected",
    (
        ("Demo", "demo"),
        (" my-server_2 ", "my-server_2"),
        ("a", "a"),
        # 大写是**规范化**而不是拒绝：用户填 ``GitHub`` 时不该被要求自己改小写。
        ("UPPER", "upper"),
    ),
)
def test_server_name_is_normalized(raw, expected):
    assert tool_names.validate_server_name(raw) == expected


@pytest.mark.parametrize("raw", ("", "-lead", "_lead", "有中文", "a" * 65, "has space"))
def test_invalid_server_names_are_rejected(raw):
    with pytest.raises(ValueError):
        tool_names.validate_server_name(raw)


def test_full_name_roundtrip():
    full = tool_names.tool_full_name("demo", "get_weather")
    assert full == "mcp__demo__get_weather"
    assert tool_names.split_tool_name(full) == ("demo", "get_weather")


def test_split_keeps_double_underscore_inside_tool_name():
    """工具名自己可以含 ``__``（第三方很常见），服务器名不允许——只按第一处分隔。"""
    assert tool_names.split_tool_name("mcp__demo__ns__get_weather") == ("demo", "ns__get_weather")


@pytest.mark.parametrize("name", ("", "web_search", "mcp__", "mcp__demo", "mcp____tool"))
def test_split_rejects_non_mcp_names(name):
    assert tool_names.split_tool_name(name) is None


@pytest.mark.parametrize(
    "name",
    (
        "get_weather",
        "list_items",
        "search_docs",
        "query_db",
        "describe_table",
        "getWeather",
        "read_file",
    ),
)
def test_read_only_verbs_are_detected(name):
    assert tool_names.is_read_only_name(name) is True


@pytest.mark.parametrize(
    "name",
    (
        "delete_city",
        "create_note",
        "update_row",
        "send_email",
        "execute_sql",
        "get_or_create",
        "apply_patch",
        "SetFlags",
    ),
)
def test_write_verbs_win_over_read_verbs(name):
    """``get_or_create`` 这类复合名按写工具处理：写动词优先，宁可少下发。"""
    assert tool_names.is_read_only_name(name) is False


@pytest.mark.parametrize("name", ("weather", "getting_started", "zip_file"))
def test_unknown_verbs_are_not_assumed_read_only(name):
    assert tool_names.is_read_only_name(name) is False


def test_read_only_gate_matrix():
    assert tool_names.read_only_ok(True, server_read_only=True) is True
    assert tool_names.read_only_ok(False, server_read_only=True) is False
    # 用户显式关掉只读限制后，写工具也能下发（仍走提案卡）。
    assert tool_names.read_only_ok(False, server_read_only=False) is True
    assert tool_names.read_only_ok(True, server_read_only=False) is True


def test_select_tools_intersects_whitelist_and_read_only():
    tools = [
        {"name": "get_weather", "read_only": True},
        {"name": "delete_city", "read_only": False},
        {"name": "list_cities", "read_only": True},
    ]
    selected = tool_names.select_tools(
        tools, allowed_names={"get_weather", "delete_city"}, server_read_only=True
    )
    assert [item["name"] for item in selected] == ["get_weather"]
    # 关掉只读限制后，白名单里的写工具也出现。
    assert [
        item["name"]
        for item in tool_names.select_tools(
            tools, allowed_names={"get_weather", "delete_city"}, server_read_only=False
        )
    ] == ["get_weather", "delete_city"]


def test_select_tools_preserves_declared_order():
    tools = [{"name": "c", "read_only": True}, {"name": "a", "read_only": True}]
    selected = tool_names.select_tools(tools, allowed_names={"a", "c"}, server_read_only=True)
    assert [item["name"] for item in selected] == ["c", "a"]


def test_truncate_result_keeps_head_and_flags():
    text, truncated = tool_names.truncate_result("x" * 50, 10)
    assert (text, truncated) == ("x" * 10, True)
    assert tool_names.truncate_result("short", 10) == ("short", False)
    # 0 = 不限（与设置项 ``assistant_tool_result_max_chars`` 的 0 语义一致）。
    assert tool_names.truncate_result("x" * 50, 0) == ("x" * 50, False)
