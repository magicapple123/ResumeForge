# SPDX-License-Identifier: Apache-2.0
"""外部简历的质量检测：纯文本伪文档、风险扫描与 ATS 子集。

外部简历只有"一段从文件里提取出来的纯文本"——没有结构化分区、没有纸面位置、也没有
真实渲染。所以这里做两件事，并**只做纯文本能证明的结论**：

1. **伪文档**：把正文转成 v2 文档形状（``external_text_document``），让既有的风险规则与
   关键词匹配可以复用同一套 v2 读侧（``document_view`` / ``document_analysis``），
   不必再写一份"从纯文本里猜结构"的实现。
2. **ATS 子集**（``check_external_resume_ats``）：只输出 ``format`` / ``keyword`` 两个分项。
   **跳过缺少姓名、信息位置、日期区间**——这三项要么必须依赖页眉字段，要么必须依赖结构化
   日期，纯文本里给不出可靠结论；硬算只会产生"假精确"的分数（与
   ``external_resume_analysis`` 的边界一致）。无 JD 时关键词分项不参与计分、总分为 ``None``。

风险扫描复用 ``services/resume/resume_risk.scan_resume_risks``：外部简历没有事实台账，
``claims=[]``，深挖风险只走文本规则；AI 增强的出站脱敏仍由 ``resume_risk_outbound`` 负责，
这里不新增任何出站字段。
"""

from __future__ import annotations

import re

from ..schemas.ats import ATS_DISCLAIMER, AtsCheckOut, AtsIssue
from ..schemas.resume_risk import RiskScanOut
from ..services.llm.base import BaseLLMProvider
from .ats_check import (
    _LONG_PARAGRAPH_CHARS,
    _MIN_ITEMS_FOR_QUANTIFY,
    _QUANTIFY_RATIO_MIN,
    _find_special_chars,
    _is_quantified,
    _keyword_analysis,
    _keyword_issues,
    _subscore_format,
    _subscore_keyword,
)
from .external_resume_analysis import _EMAIL_IN_TEXT, _PHONE_IN_TEXT
from .resume.resume_risk import scan_resume_risks

#: 伪文档里的分区 key（协议值，不翻译；前端不依赖它，只用于文档读侧）。
EXTERNAL_TEXT_SECTION_KEY = "external_text"
#: 伪文档里的分区标题（与界面「简历正文」一致）。
EXTERNAL_TEXT_SECTION_TITLE = "简历正文"
#: 外部 ATS 不做「信息位置」分项：纯文本没有可证明的位置。
EXTERNAL_ATS_HIDDEN_CATEGORIES: tuple[str, ...] = ("position",)

#: 空正文的对外文案（同步 ATS 端点 → 422；任务 handler 用同一句作为失败原因）。
ATS_NO_TEXT_MESSAGE = "这份简历没有提取到文字，无法进行 ATS 检测"
RISK_NO_TEXT_MESSAGE = "这份简历没有提取到文字，无法进行风险扫描"

# 宽松手机号形态：带空格 / 短横线的 11 位号码。严格正则会漏掉它们，这里只用于
# "看起来像手机号但格式不规范"的提示——不把它当成已找到联系方式。
_PHONE_LOOSE_RE = re.compile(r"(?<!\d)1[3-9]\d(?:[\s-]?\d){8}(?!\d)")
# 邮箱只差格式（有 @ 但没有合法域名后缀）时提示，不猜用户想写什么。
_AT_SIGN = "@"


def _non_empty_lines(text: str) -> list[str]:
    return [line.strip() for line in text.splitlines() if line.strip()]


def external_text_document(text: str) -> dict:
    """纯文本 → v2 伪文档（``version=2``）。

    形状是固定的：一个 ``kind="text"``、标题「简历正文」的分区，每个非空行一个 ``text``
    item；从正文里提取到的手机号 / 邮箱放进页眉 items（供联系方式检查）。**没提取到就
    不放**——空 ``value`` 的页眉字段会让读侧把它当成"有这个字段但没有值"。
    """
    body = (text or "").strip()
    header_items: list[dict] = []
    phone = _PHONE_IN_TEXT.search(body)
    if phone is not None:
        header_items.append(
            {
                "kind": "field",
                "key": "phone",
                "label": "电话",
                "value": phone.group(0),
                "placement": "header",
            }
        )
    email = _EMAIL_IN_TEXT.search(body)
    if email is not None:
        header_items.append(
            {
                "kind": "field",
                "key": "email",
                "label": "邮箱",
                "value": email.group(0),
                "placement": "header",
            }
        )
    return {
        "version": 2,
        "header": {"items": header_items},
        "sections": [
            {
                "key": EXTERNAL_TEXT_SECTION_KEY,
                "kind": "text",
                "title": EXTERNAL_TEXT_SECTION_TITLE,
                "entries": [
                    {"items": [{"kind": "text", "text": line} for line in _non_empty_lines(body)]}
                ],
            }
        ],
    }


async def scan_external_resume_risks(
    text: str,
    *,
    provider: BaseLLMProvider | None = None,
    remote_available: bool = False,
) -> RiskScanOut:
    """外部简历风险扫描：伪文档 + 空台账 → 复用内部风险规则。

    ``provider=None``（用户关掉 AI 增强）时只跑本地规则；``remote_available`` 如实回答
    "这台机器上有没有配置模型"，与内部面板同一口径。
    """
    if not (text or "").strip():
        raise ValueError(RISK_NO_TEXT_MESSAGE)
    return await scan_resume_risks(
        external_text_document(text),
        [],
        provider=provider,
        # 外部简历的 id 绝不写进 ``resume_id``：两张表 id 空间独立，撞号会让前端把报告
        # 挂到另一份内部简历上。落点标识由 ``result_ref.external_resume_id`` 承担。
        resume_id=0,
        remote_available=remote_available,
    )


def _contact_issues(text: str) -> list[AtsIssue]:
    """联系方式：只看"存在"与"格式能看出来不对"两种纯文本能证明的结论。"""
    issues: list[AtsIssue] = []
    phone_hits = _PHONE_IN_TEXT.findall(text)
    email_hits = _EMAIL_IN_TEXT.findall(text)
    if not phone_hits and not email_hits:
        issues.append(
            AtsIssue(
                category="format",
                severity="high",
                title="缺少联系方式",
                detail="正文里没有找到手机号或邮箱，ATS 与 HR 都无法联系到你",
                suggestion="在简历顶部补一个手机号或邮箱，写成纯文本。",
            )
        )
        return issues
    loose_phones = _PHONE_LOOSE_RE.findall(text)
    if loose_phones and not phone_hits:
        issues.append(
            AtsIssue(
                category="format",
                severity="medium",
                title="手机号格式可能不正确",
                detail="带空格或短横线的号码容易被 ATS 整段丢失",
                evidence=loose_phones[:5],
                suggestion="改成 11 位连续数字（可带 +86 前缀）。",
            )
        )
    if _AT_SIGN in text and not email_hits:
        issues.append(
            AtsIssue(
                category="format",
                severity="medium",
                title="邮箱格式可能不正确",
                detail="有 @ 但没有完整的域名后缀，邮箱无法被解析",
                suggestion="检查邮箱是否为 name@example.com 这样的完整形式。",
            )
        )
    return issues


def _paragraph_issues(lines: list[str]) -> list[AtsIssue]:
    """过长段落与量化不足（行 = 用户能对上的位置，不依赖中文分句）。"""
    issues: list[AtsIssue] = []
    long_lines = [line for line in lines if len(line) > _LONG_PARAGRAPH_CHARS]
    if long_lines:
        issues.append(
            AtsIssue(
                category="format",
                severity="medium",
                title="单条描述过长",
                detail=(
                    f"有 {len(long_lines)} 行超过 {_LONG_PARAGRAPH_CHARS} 字，"
                    "ATS 会当成一整段文本，与关键词的匹配精度下降"
                ),
                evidence=[line[:20] for line in long_lines[:5]],
                suggestion="把长段落拆成多条要点，每条一句话。",
            )
        )
    ratio = _line_quantified_ratio(lines)
    if len(lines) >= _MIN_ITEMS_FOR_QUANTIFY and ratio < _QUANTIFY_RATIO_MIN:
        issues.append(
            AtsIssue(
                category="format",
                severity="medium",
                title="描述缺少量化",
                detail=(
                    f"{len(lines)} 行里只有 {round(ratio * 100)}% 带数字或百分比，"
                    "成果难以被量化评估"
                ),
                suggestion="给关键条目补上规模、耗时、提升幅度等真实数字。",
            )
        )
    return issues


def _line_quantified_ratio(lines: list[str]) -> float:
    if not lines:
        return 0.0
    return sum(1 for line in lines if _is_quantified(line)) / len(lines)


def check_external_resume_ats(text: str, *, jd_text: str = "", resume_id: int = 0) -> AtsCheckOut:
    """外部简历的 ATS 子集：只有 ``format`` / ``keyword`` 两个分项，等权 50/50。

    - **只做纯文本能证明的检查**：特殊符号、联系方式存在与格式、长段落、量化比例、
      关键词覆盖与堆砌；
    - **跳过**缺少姓名 / 信息位置 / 日期区间——纯文本里没有可靠依据；
    - 无 JD（或 JD 抽不出目标词）时关键词分项缺失、``score=None``；
    - ``disclaimer`` 逐字沿用 ``ATS_DISCLAIMER``。
    """
    body = (text or "").strip()
    if not body:
        raise ValueError(ATS_NO_TEXT_MESSAGE)

    document = external_text_document(body)
    lines = _non_empty_lines(body)
    ratio = _line_quantified_ratio(lines)
    analysis = _keyword_analysis(document, jd_text)

    issues: list[AtsIssue] = []
    issues += _contact_issues(body)
    special = _find_special_chars(document)
    if special:
        issues.append(
            AtsIssue(
                category="format",
                severity="medium",
                title="正文含特殊符号",
                detail="特殊符号 / emoji 可能被 ATS 误解析，建议改用纯文本",
                evidence=special[:5],
                suggestion="把 emoji、方框线与带圈数字换成普通文字或短横线。",
            )
        )
    issues += _paragraph_issues(lines)
    issues += _keyword_issues(analysis)

    subscores = {"format": _subscore_format(issues, ratio)}
    if analysis.coverage_ratio is not None:
        subscores["keyword"] = _subscore_keyword(issues, analysis.coverage_ratio)
    score: int | None = None
    if "keyword" in subscores:
        # 只有两个分项：等权各 50%，与内部 ATS 的 0.4/0.4/0.2 三档不是同一套口径。
        score = max(0, min(100, round(0.5 * subscores["format"] + 0.5 * subscores["keyword"])))

    summary = {"format": 0, "keyword": 0}
    for issue in issues:
        summary[issue.category] = summary.get(issue.category, 0) + 1

    return AtsCheckOut(
        resume_id=resume_id,
        issues=issues,
        matched_keywords=analysis.matched,
        missing_keywords=analysis.missing,
        score=score,
        disclaimer=ATS_DISCLAIMER,
        summary=summary,
        subscores=subscores,
        coverage_ratio=analysis.coverage_ratio,
        supplementary_coverage_ratio=analysis.supplementary_coverage_ratio,
        keyword_hits=analysis.hits,
    )


__all__ = [
    "ATS_NO_TEXT_MESSAGE",
    "EXTERNAL_ATS_HIDDEN_CATEGORIES",
    "EXTERNAL_TEXT_SECTION_KEY",
    "EXTERNAL_TEXT_SECTION_TITLE",
    "RISK_NO_TEXT_MESSAGE",
    "check_external_resume_ats",
    "external_text_document",
    "scan_external_resume_risks",
]
