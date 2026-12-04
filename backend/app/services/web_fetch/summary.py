# SPDX-License-Identifier: Apache-2.0
"""岗位摘要（#10）：只取「本岗位详情正文 / 列表岗位卡」里真实可回查的片段。

为什么单独一处：摘要以前是 ``summary_of(page_text)``——整页开头，于是导航、公众号作者栏、
「在小说阅读器读本章 / 去阅读」这类阅读控件、页脚版权全都被抄进摘要（微信招聘文章实测）。
而且预览里它必须能回查，所以除了 120 字的 ``summary`` 还要给出**实际用于摘要的完整片段**
（``summary_excerpt``）与来源类型/来源 URL。

三条硬约束：

1. 摘要只能来自页面原文片段，组织时不改写、不补全（不做生成式摘要）；
2. 导航/作者栏/阅读控件/脚注/推荐/分享/日期地点行一律剔除，剩不下可靠内容就是空值；
3. 空值必须可识别（``summary_state = not_on_page``），由前端显示「未找到岗位正文」，
   绝不用整页开头或空白标题填充。
"""

from __future__ import annotations

import re

from .field_rules import clean_text

#: 预览里显示的摘要长度上限（与历史行为一致：一行放得下）。
SUMMARY_LIMIT = 120
#: 「实际用于摘要的完整片段」上限：足够回查上下文，又不会把整段 JD 塞进响应。
EXCERPT_LIMIT = 400
#: 片段至少要有这么多「真字」（汉字/字母/数字）才算可靠证据：低于它的基本是元信息残留。
#: 详情正文门槛高一点（正文本来就长），列表卡门槛低一点（一张卡只有岗位名+城市+薪资）。
MIN_SUMMARY_WEIGHT = 12
CARD_MIN_SUMMARY_WEIGHT = 6

SUMMARY_FILLED = "filled"
SUMMARY_MISSING = "not_on_page"
#: 摘要来源类型：详情正文 / 列表岗位卡。
SOURCE_DETAIL_BODY = "detail_body"
SOURCE_LIST_CARD = "list_card"

_WEIGHT_RE = re.compile(r"[\w\u4e00-\u9fa5]")

#: 整行命中的噪声（只删整行，不做行内替换：行内裁剪会把正文切碎）。
_NOISE_LINE_RES = (
    # 公众号阅读控件（#10 截图里混进摘要的那几条）
    re.compile(r"^(?:在)?(?:公众号)?小说阅读器读本章$"),
    re.compile(r"^在公众号小说中沉浸阅读$"),
    re.compile(r"^(?:去阅读|继续阅读|阅读原文|展开阅读全文|我知道了)$"),
    # 互动/分享/投递按钮
    re.compile(r"^(?:赞|在看|分享|推荐|写留言|留言|收藏|举报|评论|点赞|打赏)$"),
    re.compile(r"^(?:扫码分享职位|分享到|立即投递|投递简历|申请职位|立即申请|收藏职位)$"),
    # 作者栏与责任编辑
    re.compile(r"^(?:作者|撰文|文|编辑|责编|排版|校对|审核|来源|图片来源|图)\s*[:：|｜]"),
    # 公众号头部的「2026年11月25日 08:00 上海」这类日期地点行
    re.compile(
        r"^\d{4}\s*[年./-]\s*\d{1,2}\s*[月./-]\s*\d{1,2}\s*日?"
        r"(?:\s+\d{1,2}:\d{2})?(?:\s+\S{2,12})?$"
    ),
    re.compile(r"^\d{4}-\d{2}-\d{2}$"),
    # 版权/免责/协议（页脚）
    re.compile(r"^(?:©|\(c\)|版权所有|Copyright|ICP备|隐私政策|注册协议|用户协议)"),
    re.compile(r"^本文为.*原创"),
    re.compile(r"^不应视为"),
    # 纯分隔符/装饰行
    re.compile(r"^[\s|｜\-—_·•<>/\\]+$"),
)

#: 页面通用导航与页脚文案（与 extract_rules 的列表噪声同一口径，但不受其正则范围限制）。
_NAV_LABELS = frozenset(
    {
        "首页",
        "登录",
        "注册",
        "搜索",
        "分享",
        "推荐",
        "收藏",
        "举报",
        "查看更多",
        "更多",
        "上一页",
        "下一页",
        "相关推荐",
        "热门职位",
        "相似职位",
    }
)

#: 「工作地点：北京」这类**标签行**：值是元信息，正文里不该有它（值走 labeled_values）。
_META_LABEL_RE = re.compile(
    r"^(?:工作地点|工作城市|办公地点|职位地点|地点|公司|公司名称|公司全称|薪资|月薪|年薪"
    r"|薪资范围|发布时间|更新时间|上线时间|招聘人数)\s*[:：]"
)

#: 行内控件文案：列表卡文本在 ``summary_of`` 里已被压成一行，只能按短语剔除。
_INLINE_NOISE_PHRASES = (
    "在小说阅读器读本章",
    "在公众号小说中沉浸阅读",
    "扫码分享职位",
    "立即投递",
    "投递简历",
    "申请职位",
    "收藏职位",
    "分享到",
    "阅读原文",
)
#: 行内独立的单字控件（``赞``/``收藏``）：只在这种**独立成词**时删，避免删掉正文里的字。
_INLINE_TOKEN_RE = re.compile(r"(?:^|\s)(?:赞|在看|分享|推荐|收藏|写留言|举报)(?=\s|$)")


def content_weight(text: str) -> int:
    """片段里「真字」的数量：用来判断它是不是只有元信息/符号。"""
    return len(_WEIGHT_RE.findall(text or ""))


def _is_nav_line(line: str) -> bool:
    """整行都是导航词（``登录 注册 分享``）时算噪声；混着正文的行走别的判据。"""
    tokens = line.split()
    return bool(tokens) and all(token in _NAV_LABELS for token in tokens)


def strip_noise_lines(text: str) -> str:
    """按行剔除导航/作者栏/阅读控件/页脚；保留正文行（含空行折叠后的分段）。"""
    kept: list[str] = []
    for raw in (text or "").splitlines():
        line = raw.strip()
        if not line or line in _NAV_LABELS or _is_nav_line(line):
            continue
        if _META_LABEL_RE.match(line):
            continue
        if any(pattern.match(line) for pattern in _NOISE_LINE_RES):
            continue
        kept.append(line)
    return "\n".join(kept)


def _strip_inline_noise(text: str) -> str:
    """剔除被压成一行之后仍留在里面的控件文案（列表卡摘要就是这种形态）。"""
    for phrase in _INLINE_NOISE_PHRASES:
        text = text.replace(phrase, "")
    text = _INLINE_TOKEN_RE.sub(" ", text)
    return re.sub(r"[ \t]{2,}", " ", text).strip()


def compact(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


def pick_summary_text(raw: str, *, min_weight: int = MIN_SUMMARY_WEIGHT) -> str:
    """从一段原文里取「可用于摘要的片段」；不够可靠时返回空串（不硬凑）。"""
    text = _strip_inline_noise(strip_noise_lines(clean_text(raw)))
    if content_weight(text) < min_weight:
        return ""
    return text


def build_summary(
    raw: str,
    *,
    source: str,
    url: str,
    limit: int = SUMMARY_LIMIT,
    excerpt_limit: int = EXCERPT_LIMIT,
    min_weight: int = MIN_SUMMARY_WEIGHT,
) -> dict[str, str]:
    """构造一条摘要快照（摘要 + 完整片段 + 来源 + 状态）。

    返回的字典就是 ``ExtractedRow`` 落地的字段，别处不再各拼一份。
    """
    text = pick_summary_text(raw, min_weight=min_weight)
    if not text:
        return {
            "summary": "",
            "summary_excerpt": "",
            "summary_source": "",
            "summary_url": "",
            "summary_state": SUMMARY_MISSING,
        }
    return {
        "summary": compact(text)[:limit],
        "summary_excerpt": text[:excerpt_limit],
        "summary_source": source,
        "summary_url": url,
        "summary_state": SUMMARY_FILLED,
    }


#: 摘要优先取的详情字段：职责 > 要求 > 其他信息（「优先职责/要求」）。
_DETAIL_FIELD_ORDER = ("description", "requirements", "additional_info")


def detail_summary(fields: dict[str, str], *, url: str) -> dict[str, str]:
    """详情正文摘要：按职责→要求→其他信息挑第一段有可靠内容的字段。"""
    for name in _DETAIL_FIELD_ORDER:
        result = build_summary(str(fields.get(name) or ""), source=SOURCE_DETAIL_BODY, url=url)
        if result["summary"]:
            return result
    return build_summary("", source=SOURCE_DETAIL_BODY, url=url)


__all__ = [
    "CARD_MIN_SUMMARY_WEIGHT",
    "EXCERPT_LIMIT",
    "MIN_SUMMARY_WEIGHT",
    "SOURCE_DETAIL_BODY",
    "SOURCE_LIST_CARD",
    "SUMMARY_FILLED",
    "SUMMARY_LIMIT",
    "SUMMARY_MISSING",
    "build_summary",
    "compact",
    "content_weight",
    "detail_summary",
    "pick_summary_text",
    "strip_noise_lines",
]
