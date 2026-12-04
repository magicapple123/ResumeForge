# SPDX-License-Identifier: Apache-2.0
"""原文摘要取本岗位正文（#10）：可回查、无噪声、缺失时给清晰空值。

背景（2026-12-04 实测）：微信公众号招聘文章
``https://mp.weixin.qq.com/s/U-JpPrQNPFaEn60ck5gShw`` 的摘要混进了作者栏、公众号阅读控件与
日期地点行——「上海星瀚律师事务所×何者科技：招聘…| 星瀚招聘 星瀚微法苑 2026年11月25日 08:00
上海 在小说阅读器读本章 去阅读…」。原因是没有行级摘要时 ``row.py`` 直接截整页开头。

下面的 fixture 按该文章**渲染后真实结构缩减**（保留 ``h1#activity-name``、作者栏、阅读控件、
``#js_content`` 里的方括号小标题与正文、文末二维码控件），正文句子有删减；不联网。
"""

from __future__ import annotations

import asyncio
import re

from app.services.web_fetch.extractor import extract_rows
from app.services.web_fetch.fetcher import FetchedPage
from app.services.web_fetch.html_utils import html_to_text
from app.services.web_fetch.row import ExtractedRow
from app.services.web_fetch.summary import SUMMARY_FILLED, SUMMARY_MISSING

WX_URL = "https://mp.weixin.qq.com/s/U-JpPrQNPFaEn60ck5gShw?scene=1&click_id=903350710"

#: 渲染后的真实结构缩减版：作者栏、公众号阅读控件、正文方括号段落、文末二维码控件都在。
WX_HTML = """
<div id="js_article">
  <h1 id="activity-name">上海星瀚律师事务所×何者科技：招聘 AI 全栈开发工程师（应届生／实习生）｜星瀚招聘</h1>
  <div id="meta_content"><span id="js_author_name">星瀚</span>
    <a id="js_name">星瀚微法苑</a>
    <em id="publish_time">2026年11月25日 08:00</em><em class="js_location">上海</em></div>
  <div class="rich_media_tool"><span>在小说阅读器读本章</span><span>去阅读</span>
    <span>在公众号小说中沉浸阅读</span></div>
  <div id="js_content">
    <p>岗位：AI 全栈开发工程师</p>
    <p>（应届生／实习生）</p>
    <p>招聘人数：1～2 人</p>
    <p>方向：AI 应用开发、Web 全栈开发</p>
    <p>工作地点：上海</p>
    <p>【关于岗位】</p>
    <p>我们专注于 AI 在法律服务和企业办公场景中的实际应用，开发面向真实用户的智能工具与业务系统，
       涵盖智能助手、文档处理、知识管理、流程自动化及协同办公等方向。</p>
    <p>【你将参与的工作】</p>
    <p>1.参与 Web 应用的前后端开发，包括页面交互、后端接口、数据库设计与接口联调。</p>
    <p>2.将大模型能力融入具体业务，实现信息抽取、文档生成、智能问答、任务处理等功能。</p>
    <p>【我们希望你具备】</p>
    <p>1.具备 Web 全栈开发能力，理解前后端架构，能够完成从页面交互、接口开发到数据存储的完整功能。</p>
    <p>2.熟练掌握 HTML、CSS 和 JavaScript，了解 TypeScript；使用过 React、Vue 等至少一种前端框架。</p>
    <p>【投递方式】</p>
    <p>同时发送简历至以下两个邮箱。</p>
  </div>
  <div id="js_pc_qr_code"><p>微信扫一扫</p><p>关注该公众号</p></div>
</div>
"""

#: 公众号文章里不该出现在摘要中的文案（阅读控件、作者栏、日期地点行、文末控件）。
WX_NOISE = (
    "在小说阅读器读本章",
    "去阅读",
    "在公众号小说中沉浸阅读",
    "星瀚微法苑",
    "2026年11月25日",
    "微信扫一扫",
    "关注该公众号",
)


def _page(html: str, *, url: str = WX_URL) -> FetchedPage:
    return FetchedPage(
        url=url,
        status_code=200,
        content_type="text/html",
        text=html_to_text(html),
        engine="browser",
        fetched_on="2026-12-04",
        html=html,
    )


def _squash(text: str) -> str:
    return re.sub(r"\s+", "", text or "")


def test_article_summary_is_taken_from_job_body_instead_of_page_head():
    """摘要取岗位正文（【关于岗位】之后的正文），不是页面开头。"""
    row = asyncio.run(extract_rows(_page(WX_HTML), intent="job_detail")).rows[0]
    assert row.summary.startswith("我们专注于 AI 在法律服务")
    assert row.summary_state == SUMMARY_FILLED
    assert row.summary_source == "detail_body"
    assert row.summary_url == WX_URL
    assert "【关于岗位】" not in row.summary


def test_article_summary_excludes_author_bar_reading_controls_and_dates():
    """作者栏、公众号阅读控件、日期地点行、文末二维码控件都不进摘要。"""
    row = asyncio.run(extract_rows(_page(WX_HTML), intent="job_detail")).rows[0]
    for noise in WX_NOISE:
        assert noise not in row.summary
        assert noise not in row.summary_excerpt


def test_summary_is_traceable_to_the_full_excerpt_on_the_page():
    """摘要必须能回查：完整片段比摘要长，每一行都能在页面文本里原样找到。"""
    page = _page(WX_HTML)
    row = asyncio.run(extract_rows(page, intent="job_detail")).rows[0]
    assert len(row.summary_excerpt) > len(row.summary)
    assert all(_squash(line) in _squash(page.text) for line in row.summary_excerpt.splitlines())
    assert _squash(row.summary) in _squash(row.summary_excerpt)
    assert len(row.summary) <= 120


def test_missing_job_body_returns_empty_summary_with_explicit_state():
    """没有正文证据时给清晰空值（前端据此显示「未找到岗位正文」），不拿整页开头填充。"""
    html = "<html><body><h1>某岗位</h1><p>工作地点：北京</p><p>登录 注册 分享</p></body></html>"
    row = asyncio.run(
        extract_rows(_page(html, url="https://jobs.example.com/position/1"), intent="job_detail")
    ).rows[0]
    assert row.summary == ""
    assert row.summary_excerpt == ""
    assert row.summary_source == ""
    assert row.summary_state == SUMMARY_MISSING


def test_list_card_summary_drops_share_and_collect_controls():
    """列表岗位卡的摘要同样剔除「收藏/扫码分享职位」这类控件，并标出来源是岗位卡。"""
    cards = (
        "<div class='job-list'>"
        "<div class='job-card'><a href='/campus/position/1'>Java 后端开发工程师</a>"
        "<span>北京</span><span>25-40K</span><span>收藏</span>"
        "<span>扫码分享职位</span></div>"
        "<div class='job-card'><a href='/campus/position/2'>前端开发工程师</a>"
        "<span>上海</span><span>20-35K</span></div>"
        "</div>"
    )
    page = _page(f"<html><body>{cards}</body></html>", url="https://jobs.example.com/campus")
    row = asyncio.run(extract_rows(page, intent="job_list")).rows[0]
    assert row.summary
    assert "收藏" not in row.summary
    assert "扫码分享职位" not in row.summary
    assert row.summary_source == "list_card"
    assert row.summary_state == SUMMARY_FILLED


def test_row_with_body_but_no_card_summary_uses_body():
    """行上已有正文、却没有卡片摘要时，摘要必须取正文（微信文章实测形态）。

    公众号文章这类「列表页」只抽出一条内容，规则/模型把【关于岗位】段落抽进 description，
    但给不出卡片摘要。若只在补详情时才重算摘要，预览里就会出现「有正文却显示未找到岗位
    正文」——本用例固定这条路径（回归 #10）。
    """
    row = ExtractedRow.build(
        {
            "title": "AI 全栈开发工程师",
            "description": (
                "【关于岗位】我们专注于 AI 在法律服务和企业办公场景中的实际应用，开发面向"
                "真实用户的智能工具与业务系统，涵盖智能助手、文档处理、知识管理、流程自动化"
                "及协同办公等方向。"
            ),
            "requirements": "【我们希望你具备】具备 Web 全栈开发能力，理解前后端架构。",
        },
        page_url=WX_URL,
        page_text="",
        fetched_on="2026-12-04",
    )
    assert row.summary
    assert row.summary_source == "detail_body"
    assert row.summary_state == SUMMARY_FILLED
    assert row.summary_excerpt
    assert "关于岗位" in row.summary_excerpt
