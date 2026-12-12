# SPDX-License-Identifier: Apache-2.0
"""岗位证据：这一页到底有没有读到「岗位」，而不是只读到了频道壳/导航。

## 为什么需要它

真实故障（2026-12-12，字节跳动校招详情）：HTTP 返回 200，可见正文只有四个字
「校园招聘」，还命中不了 SPA 标记。旧判据是「正文非空就算抓到」，于是：

1. 自动模式不再尝试浏览器与 DeepSeek 兜底；
2. 规则层把「校园招聘」当成岗位名与描述，预览显示「识别出 1 条」；
3. 「补齐详情」没有可补的行——因为那条假行根本没有详情链接。

HTTP 200、有标题、正文非空都只说明「读到了页面」，不说明「读到了岗位」。本模块把
「可用岗位证据」收敛成一处判定，抓取回退（``fetcher``）与抽取闸门（``extractor``）
共用同一份规则，避免一个入口放行、另一个入口拒绝。

## 判据（刻意保守）

- **详情**：结构化职位详情主体（标题元素 + JD 小标题），或页面正文有 JD 小标题且
  正文足够长（可核对），或有平台适配器认得出的详情字段；
- **列表**：至少一条可核对的岗位行——标题不是频道名/导航项，且带详情链接或
  公司/地点/薪资/发布时间之一；
- 频道壳、导航、登录提示页、只有页面标题的页面：都不是证据。

拿不到证据时抓取层继续尝试下一档；全部档位都没有证据时，抽取层返回空结果与
「未读取到岗位信息」，**不生成可勾选的假行**。
"""

from __future__ import annotations

import re
from typing import Any

from .detail_subject import position_detail_fields
from .extract_rules import extract_rules, looks_like_job_href, looks_like_nav_label
from .field_rules import heading_kind
from .jd_sections import jd_total_len, local_detail
from .platform_adapters import platform_detail_fields

#: 频道/栏目名：它们可以出现在页面标题里，但**不是岗位名**。
CHANNEL_TITLES = frozenset(
    {
        "校园招聘",
        "社会招聘",
        "人才招聘",
        "招聘",
        "招聘官网",
        "官网招聘",
        "校园招聘官网",
        "社会招聘官网",
        "职位",
        "岗位",
        "职位列表",
        "岗位列表",
        "职位搜索",
        "岗位搜索",
        "搜索职位",
        "搜索岗位",
        "全部职位",
        "全部岗位",
        "热招职位",
        "热招岗位",
        "最新职位",
        "最新岗位",
        "推荐职位",
        "推荐岗位",
        "首页",
        "登录",
        "注册",
        # 英文站的导航/栏目名（mozilla 招聘列表的「Products」就是这一类）：
        # 它们可以被抓到，但不是岗位名。
        "Home",
        "Jobs",
        "Careers",
        "Products",
        "Solutions",
        "Resources",
        "Company",
        "About",
        "About us",
        "Blog",
        "News",
        "Events",
        "Contact",
        "Contact us",
        "Search",
        "Login",
        "Sign in",
        "Teams",
        "Locations",
        "Benefits",
        "Students",
        "Graduates",
    }
)

#: 「XX招聘」「职位列表」这类带前后缀的频道名；只匹配整串，不放宽到包含关系
#: （「招聘专员」是岗位，不能被误伤）。
_CHANNEL_RE = re.compile(
    r"^(?:(?:校园|社会|人才|全球|海外|中国)?招聘(?:官网|网站|首页|门户|平台)?"
    r"|(?:职位|岗位)(?:列表|搜索|中心|详情)?"
    r"|(?:全部|热招|最新|推荐|精选)(?:职位|岗位))$"
)
#: 英文频道名的大小写折叠集合（`Products` / `products` 都算导航）。
_CHANNEL_FOLDED = frozenset(item.casefold() for item in CHANNEL_TITLES)

#: 详情正文的可核对下限：低于它的「JD」通常只是一行导航或一句提示。
MIN_DETAIL_WEIGHT = 120
#: 没有规范小标题时用来确认「这确实是一段 JD」的关键词。
_JD_KEYWORD_RE = re.compile(r"(?:岗位职责|职位描述|工作职责|任职要求|岗位要求|工作内容|职位要求)")


def is_channel_title(text: str) -> bool:
    """整串是否是频道/栏目名（不做子串匹配；英文大小写不敏感）。"""
    cleaned = " ".join(str(text or "").split())
    if not cleaned:
        return False
    return (
        cleaned in CHANNEL_TITLES
        or cleaned.casefold() in _CHANNEL_FOLDED
        or bool(_CHANNEL_RE.match(cleaned))
    )


def is_plausible_job_title(text: str) -> bool:
    """能不能当岗位名：长度合适、不是导航项、不是频道名、不是 JD 小标题。"""
    cleaned = " ".join(str(text or "").split())
    if not 2 <= len(cleaned) <= 128:
        return False
    if is_channel_title(cleaned) or looks_like_nav_label(cleaned):
        return False
    return not heading_kind(cleaned)


def _text_detail_evidence(text: str) -> bool:
    """纯正文（含 DeepSeek 返回的 Markdown）里的详情证据。"""
    if not text or not text.strip():
        return False
    detail, has_heading = local_detail(text)
    if has_heading and jd_total_len(detail.fields) >= MIN_DETAIL_WEIGHT:
        return True
    # 没有规范小标题、但正文本身已经是一段可核对的岗位正文（DeepSeek 返回的 Markdown
    # 常常只有 `## 岗位描述` 一类标题）。要求足够长 + 出现 JD 关键词，避免把导航当正文。
    return len(text.strip()) >= 600 and _JD_KEYWORD_RE.search(text) is not None


def _html_detail_evidence(url: str, html: str) -> bool:
    if not html:
        return False
    _platform, platform_fields = platform_detail_fields(url, html)
    if platform_fields.get("description") or platform_fields.get("requirements"):
        return True
    structured = position_detail_fields(html)
    return bool(
        structured.get("title")
        and (structured.get("description") or structured.get("requirements"))
    )


def _html_list_evidence(page: Any) -> bool:
    """HTML 列表证据：至少一条可核对的岗位行（标题 + 一个岗位特征或详情链接）。"""
    try:
        raw_rows = extract_rules(page)
    except Exception:  # noqa: BLE001 - 证据判定失败按"没有证据"处理，不阻断抓取
        return False
    return _rows_have_job_evidence(raw_rows, page_url=str(getattr(page, "url", "") or ""))


def _rows_have_job_evidence(raw_rows: list[dict[str, Any]], *, page_url: str) -> bool:
    for raw in raw_rows or []:
        data = raw.get("data") or {}
        title = str(data.get("title") or "").strip()
        if not is_plausible_job_title(title):
            continue
        has_feature = any(
            str(data.get(key) or "").strip()
            for key in ("company", "location", "salary", "posted_at")
        )
        if has_feature:
            return True
        detail = str(raw.get("detail_url") or "").strip()
        # 指向本页自己的链接不是详情（anchor_fallback 会把「Jobs → /jobs/」补成 detail_url）。
        if detail and detail != page_url and looks_like_job_href(detail):
            return True
        # 注意：**不能**只看 source_url。页面里的导航项也能填出 source_url（python.org/jobs
        # 的「Python → https://www.python.org/」就是这样），那会把站点壳当岗位证据。
    return False


def page_has_job_evidence(page: Any) -> bool:
    """这一页是否有可核对的岗位证据（详情或列表，任一即可）。"""
    html = str(getattr(page, "html", "") or "")
    text = str(getattr(page, "text", "") or "")
    url = str(getattr(page, "url", "") or "")
    if _html_detail_evidence(url, html):
        return True
    if html and _html_list_evidence(page):
        return True
    return _text_detail_evidence(text)


def rows_have_job_evidence(rows: list[Any], *, page_url: str) -> bool:
    """抽取后的行是否至少有一条能核对（供抽取层做最后一道闸）。"""
    for row in rows:
        data = getattr(row, "data", {}) or {}
        title = str(data.get("title") or "").strip()
        if not is_plausible_job_title(title):
            continue
        if any(
            str(data.get(key) or "").strip()
            for key in ("company", "location", "salary", "posted_at")
        ):
            return True
        if str(getattr(row, "detail_url", "") or "").strip():
            return True
    return False


__all__ = [
    "CHANNEL_TITLES",
    "MIN_DETAIL_WEIGHT",
    "is_channel_title",
    "is_plausible_job_title",
    "page_has_job_evidence",
    "rows_have_job_evidence",
]
