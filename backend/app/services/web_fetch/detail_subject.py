# SPDX-License-Identifier: Apache-2.0
"""职位详情主体（#9）：先绑定「这一页在讲哪一条岗位」，再从这个主体里取标题与正文。

## 为什么要这一层

网易互娱校招详情页 ``/app/detail/index?id=4737&projectId=102`` 的形态是：

* URL 既没有 ``/detail`` 后缀，也没有 ``jobId`` 一类查询键（只有 ``id``/``projectId``）；
* 页面上真正的岗位只有一条，但「应届生」「精英实习生」等导航项也在正文流里。

于是 ``/detail`` 形态判据拿不到、规则层把导航项当岗位；强行按详情抓取时，标题又会落到
``.u-job-details .title`` 的「岗位要求」上（那正是本模块要排除的「正文小标题」）。

## 判据（刻意保守）

只有**同时**满足下面两条才算「职位详情主体」，否则返回空、让既有通用路径继续：

1. DOM 里有类名/ID 命中 ``position-detail`` / ``job-detail`` 这类**详情容器**的元素；
2. 容器里既有岗位标题元素（``position-title`` / ``job-title`` / ``position-name`` …），
   又有 JD 小标题（岗位描述/岗位职责/任职要求…）。

第 1 条是结构证据，第 2 条挡住了"只有一个空壳容器"和"只有少量有效元信息"的情况；
因此**不会**因为 URL 带个 ``?id=`` 就把任意页面当成岗位详情。

## 边界

* 不猜站点、不写死域名：判据只看 DOM 结构，换一家同样结构的校招站也能用；
* 取不到就返回空字典，调用方（``extractor.extract_detail``）继续走通用规则/模型兜底。
"""

from __future__ import annotations

import html as html_module
import re

from .extract_rules import looks_like_nav_label
from .field_rules import clean_text, heading_kind, split_jd_sections
from .html_utils import container_html, html_to_text
from .summary import content_weight

#: 详情容器的类名/ID 形态（``p-position-detail`` / ``position_detail_wrapper`` / ``job-detail``）。
DETAIL_CONTAINER_RE = re.compile(r"(?:position|job)[-_]?details?\b", re.I)

#: 岗位标题元素的类名形态：站点自己的拼写（``postion_name``，美团）也要认。
_TITLE_CLASS_RE = re.compile(
    r"class=[\"'][^\"']*(?:position[-_]?title|job[-_]?title|position[-_]?name"
    r"|postion[-_]?name|job[-_]?name)[^\"']*[\"']",
    re.I,
)

#: 详情正文里「工作地点」是元信息而不是任职要求：从这里截断，单独取一行。
_LOCATION_LABEL_RE = re.compile(r"^(?:工作地点|工作城市|办公地点|职位地点|地点)\s*[:：]?$")

#: 正文结束标记（投递按钮、分享、相似岗位都在主体容器末尾）。
_STOP_MARKERS = (
    "相似职位",
    "相关推荐",
    "推荐职位",
    "热门职位",
    "猜你喜欢",
    "投递简历",
    "立即投递",
    "申请职位",
    "扫码分享",
    "分享到",
    "收藏",
)

#: 详情正文的「真字」下限：低于它的容器只装了几个字段，不当作岗位正文。
MIN_BODY_WEIGHT = 60

_DATE_RE = re.compile(r"\b(\d{4}-\d{2}-\d{2})\b")


def position_detail_container(html: str) -> str:
    """页面里的职位详情主体容器（外层 HTML）；没有返回空串。"""
    return container_html(html, DETAIL_CONTAINER_RE)


def _usable_title(text: str) -> bool:
    """标题候选是否可用：长度合适，且不是 JD 小标题/导航项。"""
    value = clean_text(text).replace("\n", " ").strip()
    if not 2 <= len(value) <= 64:
        return False
    if heading_kind(value) or value in {"工作地点", "工作城市", "岗位详情", "职位详情"}:
        return False
    return not looks_like_nav_label(value)


def _title_in(source: str) -> str:
    for match in re.finditer(r"<(h[1-4]|div|span|p|a)\b[^>]*>", source or "", re.I):
        if not _TITLE_CLASS_RE.search(match.group(0)):
            continue
        close = re.search(rf"</{match.group(1)}>", source[match.end() :], re.I)
        tail = source[match.end() : match.end() + (close.start() if close else 200)]
        # 标题元素里常并排着标签（``<span>岗位名</span><span class="ant-tag">图形引擎</span>``）：
        # 按标签切成若干文本段再取第一段可用的，否则标题会粘成「岗位名图形引擎前沿技术攻坚」。
        for chunk in re.split(r"<[^>]+>", tail):
            text = clean_text(html_module.unescape(chunk)).replace("\n", " ").strip()
            if _usable_title(text):
                return text
    return ""


def position_title_from_html(html: str) -> str:
    """结构化的岗位标题（``position-title`` 一类元素里的文字）；没有返回空串。

    先只在**详情主体容器**里找：整页扫描会把「相似岗位/推荐职位」卡片里的标题当成这一条
    的岗位名。页面上没有详情容器时才退回整页。
    """
    container = position_detail_container(html or "")
    if container:
        title = _title_in(container)
        if title:
            return title
    return _title_in(html or "")


def has_position_detail_subject(html: str) -> bool:
    """这一页是否真的渲染了「单条岗位详情主体」（标题元素 + JD 小标题）。"""
    container = position_detail_container(html)
    if not container or not _title_in(container):
        return False
    return any(heading_kind(line) for line in html_to_text(container).splitlines())


def _location_and_bounds(lines: list[str]) -> tuple[int, int, str]:
    """定位正文区间：从第一个 JD 小标题开始，到「工作地点」小节/投递按钮之前。

    返回 ``(start, end, location)``；没有 JD 小标题时 ``start = end = 0``。
    """
    start = -1
    for index, line in enumerate(lines):
        if heading_kind(line):
            start = index
            break
    if start < 0:
        return 0, 0, ""
    end = len(lines)
    location = ""
    for index in range(start + 1, len(lines)):
        line = lines[index].strip()
        if _LOCATION_LABEL_RE.match(line):
            end = index
            if index + 1 < len(lines):
                location = lines[index + 1].strip()[:64]
            break
        if any(line.startswith(marker) for marker in _STOP_MARKERS):
            end = index
            break
    return start, end, location


def _posted_at(lines: list[str]) -> str:
    """标题区（正文之前）里的日期：站点把发布时间放在元信息行上。"""
    for line in lines:
        match = _DATE_RE.search(line)
        if match:
            return match.group(1)
    return ""


def position_detail_fields(html: str) -> dict[str, str]:
    """详情主体 → 字段（title/description/requirements/additional_info/location/posted_at）。

    ``description`` / ``requirements`` / ``additional_info`` 三个键**总是存在**（可能为空）：
    调用方要据此清掉通用规则从页脚/导航里拖进来的残留文本。取不到可靠正文时返回空字典，
    让上层继续按通用路径处理。
    """
    container = position_detail_container(html)
    if not container:
        return {}
    title = _title_in(container)
    lines = [line.strip() for line in html_to_text(container).splitlines() if line.strip()]
    if not title or not lines:
        return {}
    start, end, location = _location_and_bounds(lines)
    if start >= end:
        return {}
    split = split_jd_sections("\n".join(lines[start:end]))
    fields = {
        "description": str(split["description"]).strip(),
        "requirements": str(split["requirements"]).strip(),
        "additional_info": str(split["additional_info"]).strip(),
    }
    if sum(content_weight(value) for value in fields.values()) < MIN_BODY_WEIGHT:
        return {}
    result: dict[str, str] = {"title": title, **fields}
    if location:
        result["location"] = location
    posted = _posted_at(lines[:start])
    if posted:
        result["posted_at"] = posted
    return result


__all__ = [
    "DETAIL_CONTAINER_RE",
    "MIN_BODY_WEIGHT",
    "has_position_detail_subject",
    "position_detail_container",
    "position_detail_fields",
    "position_title_from_html",
]
