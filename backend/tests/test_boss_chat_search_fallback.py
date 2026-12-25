# SPDX-License-Identifier: Apache-2.0
"""ISSUE-012 真站补强：聊天页左栏只加载最近约 40 条会话，滚动到底仍无命中时用搜索框兜底。

2026-12-25 真站实测：``.user-list-content`` 滚到底不再追加，更早的联系人只能通过
``input.boss-search-input``（「搜索30天内的联系人」）检索。这里钉住四件事：

1. 列表无命中 → 搜索框按公司名检索 → 点选候选后**仍由右栏核对公司 + 岗位**，通过才发图；
2. 搜索候选右栏核对不通过 → 绝不发图，保留原诊断（含真实条目数）；
3. 页面没有搜索框（DOM 变化）→ 退回原失败诊断，不崩、不误报「条目数：0」；
4. 列表首屏一条未加载（``item_count = 0``）时搜索框仍可兜底成功。

全程假 CDP（``chat_image_support.ChatCdp``），不碰网络。
"""

from __future__ import annotations

import pytest
from app.services.sites.base import SiteFailure
from chat_image_support import (
    CHAT_URL,
    COMPANY,
    OTHER_ITEM,
    OTHER_TITLE,
    ChatCdp,
    upload,
    upload_with_adapter,
)

TARGET_SEARCH_TEXT = "侯先生 中科曙光 招聘者 职位: PC 服务工具开发工程师"
JOB_TITLE = "PC 服务工具开发工程师"


def make_client(**overrides) -> ChatCdp:
    params = {
        "start_url": CHAT_URL,
        "conversations": [OTHER_ITEM],
        "open_conversation": OTHER_TITLE,
        "search_results": [TARGET_SEARCH_TEXT],
    }
    params.update(overrides)
    return ChatCdp(**params)


def search_click_index(client: ChatCdp) -> int:
    return next(i for i, entry in enumerate(client.log) if entry.startswith("search_click:"))


def test_list_scroll_miss_falls_back_to_search_and_verifies_right_pane() -> None:
    client = make_client()

    adapter, strategy = upload_with_adapter(client, company=COMPANY, job_title=JOB_TITLE)

    assert strategy == "dom_input"
    assert client.search_queries == [COMPANY]
    assert client.search_clicks >= 1
    assert client.log.index(f"search:{COMPANY}") < search_click_index(client)
    assert search_click_index(client) < client.log.index("search:clear")
    assert len(client.file_inputs) == 1
    assert COMPANY in adapter.greeting_image_target


def test_search_waits_for_editor_before_clearing_search_box() -> None:
    """真站形状：点开搜索结果后标题先到、输入框后到；输入框出现前清空搜索框会让会话作废。"""

    client = make_client(search_editor_ready_after=2)

    adapter, strategy = upload_with_adapter(client, company=COMPANY, job_title=JOB_TITLE)

    assert strategy == "dom_input"
    assert not client.search_cleared_early
    assert client.search_clicks >= 1
    assert search_click_index(client) < client.log.index("search:clear")
    assert len(client.file_inputs) == 1
    assert COMPANY in adapter.greeting_image_target


def test_search_candidate_with_wrong_right_title_is_never_uploaded() -> None:
    client = make_client(search_titles=[OTHER_TITLE])

    with pytest.raises(SiteFailure) as excinfo:
        upload(client, company=COMPANY, job_title=JOB_TITLE)

    message = str(excinfo.value)
    assert "会话列表里没有找到包含公司「中科曙光」的会话" in message
    assert "会话条目数：1" in message
    assert not client.file_inputs
    assert client.search_clicks >= 1
    assert "search:clear" in client.log


def test_missing_search_input_falls_back_to_original_diagnostic() -> None:
    client = make_client(search_input_present=False)

    with pytest.raises(SiteFailure) as excinfo:
        upload(client, company=COMPANY, job_title=JOB_TITLE)

    message = str(excinfo.value)
    assert "会话列表里没有找到包含公司「中科曙光」的会话" in message
    assert "会话条目数：1" in message
    assert "条目数：0" not in message
    assert client.search_clicks == 0
    assert not client.file_inputs


def test_empty_list_still_recovers_via_search_box() -> None:
    client = make_client(conversations=[])

    adapter, strategy = upload_with_adapter(client, company=COMPANY, job_title=JOB_TITLE)

    assert strategy == "dom_input"
    assert client.search_queries == [COMPANY]
    assert client.search_clicks >= 1
    assert len(client.file_inputs) == 1
    assert COMPANY in adapter.greeting_image_target
