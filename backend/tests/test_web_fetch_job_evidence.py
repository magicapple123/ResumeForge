# SPDX-License-Identifier: Apache-2.0
"""岗位证据与详情识别（2026-12-12 真机故障回归）。

真机故障（字节跳动校招详情 ``/campus/position/<id>/detail``）：

1. HTTP 200，可见正文只有「校园招聘」，但没有 SPA 标记 → 自动模式不再升级；
2. 规则层把「校园招聘」填成岗位名与描述，预览显示「识别出 1 条」；
3. 详情页因「相关职位」给出 3 条以上同形态链接，被判成列表。

本文件钉住四件事：

- 详情路径以 ``/detail`` 结尾 + 结构化详情主体 → 详情，不被同形态链接数量带偏；
- 频道壳（只有频道名/导航）**没有**岗位证据，抽取层不生成可勾选的行；
- 自动模式在 HTTP 只拿到频道壳时继续尝试浏览器；浏览器拿到真详情才算成功；
- 三档都没有证据时返回 ``job_evidence=False`` 的页面，抽取结果为空并给出明确提示。
"""

from __future__ import annotations

import asyncio

import httpx
from app.services.web_fetch.errors import WebFetchError
from app.services.web_fetch.extractor import NO_JOB_EVIDENCE_WARNING, extract_rows
from app.services.web_fetch.fetcher import FetchConfig, FetchedPage, JobFetcher
from app.services.web_fetch.html_utils import html_to_text
from app.services.web_fetch.job_evidence import is_channel_title, page_has_job_evidence
from app.services.web_fetch.page_intent import classify_page_intent

BYTEDANCE_URL = "https://jobs.bytedance.com/campus/position/7717644130130839861/detail"
PUBLIC_IP = "93.184.216.34"

DETAIL_HTML = """
<div class="position-detail">
  <div class="position-title">大模型项目管理实习生</div>
  <div class="position-meta">北京 · 实习 · 研发</div>
  <h2>职位描述</h2>
  <p>负责大模型方向项目的进度管理与跨团队协同，跟进需求评审、排期与交付验收。</p>
  <h2>任职要求</h2>
  <p>本科及以上学历，具备项目管理实习经验，熟悉大模型应用场景。</p>
</div>
<div class="similar-jobs">
  <a href="/campus/position/2/detail">推荐岗位一</a>
  <a href="/campus/position/3/detail">推荐岗位二</a>
  <a href="/campus/position/4/detail">推荐岗位三</a>
</div>
"""

CHANNEL_HTML = """
<html><body>
  <div class="channel-hero"><h1>校园招聘</h1></div>
  <nav><a href="/campus">首页</a><a href="/campus/social">社会招聘</a>
       <a href="/login">登录</a></nav>
</body></html>
"""


def _page(*, url: str = BYTEDANCE_URL, html: str, engine: str = "browser") -> FetchedPage:
    page = FetchedPage(
        url=url,
        status_code=200,
        content_type="text/html",
        text=html_to_text(html),
        engine=engine,
        fetched_on="2026-12-12",
        html=html,
    )
    from dataclasses import replace

    return replace(page, job_evidence=page_has_job_evidence(page))


def _resolver(_host: str, _port: int) -> list[str]:
    return [PUBLIC_IP]


def _fetcher(*, http_html: str, browser_html: str | None, deepseek_text: str = "") -> JobFetcher:
    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, text=http_html, headers={"content-type": "text/html"})

    def browser(_db, _url, **_kwargs) -> FetchedPage:
        if browser_html is None:
            raise WebFetchError("浏览器打开页面超时")
        return _page(url=_url, html=browser_html, engine="browser")

    return JobFetcher(
        None,
        http_transport=httpx.MockTransport(handler),
        browser_fetcher=browser,
        resolver=_resolver,
        config=FetchConfig(engine="auto", min_interval=0),
        deepseek_fetcher=lambda _url, _key: deepseek_text,
        deepseek_key=lambda: "sk-test",
    )


def test_detail_suffix_wins_over_similar_job_links():
    """详情页有 3 条「相关职位」同形态链接，仍然按详情。"""
    page = _page(html=DETAIL_HTML)
    assert classify_page_intent(page) == "job_detail"


def test_real_detail_extracts_the_position_not_the_channel():
    result = asyncio.run(extract_rows(_page(html=DETAIL_HTML), intent="auto"))
    assert [row.title for row in result.rows] == ["大模型项目管理实习生"]
    assert "职位描述" not in result.rows[0].title


def test_channel_shell_is_not_job_evidence():
    page = _page(url="https://jobs.bytedance.com/campus", html=CHANNEL_HTML)
    assert page.job_evidence is False


def test_channel_shell_produces_no_importable_rows():
    page = _page(url="https://jobs.bytedance.com/campus", html=CHANNEL_HTML)
    result = asyncio.run(extract_rows(page, intent="auto"))
    assert result.rows == []
    assert result.method == "none"
    assert NO_JOB_EVIDENCE_WARNING in result.warnings


def test_auto_keeps_trying_when_http_only_reads_a_channel_shell():
    fetcher = _fetcher(http_html=CHANNEL_HTML, browser_html=DETAIL_HTML)
    page = fetcher.fetch(BYTEDANCE_URL)
    assert page.engine == "browser"
    assert page.job_evidence is True
    assert "大模型项目管理实习生" in page.text


def test_all_tiers_without_evidence_return_an_explicit_empty_result():
    fetcher = _fetcher(
        http_html=CHANNEL_HTML,
        browser_html=CHANNEL_HTML,
        deepseek_text="校园招聘\n首页\n登录",
    )
    page = fetcher.fetch(BYTEDANCE_URL)
    assert page.job_evidence is False
    result = asyncio.run(extract_rows(page, intent="auto"))
    assert result.rows == []
    assert NO_JOB_EVIDENCE_WARNING in result.warnings


def test_channel_titles_are_never_job_titles():
    assert is_channel_title("校园招聘")
    assert is_channel_title("职位列表")
    assert not is_channel_title("招聘专员")
    assert not is_channel_title("大模型项目管理实习生")


NAV_ONLY_HTML = """
<html><body>
  <nav><a href="/">Python</a><a href="/docs/">Docs</a><a href="/jobs/">Jobs</a></nav>
  <main><p>This page shows a fallback because interactive scripts did not run.</p></main>
</body></html>
"""


def test_navigation_link_with_site_name_is_not_job_evidence():
    """python.org/jobs 的实机结果：只有导航时规则会抽出「Python → /」，不能当岗位。"""
    page = _page(url="https://www.python.org/jobs/", html=NAV_ONLY_HTML)
    assert page.job_evidence is False


def test_single_nav_row_is_reported_instead_of_imported():
    html = """<html><body><div class="job-card"><a href="/">Python</a></div></body></html>"""
    page = FetchedPage(
        url="https://www.python.org/jobs/",
        status_code=200,
        content_type="text/html",
        text=html_to_text(html),
        engine="http",
        fetched_on="2026-12-13",
        html=html,
    )
    result = asyncio.run(extract_rows(page, intent="job_list"))
    assert result.rows == []
    assert NO_JOB_EVIDENCE_WARNING not in result.warnings  # 未判定整页无证据，走单行闸门
    assert result.warnings  # 明确提示，而不是静默导入
