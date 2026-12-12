# SPDX-License-Identifier: Apache-2.0
"""Q-34：公司调研片段清洗（剥标签 / 表格置空 / Markdown 记号）。"""

from __future__ import annotations

from app.services.job import company_research_cards as cards_mod


def test_clean_drops_table_snippets():
    table = "<table><tr><td>公司名称</td><td>业务性质</td></tr></table>"
    assert cards_mod._clean(table, 240, drop_tables=True) == ""
    # ``<tr`` 单独出现同样置空（只有行、没有表壳的片段）。
    assert cards_mod._clean("<tr><td>x</td></tr>", 240, drop_tables=True) == ""
    # 非表格片段不带 ``drop_tables`` 时不置空。
    assert cards_mod._clean("<b>腾讯</b>是一家公司", 240) == "腾讯是一家公司"


def test_clean_strips_inline_html_tags():
    assert cards_mod._clean("<b>腾讯</b>是一家以互联网为基础的公司", 240) == (
        "腾讯是一家以互联网为基础的公司"
    )
    # 搜索结果标题常带 ``<em>`` 高亮，同一条清洗路径剥掉。
    assert cards_mod._clean("<em>腾讯</em>控股", 160) == "腾讯控股"


def test_clean_strips_inline_markdown_markers():
    assert cards_mod._clean("## （四）研发水平", 240) == "（四）研发水平"
    # 行内 ``##`` 同样剥掉（真实片段里标题记号夹在句子中间）。
    assert cards_mod._clean("软件开发； ## （三）研发水平 ## 1、现状", 240) == (
        "软件开发； （三）研发水平 1、现状"
    )
    assert cards_mod._clean("**粗体**文字", 240) == "粗体文字"
    assert cards_mod._clean("> 引用行", 240) == "引用行"
    # ``C#`` 这类写法不能被标题正则误伤。
    assert cards_mod._clean("精通 C# 与 Python", 240) == "精通 C# 与 Python"


def test_clean_result_has_no_residual_tag():
    cleaned = cards_mod._clean("<em>标题</em> 与 <b>加粗</b> 片段", 240)
    assert not cleaned.startswith("<") and not cleaned.endswith("<")
    assert "<" not in cleaned and ">" not in cleaned


def test_clean_truncates_after_stripping():
    # 标签在截断之后剥掉：不能留下半截标签（旧口径先截断再剥标签的回归）。
    raw = "<b>" + "公司" * 60 + "</b>"
    cleaned = cards_mod._clean(raw, 20)
    assert len(cleaned) <= 20
    assert "<" not in cleaned
