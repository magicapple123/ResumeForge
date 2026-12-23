# SPDX-License-Identifier: Apache-2.0
"""求职进度的本地降级抽取（邮件识别适配链路复用）。

识别导入（AI 解析 / 预览 / 确认写入）下线后，本模块只保留本地关键词匹配：邮件正文
适配层（``mail/tracker_extract_adapter.py``）仍用它从一段通知里找「公司 + 岗位 +
状态信号」三者齐全的候选条目。

本地降级是本模块里最需要克制的地方：招聘通知的自动回执长得都差不多，靠关键词匹配
很容易把"感谢投递"读成"进入面试"。所以本地路径只在**同一段里同时找到了公司名、岗位名
和状态信号**时才产出一条，否则宁可只返回提示让用户自己填——一个错的进度比没有进度更糟，
用户会照着一个"面试中"去做准备。
"""

from __future__ import annotations

import re

from ..schemas.tracker import TrackRecordIn

# ===== 本地降级用的模式 =====
# 状态信号按「越明确越优先」排列：先找拒信和 Offer，再找面试/测评，最后才是自动回执。
# 顺序反了的话，「感谢投递，我们会尽快安排面试」会被读成面试邀请。
_STATUS_SIGNALS: tuple[tuple[str, tuple[str, ...]], ...] = (
    (
        "rejected",
        ("未通过", "不合适", "不匹配", "遗憾", "流程终止", "已结束", "不予考虑", "未能通过"),
    ),
    ("offer", ("offer", "录用", "入职邀请", "offer letter", "接受我们的")),
    (
        "interview",
        (
            "面试邀请",
            "邀请您参加面试",
            "面试通知",
            "安排面试",
            "视频面试",
            "线上面试",
            "进入面试",
            "面试环节",
            "面试邀约",
            "面试时间",
            "参加面试",
        ),
    ),
    ("assessment", ("在线测评", "笔试", "在线测试", "编程测试", "能力测评", "测评邀请")),
    ("screening", ("简历筛选", "筛选中", "评估中", "正在评估")),
    ("applied", ("感谢投递", "简历已收到", "申请已提交", "已收到您的申请", "投递成功")),
)

# 公司名与岗位名的粗匹配。刻意写得保守：宁可匹配不到（交给用户填），也不要匹配出
# 一个看起来像公司名的词。
#
# 前缀用**贪婪**匹配（`{2,30}` 而不是 `{2,30}?`）：`后端开发实习生` 用懒惰写法会早早
# 停在 `后端开发`（因为「开发」本身就是后缀之一），贪婪写法才会回溯到更完整的
# `后端开发实习` + `实习生`。岗位名多一个词就是另一回事，这里宁长勿短。
_COMPANY_RE = re.compile(
    r"([一-龥A-Za-z0-9（）()·]{2,30}"
    r"(?:股份有限公司|有限责任公司|有限公司|科技公司|集团|研究院|研究所|银行|医院|学校|大学))"
)
_TITLE_RE = re.compile(
    r"([一-龥A-Za-z0-9/+]{2,20}"
    r"(?:工程师|实习生|开发岗|开发|运营|产品经理|设计师|分析师|研究员|顾问|专员|经理|助理))"
)
_DATE_RE = re.compile(r"(20\d{2})[-/年.](\d{1,2})[-/月.](\d{1,2})")


def _status_of(text: str) -> str:
    lowered = text.casefold()
    for status, signals in _STATUS_SIGNALS:
        if any(signal in lowered for signal in signals):
            return status
    return ""


def _normalize_date(match: re.Match[str]) -> str:
    year, month, day = match.groups()
    return f"{year}-{int(month):02d}-{int(day):02d}"


def local_tracker_records(source_text: str) -> tuple[list[TrackRecordIn], list[str]]:
    """本地降级：按段落找「公司 + 岗位 + 状态信号」，三者齐了才产出一条。"""
    paragraphs = [part.strip() for part in re.split(r"\n\s*\n|\n(?=\s*[-*•]\s)", source_text)]
    paragraphs = [part for part in paragraphs if part]

    records: list[TrackRecordIn] = []
    seen: set[tuple[str, str]] = set()
    for paragraph in paragraphs:
        status = _status_of(paragraph)
        if not status:
            continue
        companies = _COMPANY_RE.findall(paragraph)
        titles = _TITLE_RE.findall(paragraph)
        if not companies or not titles:
            continue
        # 一段里出现多个候选时取第一个：本地规则没有足够的依据去判断哪个才对，
        # 与其猜，不如给一个用户能一眼看出对错的候选。
        company, title = companies[0], titles[0]
        key = (company.casefold(), title.casefold())
        if key in seen:
            continue
        seen.add(key)
        date_match = _DATE_RE.search(paragraph)
        records.append(
            TrackRecordIn(
                company=company,
                title=title,
                status=status,
                status_date=_normalize_date(date_match) if date_match else "",
                evidence=paragraph[:80],
            )
        )
    if not records:
        return [], [
            "未配置大模型，本地规则只在同一段里同时找到公司名、岗位名和状态关键词时才会"
            "生成记录；这次没有找到，请手动添加，或到「设置」页配置模型后重试。"
        ]
    return records, ["未配置大模型，已用本地关键词匹配：状态判断比较粗，请逐条核对后再保存。"]
