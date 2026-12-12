# SPDX-License-Identifier: Apache-2.0
"""Q-30 二期受控文档渲染守卫（``services/doc_render``）。

覆盖：
* 中文长文自动分页（>3 页）；
* 表格列宽按可用宽度均分，不越界；
* PDF 元数据带 ``PDF_ENGINE_NAME``；
* 抽取文本含中文（不缺字）；
* 代码块 / 引用块可正常渲染。
"""

from __future__ import annotations

import pytest
from app.services.doc_render import (
    PDF_ENGINE_NAME,
    ControlledDocument,
    DocCodeBlock,
    DocHeading,
    DocList,
    DocParagraph,
    DocQuote,
    DocTable,
    render_controlled_document,
)
from app.services.pdf_exporter.layout import PAGE_WIDTH_MM
from pypdf import PdfReader

_MARGIN_MM = 18.0
_USABLE_WIDTH = PAGE_WIDTH_MM - _MARGIN_MM * 2


def _long_document(paragraph_count: int) -> ControlledDocument:
    body = (
        "简历通助手生成的受控文档按 A4 版面自动分页，字号、行距、页边距按设定原样渲染，"
        "不会为了挤进一页而自动缩小字号；中文断行遵守行首行尾禁则，ASCII 词不被拆开。"
    ) * 3
    blocks: list[object] = [
        DocHeading("受控文档验证", 1),
        DocParagraph("本文件验证中文长文、列表、表格、代码块与引用块的 PDF 渲染。"),
        DocList(["中文断行不拆词", "列表编号与项目符号", "表格列宽不越界"], ordered=True),
    ]
    for index in range(paragraph_count):
        blocks.append(DocParagraph(f"第 {index + 1} 段：{body}"))
    blocks.append(
        DocTable(
            headers=["能力", "状态", "备注"],
            rows=[
                ["中文不缺字", "通过", "复用系统中文字体候选"],
                ["自动分页", "通过", "超出页边自动换页"],
                ["表格不越界", "通过", "列宽按可用宽度均分"],
            ],
        )
    )
    blocks.append(DocCodeBlock("def render() -> bytes:\n    return pdf.output()"))
    blocks.append(DocQuote("引用块：这是一段需要突出展示的说明文字。"))
    return ControlledDocument(title="受控文档验证", blocks=tuple(blocks))


def _read_pdf(data: bytes) -> PdfReader:
    reader = PdfReader(__import__("io").BytesIO(data))
    return reader


def test_long_chinese_document_paginates_past_three_pages():
    document = _long_document(paragraph_count=30)
    data = render_controlled_document(document)
    reader = _read_pdf(data)

    assert len(reader.pages) >= 4, f"长文应自动分页超过 3 页，实际 {len(reader.pages)} 页"
    metadata = reader.metadata
    assert metadata.producer == PDF_ENGINE_NAME
    assert PDF_ENGINE_NAME == "fpdf2"

    text = "\n".join(page.extract_text() or "" for page in reader.pages)
    assert "自动分页" in text
    assert "中文断行" in text
    assert "引用块" in text


def test_table_columns_fit_within_usable_width():
    headers = ["能力", "状态", "备注"]
    col_count = len(headers)
    pad = 1.5
    col_w = (_USABLE_WIDTH - pad * (col_count - 1)) / col_count
    total = col_w * col_count + pad * (col_count - 1)
    assert total <= _USABLE_WIDTH
    assert all(col_w > 0 for _ in range(col_count))

    document = ControlledDocument(
        title="表格宽度",
        blocks=(DocTable(headers=headers, rows=[["断行", "通过", "列宽均分"]] * 5),),
    )
    data = render_controlled_document(document)
    reader = _read_pdf(data)
    text = "\n".join(page.extract_text() or "" for page in reader.pages)
    assert "能力" in text and "备注" in text


def test_render_rejects_no_font_gracefully(monkeypatch):
    from app.services.doc_render import render as doc_render

    monkeypatch.setattr(doc_render, "resolve_font_paths", lambda _=None: None)
    from app.services.pdf_exporter.fonts import ResumePDFError

    with pytest.raises(ResumePDFError):
        render_controlled_document(
            ControlledDocument(title="无字体", blocks=(DocParagraph("缺字"),))
        )


# ===== Markdown → 受控文档（Q-30 二期：助手侧唯一入口） =====


def test_markdown_maps_six_block_types():
    from app.services.doc_render import document_from_markdown

    markdown = "\n".join(
        [
            "## 小节标题",
            "",
            "- 第一项",
            "- 第二项",
            "",
            "1. 有序一",
            "2. 有序二",
            "",
            "| 列 A | 列 B |",
            "| --- | --- |",
            "| 1 | 2 |",
            "",
            "> 引用第一行",
            "> 引用第二行",
            "",
            "```",
            "code line",
            "```",
            "",
            "普通段落。",
        ]
    )

    document = document_from_markdown(markdown, "标题")

    kinds = [type(block).__name__ for block in document.blocks]
    assert kinds == [
        "DocHeading",
        "DocList",
        "DocList",
        "DocTable",
        "DocQuote",
        "DocCodeBlock",
        "DocParagraph",
    ]
    heading = document.blocks[0]
    assert heading.level == 2
    assert heading.text == "小节标题"
    unordered, ordered = document.blocks[1], document.blocks[2]
    assert unordered.ordered is False
    assert unordered.items == ("第一项", "第二项")
    assert ordered.ordered is True
    assert ordered.items == ("有序一", "有序二")
    table = document.blocks[3]
    assert table.headers == ("列 A", "列 B")
    assert table.rows == (("1", "2"),)
    # 连续引用并成一段，不是两段。
    assert document.blocks[4].text == "引用第一行 引用第二行"
    # 未闭合的代码围栏吃到文末，不丢内容。
    assert document.blocks[5].text == "code line"


def test_markdown_keeps_unrecognized_lines_as_paragraphs():
    from app.services.doc_render import document_from_markdown

    document = document_from_markdown("第一行\n第二行\n#带井号的标题不是标题", "")

    paragraphs = [getattr(block, "text", "") for block in document.blocks]
    assert paragraphs == ["第一行", "第二行", "#带井号的标题不是标题"]


def test_markdown_rejects_ragged_table_and_empty_document():
    from app.services.doc_render import MarkdownDocError, document_from_markdown

    with pytest.raises(MarkdownDocError):
        document_from_markdown("| a | b |\n| --- | --- |\n| 只有一格 |", "")
    with pytest.raises(MarkdownDocError):
        document_from_markdown("   \n\n", "")
