# SPDX-License-Identifier: Apache-2.0
"""2026-12-24 回归修复：左栏只按公司名筛候选，岗位名校验在右栏逐个核对。

旧 R23 实现把岗位名前置到**左栏**会话条目文本上，但真站左栏条目只有「HR 姓名 + 公司 +
HR 头衔/消息摘要」，根本不含岗位名——二级键恒为 0 命中，一次都不点、不上传。新口径：

1. 左栏全部公司命中项都进候选（不靠岗位名过滤）；
2. 逐个点开候选，读**右栏**标题核对「公司 + 岗位」；
3. 第一个候选右栏不是目标岗位 → 换第二个；匹配到才上传，全程只发一次图。

全程不碰网络、不碰真站：``ChatCdp`` 假件按公司名出候选、按 ``item_titles`` 给右栏标题。
"""

from __future__ import annotations

import pytest
from app.services.sites.base import SiteFailure
from app.services.sites.boss_conversation_match import SAMPLE_CHARS, _user_list_script
from chat_image_support import COMPANY, ITEM_TEXT, OTHER_ITEM, ChatCdp, upload

TARGET_JOB = "PC 服务工具开发工程师"
LEFT_FIRST = "王女士中科曙光 在吗？"
LEFT_SECOND = "李女士中科曙光 您好，看到简历了"
TITLE_FIRST = f"王女士 {COMPANY} 招聘人事 更多 Java 开发工程师 双休"
TITLE_SECOND = f"李女士 {COMPANY} 招聘人事 更多 {TARGET_JOB} 六险一金"
POINT_FIRST = (120, 200)
POINT_SECOND = (120, 300)


def test_first_candidate_wrong_job_second_candidate_matches_and_uploads_once() -> None:
    """同公司两个候选：第一个右栏是别的岗位，第二个右栏才是目标岗位 → 换第二个，只发一次图。"""
    client = ChatCdp(
        conversations=[LEFT_FIRST, LEFT_SECOND],
        item_rects=[POINT_FIRST, POINT_SECOND],
        item_titles=[TITLE_FIRST, TITLE_SECOND],
        company_switch_after=1,
    )

    upload(client, company=COMPANY, job_title=TARGET_JOB)

    # 第二个候选被点开过；整批只上传一次。
    assert f"click:{POINT_SECOND[0]},{POINT_SECOND[1]}" in client.clicks()
    assert len(client.file_inputs) == 1
    # 第一个候选是别的岗位，不该把目标岗位名判到它头上。
    assert client.item_clicks >= 2


def test_left_column_script_matches_only_company_not_job_title() -> None:
    """选会话脚本只吃公司键：不再声明岗位名常量，命中结果来自公司包含匹配。"""
    script = _user_list_script(COMPANY)

    assert "const JOB" not in script
    assert "candidates" in script
    assert "samples" in script


def test_left_column_company_hit_returns_rect_and_truncated_text() -> None:
    """公司命中项带可点坐标；文本截断到 ``SAMPLE_CHARS``。"""
    long_left = LEFT_SECOND + " 软件工程师正在沟通 " * 20
    client = ChatCdp(conversations=[LEFT_FIRST, long_left])

    state = client._user_list(_user_list_script(COMPANY))

    assert state["match_count"] == 2
    for candidate in state["candidates"]:
        assert candidate["rect"] is not None
        assert len(candidate["text"]) <= SAMPLE_CHARS


def test_other_company_is_not_a_left_candidate() -> None:
    """别的公司不进候选（左栏只按公司筛，岗位名不参与左栏过滤）。"""
    client = ChatCdp(conversations=["王女士 别家科技 在吗？", ITEM_TEXT])

    state = client._user_list(_user_list_script(COMPANY))

    assert state["match_count"] == 1
    assert "中科曙光" in state["candidates"][0]["text"]


# ===== ISSUE-012 返工：懒加载批次（目标不在初始 40 条，滚动/异步追加后才出现） =====

# 完全虚构的联系人「示例周主管」，不对应任何真实招聘方（测试夹具匿名化）。
TARGET_LAZY_ITEM = f"示例周主管{COMPANY} HR Director 总监"
LAZY_POINT = (120, 400)


def test_target_in_lazy_batch_is_found_after_probes_and_clicks_correct_entry() -> None:
    """目标不在初始 40 条：前两轮探针只看到别家会话，懒加载批次追加后命中正确 li 并点击它。"""
    initial = [OTHER_ITEM] * 40
    rects = [None] * 40 + [LAZY_POINT]
    client = ChatCdp(
        conversations=initial,
        lazy_conversations=[TARGET_LAZY_ITEM],
        lazy_probe_threshold=2,
        item_rects=rects,
        company_switch_after=1,
    )

    upload(client, company=COMPANY, job_title=TARGET_JOB)

    # 只点开懒加载追加出来的那一条；初始 40 条别家会话一条都没被点。
    assert f"click:{LAZY_POINT[0]},{LAZY_POINT[1]}" in client.clicks()
    assert client.item_clicks == 1
    assert len(client.file_inputs) == 1


def test_no_match_after_lazy_batch_clicks_nothing() -> None:
    """追加批次里也没有目标会话：不盲点任何条目，不产生上传动作。"""
    client = ChatCdp(
        conversations=[OTHER_ITEM] * 40,
        lazy_conversations=[OTHER_ITEM],
        lazy_probe_threshold=2,
    )

    with pytest.raises(SiteFailure):
        upload(client, company=COMPANY, job_title=TARGET_JOB)

    assert client.item_clicks == 0
    assert client.file_inputs == []


# ===== Wave 4（ISSUE-012 返工）：公司级早停 / 超时误报条目数 0 =====

SAME_COMPANY_WRONG_JOB = f"周女士{COMPANY} 招聘专员 您好，方便聊聊吗"
WRONG_JOB_TITLE = f"周女士 {COMPANY} 招聘专员 更多 Java 开发工程师 双休"
TARGET_JOB_TITLE = f"周女士 {COMPANY} 招聘专员 更多 {TARGET_JOB} 六险一金"


def test_same_company_wrong_job_then_lazy_target_job_is_found_and_clicked() -> None:
    """同公司两条会话：初始批次只有岗位 A，懒加载后才有目标岗位 B → 继续滚动并选中 B。

    反证：旧 ``_is_ready`` 见到 ``match_count > 0``（公司名命中）立即早停，只拿到岗位 A
    的候选，右栏核不上就直接失败，永远看不到懒加载批次里的目标岗位 B。
    """
    client = ChatCdp(
        conversations=[SAME_COMPANY_WRONG_JOB] + [OTHER_ITEM] * 39,
        lazy_conversations=[TARGET_LAZY_ITEM],
        lazy_probe_threshold=2,
        item_rects=[POINT_FIRST] + [None] * 39 + [LAZY_POINT],
        item_titles=[WRONG_JOB_TITLE] * 40 + [TARGET_JOB_TITLE],
        company_switch_after=1,
    )

    upload(client, company=COMPANY, job_title=TARGET_JOB)

    # 岗位 A 的候选先被核对（右栏不符），继续滚动加载后才点到懒加载批次里的岗位 B。
    assert f"click:{POINT_FIRST[0]},{POINT_FIRST[1]}" in client.clicks()
    assert f"click:{LAZY_POINT[0]},{LAZY_POINT[1]}" in client.clicks()
    assert client.item_clicks == 2
    assert len(client.file_inputs) == 1


def test_scroll_timeout_with_loaded_items_reports_real_count_not_zero() -> None:
    """已加载 40 条仍找不到目标公司 → 超时诊断报真实条目数 40，不误报「列表没加载/条目数 0」。

    反证：旧 ``_diagnose_no_list`` 硬编码「会话条目数：0」与「会话列表没有加载出来」，
    列表明明渲染了 40 条也照样误报。
    """
    client = ChatCdp(conversations=[OTHER_ITEM] * 40)

    with pytest.raises(SiteFailure) as excinfo:
        upload(client, company=COMPANY, job_title=TARGET_JOB)

    message = str(excinfo.value.detail)
    assert "已加载 40 条会话" in message
    assert "条目数：40" in message
    assert "条目数：0" not in message
    assert "没有加载" not in message
    assert "没加载" not in message
    assert client.item_clicks == 0
    assert client.file_inputs == []


def test_list_exhausted_at_bottom_without_company_reports_samples_and_count() -> None:
    """列表已到底稳定但无目标公司：走零候选诊断，条目数与样本都是真实值（10 条）。"""
    client = ChatCdp(conversations=[OTHER_ITEM] * 10)

    with pytest.raises(SiteFailure) as excinfo:
        upload(client, company=COMPANY, job_title=TARGET_JOB)

    message = str(excinfo.value.detail)
    assert "没有找到包含公司" in message
    assert "条目数：10" in message
    assert "条目数：0" not in message
    assert client.item_clicks == 0
    assert client.file_inputs == []
