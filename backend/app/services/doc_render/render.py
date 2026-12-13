# SPDX-License-Identifier: Apache-2.0
"""受控文档 → PDF（Q-30 二期）。

复用 ``pdf_exporter`` 的既有能力，不在此另写第二套排版引擎：

* 字体候选：``pdf_exporter.fonts.resolve_font_paths``（系统字体候选表 + 内置字体兜底）；
* 字体注册：``pdf_exporter.render._register_fonts``；
* 断行：``pdf_exporter.line_break.break_lines``（中文禁则 + ASCII 词不拆）；
* 页面：``pdf_exporter.layout.PAGE_WIDTH_MM / PAGE_HEIGHT_MM``（A4）。

受控块类型见 :mod:`model`。本模块不引入浏览器内核，不把字体文件打进发行包。
"""

from __future__ import annotations

from collections.abc import Callable

from fpdf import FPDF

from ..pdf_exporter.fonts import FONT_FAMILY, resolve_font_paths
from ..pdf_exporter.layout import PAGE_HEIGHT_MM, PAGE_WIDTH_MM
from ..pdf_exporter.line_break import break_lines
from ..pdf_exporter.render import _register_fonts
from .model import (
    ControlledDocument,
    DocCodeBlock,
    DocHeading,
    DocList,
    DocParagraph,
    DocQuote,
    DocTable,
)

#: 与简历 PDF 同一份引擎标识；写进 PDF 元数据（Producer）。
PDF_ENGINE_NAME = "fpdf2"

_MARGIN_MM = 18.0
_BODY_SIZE_PT = 10.0
_LINE_H_MM = 5.0
_CODE_SIZE_PT = 8.5
_CODE_LINE_H_MM = 4.5
_TABLE_SIZE_PT = 9.0
_TABLE_LINE_H_MM = 4.3
_PAD_MM = 1.5
_TABLE_BORDER = 1

_BODY_COLOR = (31, 41, 55)
_MUTED_COLOR = (107, 114, 128)
_HEADING_COLOR = (17, 24, 39)


def _width_of(pdf: FPDF) -> Callable[[str], float]:
    def measure(char: str) -> float:
        return pdf.get_string_width(char)

    return measure


def _draw_wrapped(
    pdf: FPDF,
    text: str,
    width: float,
    size: float,
    line_h: float,
    *,
    bold: bool = False,
    color: tuple[int, int, int] | None = None,
    indent: float = 0.0,
) -> None:
    """按断行原语把一段文本折行画出，可用宽度内不越界。"""
    style = "B" if bold else ""
    pdf.set_font(FONT_FAMILY, style, size)
    if color is not None:
        pdf.set_text_color(*color)
    x = pdf.l_margin + indent
    pdf.set_x(x)
    lines = break_lines(text, max(0.0, width - indent), _width_of(pdf))
    for line in lines:
        pdf.set_x(x)
        pdf.cell(0, line_h, line, new_x="LMARGIN", new_y="NEXT")
    pdf.set_text_color(*_BODY_COLOR)


def _draw_heading(pdf: FPDF, block: DocHeading, usable_width: float) -> None:
    level = max(1, min(6, block.level))
    size = {1: 16.0, 2: 13.0, 3: 11.0}.get(level, 10.0)
    pdf.ln(1.0)
    _draw_wrapped(
        pdf,
        block.text,
        usable_width,
        size,
        line_h=6.0,
        bold=True,
        color=_HEADING_COLOR,
    )
    pdf.ln(1.0)


def _draw_paragraph(pdf: FPDF, block: DocParagraph, usable_width: float) -> None:
    _draw_wrapped(pdf, block.text, usable_width, _BODY_SIZE_PT, _LINE_H_MM, color=_BODY_COLOR)
    pdf.ln(1.5)


def _draw_list(pdf: FPDF, block: DocList, usable_width: float) -> None:
    indent = 6.0
    body_width = usable_width - indent
    for index, item in enumerate(block.items):
        marker = f"{index + 1}." if block.ordered else "•"
        pdf.set_font(FONT_FAMILY, "", _BODY_SIZE_PT)
        pdf.set_text_color(*_BODY_COLOR)
        pdf.set_x(pdf.l_margin)
        pdf.cell(indent, _LINE_H_MM, marker, new_x="RIGHT", new_y="TOP")
        lines = break_lines(item, body_width, _width_of(pdf))
        for _line_index, line in enumerate(lines):
            pdf.set_x(pdf.l_margin + indent)
            pdf.cell(0, _LINE_H_MM, line, new_x="LMARGIN", new_y="NEXT")
    pdf.ln(1.5)


def _draw_quote(pdf: FPDF, block: DocQuote, usable_width: float) -> None:
    indent = 6.0
    _draw_wrapped(
        pdf,
        block.text,
        usable_width - indent,
        9.0,
        line_h=4.6,
        color=_MUTED_COLOR,
        indent=indent,
    )
    pdf.ln(1.5)


def _draw_code_block(pdf: FPDF, block: DocCodeBlock, usable_width: float) -> None:
    pdf.set_font(FONT_FAMILY, "", _CODE_SIZE_PT)
    pdf.set_text_color(*_BODY_COLOR)
    for raw_line in block.text.split("\n"):
        line = raw_line if raw_line else " "
        pdf.set_x(pdf.l_margin)
        pdf.cell(0, _CODE_LINE_H_MM, line, new_x="LMARGIN", new_y="NEXT")
    pdf.ln(1.5)


def _draw_table(pdf: FPDF, block: DocTable, usable_width: float) -> None:
    headers = block.headers
    if not headers:
        return
    col_count = len(headers)
    col_w = (usable_width - _PAD_MM * (col_count - 1)) / col_count
    col_widths = [col_w] * col_count

    def cell_lines(text: str, width: float) -> list[str]:
        return break_lines(text, width - _PAD_MM, _width_of(pdf))

    rows: tuple[tuple[str, ...], ...] = (headers, *block.rows)
    for row_index, row in enumerate(rows):
        if len(row) < col_count:
            row = (*row, *("",) * (col_count - len(row)))
        wrapped = [cell_lines(str(row[col]), col_widths[col]) for col in range(col_count)]
        row_h = max(len(w) for w in wrapped) * _TABLE_LINE_H_MM + 2 * _PAD_MM
        if pdf.get_y() + row_h > PAGE_HEIGHT_MM - _MARGIN_MM:
            pdf.add_page()
        y = pdf.get_y()
        x = pdf.l_margin
        is_header = row_index == 0
        for col in range(col_count):
            pdf.set_xy(x, y)
            pdf.set_font(FONT_FAMILY, "B" if is_header else "", _TABLE_SIZE_PT)
            pdf.set_text_color(*_BODY_COLOR)
            pdf.multi_cell(
                col_widths[col],
                _TABLE_LINE_H_MM,
                "\n".join(wrapped[col]),
                border=_TABLE_BORDER,
                new_x="RIGHT",
                new_y="TOP",
                align="L",
            )
            x += col_widths[col]
        pdf.set_y(y + row_h)
    pdf.ln(1.5)


def render_controlled_document(doc: ControlledDocument) -> bytes:
    """把受控文档渲染成 PDF 字节；字体缺失时抛可读异常（同简历导出口径）。"""
    fonts = resolve_font_paths(None)
    if fonts is None:
        from ..pdf_exporter.fonts import ResumePDFError

        raise ResumePDFError("未找到可用的中文字体，无法生成 PDF")
    regular, bold = fonts

    pdf = FPDF(format="A4", unit="mm")
    pdf.set_margins(_MARGIN_MM, _MARGIN_MM, _MARGIN_MM)
    pdf.set_auto_page_break(auto=True, margin=_MARGIN_MM)
    _register_fonts(pdf, regular, bold)
    pdf.add_page()

    pdf.set_title(doc.title or "受控文档")
    pdf.set_creator("ResumeForge")
    pdf.set_producer(PDF_ENGINE_NAME)

    usable_width = PAGE_WIDTH_MM - _MARGIN_MM * 2
    if doc.title:
        pdf.ln(2.0)
        _draw_wrapped(
            pdf, doc.title, usable_width, 18.0, line_h=7.0, bold=True, color=_HEADING_COLOR
        )
        pdf.ln(2.0)

    for block in doc.blocks:
        if isinstance(block, DocHeading):
            _draw_heading(pdf, block, usable_width)
        elif isinstance(block, DocParagraph):
            _draw_paragraph(pdf, block, usable_width)
        elif isinstance(block, DocList):
            _draw_list(pdf, block, usable_width)
        elif isinstance(block, DocTable):
            _draw_table(pdf, block, usable_width)
        elif isinstance(block, DocCodeBlock):
            _draw_code_block(pdf, block, usable_width)
        elif isinstance(block, DocQuote):
            _draw_quote(pdf, block, usable_width)

    return bytes(pdf.output())


__all__ = ["PDF_ENGINE_NAME", "render_controlled_document"]
