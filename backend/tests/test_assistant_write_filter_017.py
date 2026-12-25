# SPDX-License-Identifier: Apache-2.0
"""ISSUE-017 P0-2 回归：写工具在 dict 声明下的按需下发过滤真实生效。

反证点：把 `policy.tools_for_turn` 的过滤改回 `getattr(tool, "writes", False)`，
或 `session_used_writes` 语义接线断开，本文件对应用例立即变红。
"""

from __future__ import annotations

import inspect
from typing import Any

from app.services.assistant_tools import policy as tool_policy
from app.services.assistant_tools.tool_discovery import (
    DISCOVERY_TOOL_NAMES,
    RESIDENT_CORE_NAMES,
    assemble_turn_tools,
    has_used_write_tool,
)
from sqlalchemy.orm import Session


def _ctx(relaxed: bool = False) -> tool_policy.ToolExecutionContext:
    return tool_policy.ToolExecutionContext(
        dataset_id="main",
        dataset_generation=1,
        web_search=False,
        fetch_pages=0,
        relaxed=relaxed,
        writable=True,
    )


def _factory(db: Session):
    class _Ctx:
        def __enter__(self):
            return db

        def __exit__(self, *exc: Any) -> bool:
            return False

    return lambda: _Ctx()


def _names(defs: list[dict[str, Any]]) -> list[str]:
    return [d["function"]["name"] for d in defs]


def _assert_no_private_keys(defs: list[dict[str, Any]]) -> None:
    for item in defs:
        assert set(item.keys()) == {"type", "function"}, item.keys()
        assert "writes" not in item
        assert "writes" not in item["function"]


def test_tools_for_turn_dict_declarations_filter_writes_without_mutating_json():
    tools = [
        {
            "type": "function",
            "function": {"name": "create_resume_version", "description": "x", "parameters": {}},
        },
        {
            "type": "function",
            "function": {"name": "update_referral", "description": "y", "parameters": {}},
        },
        {"type": "function", "function": {"name": "get_job", "description": "z", "parameters": {}}},
    ]
    kept = tool_policy.tools_for_turn(
        tools, latest_user_text="你好，今天天气不错", session_used_writes=False, relaxed=False
    )
    assert _names(kept) == ["get_job"]
    _assert_no_private_keys(kept)
    assert "writes" not in tools[0] and "writes" not in tools[0]["function"]

    for kwargs in (
        {
            "latest_user_text": "帮我创建一个简历版本",
            "session_used_writes": False,
            "relaxed": False,
        },
        {"latest_user_text": "帮我更新内推进展", "session_used_writes": False, "relaxed": False},
        {"latest_user_text": "你好", "session_used_writes": True, "relaxed": False},
        {"latest_user_text": "你好", "session_used_writes": False, "relaxed": True},
    ):
        assert _names(tool_policy.tools_for_turn(tools, **kwargs)) == _names(tools)


def test_assemble_turn_tools_discovered_write_filtered_in_chitchat_but_kept_for_write_intent(
    db_session: Session,
):
    discovered = ["create_resume_version", "update_referral", "get_job_match"]

    def _run(text: str, relaxed: bool, used: bool = False) -> list[str]:
        return _names(
            assemble_turn_tools(
                ctx=_ctx(relaxed=relaxed),
                factory=_factory(db_session),
                discovered=discovered,
                latest_user_text=text,
                relaxed=relaxed,
                session_used_writes=used,
            )
        )

    chit = _run("你好", relaxed=False)
    assert chit[: len(DISCOVERY_TOOL_NAMES) + len(RESIDENT_CORE_NAMES)] == [
        *DISCOVERY_TOOL_NAMES,
        *RESIDENT_CORE_NAMES,
    ]
    assert "create_resume_version" not in chit
    assert "update_referral" not in chit
    assert "get_job_match" in chit  # 只读已发现工具不受写过滤影响

    for names in (
        _run("帮我创建一个简历版本", relaxed=False),
        _run("你好", relaxed=True),
        _run("你好", relaxed=False, used=True),
    ):
        assert "create_resume_version" in names
        assert "update_referral" in names

    full = assemble_turn_tools(
        ctx=_ctx(),
        factory=_factory(db_session),
        discovered=discovered,
        latest_user_text="你好",
        relaxed=False,
        session_used_writes=False,
    )
    _assert_no_private_keys(full)


def test_session_used_writes_wired_to_real_tool_records_not_hardcoded_false():
    assert has_used_write_tool([{"name": "get_job"}]) is False
    assert has_used_write_tool([{"name": "get_job"}, {"name": "create_resume_version"}]) is True
    assert has_used_write_tool([{"name": "update_referral"}]) is True

    from app.services.assistant import assistant_stream_run

    src = inspect.getsource(assistant_stream_run)
    assert "session_used_writes=False" not in src, "session_used_writes 仍被硬编码 False"
    assert "has_used_write_tool(" in src
