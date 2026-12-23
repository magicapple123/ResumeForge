# SPDX-License-Identifier: Apache-2.0
"""进度本地降级抽取（邮件识别适配链路复用）。

AI 解析 / 预览 / 确认写入下线后，只保留本地关键词匹配的用例：它最容易出错——
招聘通知的自动回执长得都差不多，关键词匹配稍一宽松就会把「感谢投递」读成「进入面试」，
而用户会照着一个错的「面试中」去准备。
"""

from app.services.tracker_extract import local_tracker_records

# ===== 本地降级 =====


def test_local_extraction_needs_company_title_and_signal_together():
    """三个要素缺一个就不产出记录——猜错的进度比没有进度更糟。"""
    records, notes = local_tracker_records("感谢您的投递，我们会尽快处理。")
    assert records == []
    assert any("本地规则" in note for note in notes)


def test_local_extraction_reads_a_formulaic_notice():
    text = (
        "【示例科技有限公司】您好，您投递的「后端开发实习生」岗位已进入面试环节，"
        "请于 2026-09-20 前确认面试时间。"
    )
    records, _ = local_tracker_records(text)
    assert len(records) == 1
    assert records[0].company == "示例科技有限公司"
    assert records[0].title == "后端开发实习生"
    assert records[0].status == "interview"
    assert records[0].status_date == "2026-09-20"


def test_local_extraction_prefers_the_more_decisive_signal():
    """「感谢投递，但很遗憾…」是拒信，不能读成已投递。"""
    text = "【示例科技有限公司】感谢您投递「后端开发实习生」岗位，但很遗憾，本次未能通过筛选。"
    records, _ = local_tracker_records(text)
    assert records[0].status == "rejected"


def test_auto_receipts_never_become_interview_or_offer():
    """自动回执只能落到「已投递」。"""
    text = "【示例网络科技有限公司】您投递的「算法实习生」岗位简历已收到，我们会尽快安排评估。"
    records, _ = local_tracker_records(text)
    assert records[0].status == "applied"


def test_local_extraction_deduplicates_the_same_position():
    text = (
        "【示例科技有限公司】感谢投递「后端开发实习生」。\n\n"
        "【示例科技有限公司】您投递的「后端开发实习生」岗位已进入面试环节。"
    )
    records, _ = local_tracker_records(text)
    assert len(records) == 1
