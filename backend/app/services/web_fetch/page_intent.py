# SPDX-License-Identifier: Apache-2.0
"""判断"这一页是岗位详情还是岗位列表"，以及锚点兜底结果是不是导航噪音。

为什么不能只看 URL：校招站大量用同一个路径形态既做详情又做列表（``/positions/123`` 和
``/positions``），也有反向的（列表页带 ``?jobId=``）。所以先按路径/查询串取"形态"
（``_detail_shape``），再看**页面上有多少条同形态链接**：≥3 条说明这一页在列同类岗位，
是列表页；详情页只会引用"相关职位"之外的少量链接。

拿不到结构证据时按内容兜底：H1 或"工作职责/任职资格/职位描述"这类 JD 标记 → 详情，
否则**判成列表**（列表是更保守的默认：多抓一页不会漏岗位，把列表误当详情会只导入一条）。

``navigation_only`` 是最后一道质量闸：锚点兜底抓出来的行里，如果 80% 以上连公司/地点/
薪资都没有，那抓到的是导航链接，不是岗位卡片——这类结果宁可报"没识别到"，不塞进岗位库。
"""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import parse_qs, urlsplit

from .detail_subject import has_position_detail_subject
from .extract_rules import job_href
from .html_utils import html_to_text, list_containers

_DETAIL_PATH = re.compile(
    r"/(?:positions?|jobs?|vacancies|p|job[-_]?detail|position[-_]?detail)/"
    r"(?:detail/)?(?:\d+|[a-f\d-]{8,})(?:/|$)",
    re.I,
)
#: 路径本身以 ``/detail`` 结尾的详情页（``/web/position/detail``、``/jobs/detail``，
#: 以及字节跳动校招的 ``/campus/position/<id>/detail``）。这类路径已经是「某一条」的
#: 语义，不再看同形态链接数量——详情页的「相关职位」也会给出多条同形态链接。
_DETAIL_SUFFIX = re.compile(r"/detail/?$", re.I)
#: 查询参数里承载岗位 id 的键（小写）。国内站点常用 ``jobUnionId`` / ``postId``；
#: 只认 ``jobid`` 会把这些详情页判成列表页（CR-30，美团校招站实测）。
_ID_QUERY_KEYS = frozenset(
    {
        "jobid",
        "positionid",
        "job_id",
        "position_id",
        "jobunionid",
        "jobunion",
        "postid",
        "post_id",
        "jobpostid",
        "positionno",
    }
)
_DETAIL_MARKERS = ("工作职责", "任职资格", "岗位职责", "职位描述", "Responsibilities")
#: 链接里带 ``/detail`` 或岗位 id 查询键 → 指向「另一条岗位」（列表页每条卡片一个）。
_DETAIL_LINK_RE = re.compile(
    r"/detail(?:/|$)|[?&](?:id|jobid|jobunionid|positionid|postid|projectid)=",
    re.I,
)


def page_heading(page: Any) -> str:
    match = re.search(r"<h1\b[^>]*>(.*?)</h1>", str(getattr(page, "html", "") or ""), re.I | re.S)
    return html_to_text(match.group(1)).strip()[:128] if match else ""


def _detail_shape(url: str) -> str:
    try:
        parts = urlsplit(url)
    except ValueError:
        return ""
    match = _DETAIL_PATH.search(parts.path)
    if match:
        return parts.path[: match.end()].rstrip("/").rsplit("/", 1)[0].lower()
    suffix = _DETAIL_SUFFIX.search(parts.path)
    if suffix:
        return parts.path[: suffix.start()].lower()
    query = parse_qs(parts.query)
    return (
        parts.path.lower()
        if any(
            key.lower() in _ID_QUERY_KEYS and values[0] for key, values in query.items() if values
        )
        else ""
    )


def _explicit_detail_path(url: str) -> bool:
    """路径以 ``/detail`` 结尾：不需要再靠「同形态链接数量」判断列表还是详情。"""
    try:
        return bool(_DETAIL_SUFFIX.search(urlsplit(url).path))
    except ValueError:
        return False


def _would_be_detail(page: Any) -> bool:
    """没有 URL 形态时，只看页面本身是否真的渲染了「一条岗位的详情主体」。

    网易互娱校招详情是 ``/app/detail/index?id=4737&projectId=102``：路径里没有
    ``/detail`` 结尾、查询串只有 ``id``/``projectId``，形态判据一律取不到。这时**不能**
    因为 URL 带 ``?id=`` 就当详情（任何筛选页都可能有 ``id``），必须有结构证据：
    详情容器 + 岗位标题元素 + JD 小标题（见 ``detail_subject``）。
    """
    html = str(getattr(page, "html", "") or "")
    if not html or not has_position_detail_subject(html):
        return False
    # 详情页只引用少量同类链接；同一页挂着 ≥3 条「详情形状」的链接时，它其实是在列岗位。
    return _detail_link_count(html, str(getattr(page, "url", "") or "")) < 3


def _detail_link_count(html: str, page_url: str) -> int:
    host = urlsplit(page_url).netloc.lower()
    _containers, anchors = list_containers(html)
    count = 0
    for href, _label in anchors:
        absolute = job_href(href, base_url=page_url)
        if not absolute or urlsplit(absolute).netloc.lower() != host:
            continue
        if _DETAIL_LINK_RE.search(absolute):
            count += 1
    return count


def classify_page_intent(page: Any) -> str:
    url = str(getattr(page, "url", "") or "")
    if _explicit_detail_path(url):
        return "job_detail"
    shape = _detail_shape(url)
    # 形态都取不到（既不是详情路径也没有 jobId 查询）→ 结构证据能绑定单条岗位才是详情。
    if not shape:
        return "job_detail" if _would_be_detail(page) else "job_list"
    _containers, anchors = list_containers(str(getattr(page, "html", "") or ""))
    host = urlsplit(url).netloc.lower()
    # 结构证据优先于「同形态链接数量」：真实详情页的「相关职位/相似岗位」常常给出 3 条以上
    # 同形态链接，旧口径因此把详情误判成列表（2026-12-12 字节校招详情复现）。
    if has_position_detail_subject(str(getattr(page, "html", "") or "")):
        return "job_detail"
    same_shape = {
        absolute
        for href, _label in anchors
        if (absolute := job_href(href, base_url=url))
        and urlsplit(absolute).netloc.lower() == host
        and _detail_shape(absolute) == shape
    }
    if len(same_shape) >= 3:
        return "job_list"
    text = str(getattr(page, "text", "") or "")
    evidence = page_heading(page) or any(
        marker.lower() in text.lower() for marker in _DETAIL_MARKERS
    )
    return "job_detail" if evidence else "job_list"


def navigation_only(rows: list[dict[str, Any]]) -> bool:
    if not rows or not any(row.get("anchor_fallback") for row in rows):
        return False
    empty = sum(
        not any(
            str((row.get("data") or {}).get(key) or "").strip()
            for key in ("company", "location", "salary")
        )
        for row in rows
    )
    return empty / len(rows) >= 0.8
