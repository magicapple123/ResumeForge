# SPDX-License-Identifier: Apache-2.0
"""详情页形态识别（CR-30 / #9）：``?jobUnionId=`` 这类查询参数、``/xxx/detail`` 路径、
站点配置 JSON 被当成岗位、无 ``<h1>`` 时的标题结构证据，以及**没有 URL 形态**的详情页
（网易互娱校招 ``/app/detail/index?id=…``）。

背景（2026-11-25 实测）：美团校招详情页 ``/web/position/detail?jobUnionId=...`` 被判成
列表页，列表分支又把站点配置接口里的 ``data.name = "招聘官网"`` 当成一条岗位，
四个字段全空但界面显示「共识别 1 条」。整组用例都用内联 fixture，不联网。

#9（2026-12-04）：网易互娱校招详情页的 URL 是 ``/app/detail/index?id=4737&projectId=102``，
既没有 ``/detail`` 后缀也没有 ``jobId`` 查询键，形态判据一律取不到；页面上的导航项
「应届生」「精英实习生」会被规则层当成岗位。真机核对见交付报告，下面的 fixture 是按
渲染后的真实 DOM **缩减**出来的结构（保留 class 名、导航项、元信息行与 JD 小标题）。
"""

from __future__ import annotations

import asyncio

from app.services.web_fetch.extractor import DETAIL_ONLY_WARNING, extract_rows
from app.services.web_fetch.fetcher import FetchedPage
from app.services.web_fetch.html_utils import html_to_text
from app.services.web_fetch.page_intent import classify_page_intent

#: 真实站点的形态：路径结束于 /detail，岗位 id 在查询参数 jobUnionId 里。
DETAIL_URL = (
    "https://zhaopin.meituan.com/web/position/detail?jobUnionId=4921909221&highlightType=campus"
)

#: 无 <h1>（真实页 h1 数量为 0），岗位名只在 ``.postion_name .title`` 里。
DETAIL_HTML = """
<div class="header"><a href="/web/home">招聘官网</a></div>
<nav>首页 LongCat人才招聘 北斗计划 社会招聘 校园招聘 登录</nav>
<div class="positin_detail_wrapper_content">
  <div class="position_detail_sticky">
    <div class="postion_name"><span class="title">AI产品实习生</span>
      <span class="tag green">实习-日常实习</span></div>
    <div class="split_line_box">
      <div><span>更新时间：2026/11/25</span></div>
      <div><span>工作地点：北京市</span></div>
      <div><span>部门：核心本地商业-基础研发平台</span></div>
    </div>
  </div>
  <h2>岗位职责</h2>
  <p>参与 AI 产品从 0 到 1 探索，挖掘通用 Agent 在生活、办公、娱乐等场景的需求，
     持续跟进前沿创新产品，快速做原型验证并推动落地。</p>
  <h2>任职要求</h2>
  <p>对 AGI 有强烈热情，具备产品判断力，能够独立完成需求分析与原型设计。</p>
</div>
"""

#: 站点配置接口：``name`` + ``url`` 让 _looks_like_job_item 误判成岗位。
SITE_CONFIG = {
    "status": 1,
    "message": "success",
    "data": {
        "id": "1",
        "name": "招聘官网",
        "url": "https://zhaopin.meituan.com/web/home",
        "imgUrl": "//s3plus.meituan.net/zhaopin/bg/social.png",
        "globalConfig": {"email": ""},
        "sectionTypes": [{"id": "168", "sectionName": "LongCat 大模型人才校招", "sections": []}],
    },
}


def _page(*, url: str = DETAIL_URL, html: str = DETAIL_HTML, payloads=None) -> FetchedPage:
    return FetchedPage(
        url=url,
        status_code=200,
        content_type="text/html",
        text=html_to_text(html),
        engine="browser",
        fetched_on="2026-11-25",
        html=html,
        json_payloads=list(payloads or []),
    )


def test_detail_path_without_id_is_recognized_as_detail():
    """``/web/position/detail`` + ``jobUnionId``：以前 shape 为空 → 直接判列表。"""
    assert classify_page_intent(_page()) == "job_detail"


def test_job_union_id_query_is_a_detail_shape():
    """没有 /detail 后缀、只有 jobUnionId 时，也要按「详情形态」走结构判断。"""
    url = "https://jobs.example.com/campus/position?jobUnionId=10086"
    assert classify_page_intent(_page(url=url)) == "job_detail"


def test_site_config_payload_is_not_imported_as_a_job():
    """站点配置对象不能变成「招聘官网」这条岗位。"""
    result = asyncio.run(extract_rows(_page(payloads=[SITE_CONFIG]), intent="auto"))
    titles = [row.title for row in result.rows]
    assert "招聘官网" not in titles
    assert titles[:1] == ["AI产品实习生"]


def test_detail_title_uses_structural_evidence_when_page_has_no_h1():
    """没有 h1 时，标题取「元信息之前最近的标题元素」，不取导航第一项。"""
    result = asyncio.run(extract_rows(_page(), intent="auto"))
    assert len(result.rows) == 1
    row = result.rows[0]
    assert row.title == "AI产品实习生"
    assert row.data["location"] == "北京市"
    assert row.data["posted_at"] == "2026-11-25"


def test_single_row_without_any_evidence_is_reported_instead_of_imported():
    """只有一行、无详情链接、四个字段全空：判「没识别到」，不给假行。"""
    page = _page(
        url="https://jobs.example.com/campus/position",
        html="<main>Welcome</main>",
        payloads=[{"data": [{"jobTitle": "招聘官网", "jobUrl": "/web/home"}]}],
    )
    result = asyncio.run(extract_rows(page, intent="job_list"))
    assert result.rows == []
    assert DETAIL_ONLY_WARNING in result.warnings
    assert result.method == "none"


# ===== #9：没有 URL 形态的岗位详情（网易互娱校招）=====

NETEASE_URL = "https://campus.game.163.com/app/detail/index?id=4737&projectId=102"

#: 渲染后真实 DOM 的缩减版：导航项（应届生/精英实习生）、详情主体
#: （``pc-position-detail-mf`` → ``position-title`` → ``u-job-details``）与页脚都保留，
#: 正文段落缩到两三句（真实页更长，与摘要无关的细节已删）。
NETEASE_HTML = """
<header class="p-layout-header"><a class="logo" href="/">网易互娱校招官网</a>
  <ul class="ant-menu p-nav">
    <li class="ant-menu-item"><span>首页</span></li>
    <li class="ant-menu-item"><span>应届生</span></li>
    <li class="ant-menu-item"><span>精英实习生</span></li>
    <li class="ant-menu-item"><span>招聘动态</span></li>
    <li class="ant-menu-item"><span>培训发展</span></li>
    <li class="ant-menu-item"><span>关于互娱</span></li>
  </ul>
  <button class="login-btn"><span>登 录</span></button>
</header>
<main><div class="mf-container pc-position-detail-mf"><div class="p-position-detail">
  <div class="position-header hy-position-header"><div class="position-header-content">
    <div class="position-header-left">
      <div class="position-title"><span>游戏引擎研发工程师</span>
        <span class="ant-tag">图形引擎</span><span class="ant-tag">前沿技术攻坚</span></div>
      <div class="position-meta"><span>网易互娱2027届校园招聘</span>
        <span class="position-meta-divider">|</span><span>杭州、上海、广州</span>
        <span class="position-meta-divider">|</span><span>游戏程序</span>
        <span class="position-meta-divider">|</span><span>2026-07-20</span></div>
    </div>
  </div></div>
  <div class="u-job-details container"><div class="u-job-details">
    <div class="title">岗位描述</div>
    <div class="desc">网易互娱持续在不同领域推出爆款游戏，已创造一系列旗舰IP与热门产品。
加入网易游戏互娱，你将参与自研3D游戏引擎的底层研发——从渲染管线到物理模拟，从动画系统到全局光照。
您可以：
- 参与游戏引擎核心研发，包括但不限于图形模块、物理模拟、引擎工具链、性能优化等；
- 负责引擎性能优化，针对线程调度、内存管理、编译系统深度调优。</div>
    <div class="title">岗位要求</div>
    <div class="desc">我们希望您具备以下条件：
- 计算机、软件、数字媒体、数学、物理等相关专业；
- 精通C/C++编程语言及其思想，扎实的计算机基础知识；
具备以下条件为加分项：
- 熟悉或精通计算机图形学。</div>
    <div class="title">工作地点</div><div class="desc">杭州、上海、广州</div>
    <div class="m-job-detail-footer">
      <button class="m-position-delivery"><span>投递简历</span></button>
      <button class="m-collect-btn"><span>收藏</span></button></div>
  </div>
  <div class="u-job-qrcode"><div class="u-qrcode-text">扫码分享职位</div></div>
</div></div></div></main>
<footer class="p-layout-footer">
  <div>关于我们 关于网易 关于网易游戏学堂 相关网站</div>
  <div>隐私政策 © 1997-2026 网易公司版权所有 | 浙ICP备17006647号-2</div>
</footer>
"""


def _netease_page(html: str = NETEASE_HTML) -> FetchedPage:
    return FetchedPage(
        url=NETEASE_URL,
        status_code=200,
        content_type="text/html",
        text=html_to_text(html),
        engine="browser",
        fetched_on="2026-12-04",
        html=html,
    )


def test_detail_url_without_detail_shape_is_recognized_by_page_structure():
    """URL 只有 ``?id=``/``projectId=``：形态判据取不到，靠页面上的详情主体认出来。"""
    assert classify_page_intent(_netease_page()) == "job_detail"


def test_page_with_id_query_but_no_detail_subject_stays_a_list():
    """**不能**因为 URL 带 ``?id=`` 就把任意页面当岗位（#9 的硬约束）。"""
    page = _page(url="https://jobs.example.com/search?id=1024", html="<main>欢迎</main>")
    assert classify_page_intent(page) == "job_list"


def test_detail_container_without_title_element_is_not_a_job():
    """只有详情容器与少量正文、没有岗位标题元素：不能当岗位（元信息不能替代标题证据）。"""
    html = (
        "<main><div class='position-detail'>"
        "<div class='desc'>岗位职责：负责引擎模块开发。</div></div></main>"
    )
    page = _page(url="https://jobs.example.com/app/detail/index?id=1", html=html)
    assert classify_page_intent(page) == "job_list"


def test_netease_detail_yields_exactly_one_real_job():
    """自动识别：恰好一条「游戏引擎研发工程师」，两个导航项都不能成为候选。"""
    result = asyncio.run(extract_rows(_netease_page(), intent="auto"))
    assert len(result.rows) == 1
    titles = [row.title for row in result.rows]
    assert titles == ["游戏引擎研发工程师"]
    assert "应届生" not in titles
    assert "精英实习生" not in titles
    row = result.rows[0]
    assert row.data["location"] == "杭州、上海、广州"
    assert row.data["posted_at"] == "2026-07-20"
    assert "渲染管线" in row.data["description"]
    assert "C/C++" in row.data["requirements"]
    assert row.data["source_url"] == NETEASE_URL


def test_netease_detail_body_excludes_footer_and_share_controls():
    """主体容器之外的东西（页脚链接、扫码分享、投递按钮）不能进正文。"""
    row = asyncio.run(extract_rows(_netease_page(), intent="job_detail")).rows[0]
    for noise in ("隐私政策", "ICP备", "扫码分享职位", "投递简历", "收藏", "关于网易"):
        assert noise not in row.data.get("additional_info", "")
        assert noise not in row.data.get("description", "")


def test_jd_section_heading_is_never_used_as_job_title():
    """强制按详情抓取时，``class="title"`` 的「岗位要求」不能变成岗位名。"""
    html = (
        "<main><div class='job-details'>"
        "<div class='title'>岗位描述</div><div class='desc'>负责引擎模块开发与性能优化。</div>"
        "<div class='title'>岗位要求</div><div class='desc'>熟悉 C++ 与图形学基础。</div>"
        "</div><p>工作地点：杭州</p></main>"
    )
    page = _page(url="https://campus.example.com/app/detail/index?id=1", html=html)
    row = asyncio.run(extract_rows(page, intent="job_detail")).rows[0]
    assert row.title not in {"岗位描述", "岗位要求", "工作地点"}


def test_list_page_with_id_cards_still_lists_every_job():
    """真列表页（每条卡片指向 ``?id=`` 详情）继续抽出多条岗位。"""
    cards = "".join(
        f"<div class='job-card'><a href='/app/detail/index?id={i}'>{name}</a>"
        "<span>杭州</span></div>"
        for i, name in enumerate(("引擎研发工程师", "图形算法工程师", "工具链开发工程师"))
    )
    page = _page(url="https://campus.game.163.com/app/index", html=f"<main>{cards}</main>")
    assert classify_page_intent(page) == "job_list"
    result = asyncio.run(extract_rows(page, intent="auto"))
    assert len(result.rows) == 3
    assert {row.title for row in result.rows} == {
        "引擎研发工程师",
        "图形算法工程师",
        "工具链开发工程师",
    }
