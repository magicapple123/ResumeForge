# SPDX-License-Identifier: Apache-2.0
"""ISSUE-011：页眉字段级样式路径的 PDF 几何回归。

三件事必须同时成立（都是用户截图里"排版完全乱了"的直接原因）：

1. 联系方式以**字段组**为最小装行单元——字段内（标签/冒号/值/URL）不拆行，
   超宽字段独占一行原样溢出，`contact_breaks` 切好的行绝不合并；
2. `_draw_lines` 结束后光标推进到绘制底边（跨页时是最终页的最终 y），页眉
   `header_bottom` / 底线 / 正文起点不会再停在最后一行联系方式的**行顶**；
3. 页眉底线落在全部联系方式下方、不穿过联系方式或首个板块标题；有页眉底色块
   （modern）时色块底边与文字实际底边一致。
"""

from __future__ import annotations

import io
import re

import pytest
from app.schemas.resume_document_plan import Inline
from app.services.pdf_exporter import (
    _resolve_font_paths,
    _ResumePDF,
    build_resume_pdf,
    resolve_layout,
)
from app.services.pdf_exporter.document_fields import _draw_lines, _glyphs
from app.services.pdf_exporter.header import draw_header
from app.services.resume.document_plan import build_document_plan
from app.services.resume.resume_contact import PDF_SEPARATOR, contact_field_texts
from app.services.resume.resume_style import resolve_style
from pypdf import PdfReader
from test_pdf_exporter import _pdf_with_font, _text_runs, needs_font

ARRIVAL_ID = "hd_custom01"
ARRIVAL_PATH = f"header.{ARRIVAL_ID}"
ARRIVAL_FIELD = "到岗时间：2027年7月可到岗"
ORDER_ID = "hd_city0001"
CITY_LONG_ID = "hd_expect01"


def _document(*, with_overflow_fields: bool = True) -> dict:
    items = [
        {
            "kind": "field",
            "id": "hd_name0001",
            "key": "name",
            "value": "张三",
            "placement": "name",
            "label_mode": "hide",
        },
        {
            "kind": "field",
            "id": "hd_intent01",
            "key": "job_intent",
            "value": "后端开发工程师",
            "placement": "subtitle",
            "label_mode": "show",
        },
        {
            "kind": "field",
            "id": "hd_phone001",
            "key": "phone",
            "value": "13800000000",
            "placement": "contact",
            "label_mode": "auto",
        },
        {
            "kind": "field",
            "id": "hd_email001",
            "key": "email",
            "value": "zhangsan@example.com",
            "placement": "contact",
            "label_mode": "auto",
        },
        {
            "kind": "field",
            "id": ORDER_ID,
            "key": "city",
            "value": "上海",
            "placement": "contact",
            "label_mode": "auto",
        },
        {
            "kind": "field",
            "id": "hd_github01",
            "key": "github",
            "label": "GitHub",
            "value": "https://github.com/example-organization",
            "placement": "contact",
            "label_mode": "auto",
        },
        {
            "kind": "field",
            "id": "hd_site0001",
            "key": "personal_website",
            "label": "个人主页",
            "value": "https://zhangsan.example.com/portfolio",
            "placement": "contact",
            "label_mode": "auto",
        },
        {
            "kind": "field",
            "id": ARRIVAL_ID,
            "key": "custom_arrival",
            "label": "到岗时间",
            "value": "2027年7月可到岗",
            "placement": "contact",
            "label_mode": "auto",
        },
    ]
    if with_overflow_fields:
        items.append(
            {
                "kind": "field",
                "id": CITY_LONG_ID,
                "key": "custom_expect_city",
                "label": "期望城市",
                "value": "北京 / 上海 / 深圳 / 杭州 / 广州",
                "placement": "contact",
                "label_mode": "auto",
            }
        )
    return {
        "version": 2,
        "language": "zh-CN",
        "header": {"items": items, "contact_breaks": ["github"]},
        "sections": [
            {
                "key": "summary",
                "title": "个人总结",
                "kind": "text",
                "entries": [
                    {
                        "id": "ob_summary001",
                        "items": [
                            {"kind": "text", "id": "pt_sum00000001", "text": "个人总结正文。"}
                        ],
                    }
                ],
            }
        ],
    }


def _config(**extra) -> dict:
    """只给「到岗时间」字段值设字段级样式（1.18× / 加粗 / #000000），与实机截图同参。"""
    return {
        "object_roles": {
            "version": 1,
            f"{ARRIVAL_PATH}:meta": {"font_scale": 1.18, "bold": True, "color": "#000000"},
        },
        **extra,
    }


def _style_query(template: str, format_config: dict):
    style = resolve_style(template=template, format_config=format_config)
    return lambda role, object_id=None, **kwargs: style.effective(role, object_id=object_id)


def _visual_lines(runs: list[tuple[float, float, float, str]], tol: float = 2.0) -> list[str]:
    """把文字块按基线聚类成视觉行（不同字号/字重会让同一行的基线差 0.x pt）。"""
    rows: list[list[tuple[float, float, float, str]]] = []
    for run in sorted(runs, key=lambda item: -item[1]):
        if rows and abs(rows[-1][0][1] - run[1]) <= tol:
            rows[-1].append(run)
        else:
            rows.append([run])
    return ["".join(text for _x, _y, _size, text in sorted(row)) for row in rows]


def _online_header_rule(content: bytes, page) -> float | None:
    """页眉横线（横向线段、宽度 > 100pt）的 y（pt）。"""
    rules: list[float] = []
    for match in re.finditer(
        rb"([\d.]+) ([\d.]+) m ([\d.]+) ([\d.]+) l", page.get_contents().get_data()
    ):
        x1, y1, x2, y2 = (float(value) for value in match.groups())
        if abs(y1 - y2) < 0.01 and abs(x2 - x1) > 100:
            rules.append(y1)
    return max(rules) if rules else None


def _row_has_field(row: str, field: str) -> bool:
    """视觉行里是否完整包含一个字段（用字段间四空格分隔符划边界，避免「上海」命中「北京 / 上海」）。"""
    sep = PDF_SEPARATOR
    return (
        row == field
        or row.startswith(field + sep)
        or row.endswith(sep + field)
        or sep + field + sep in row
    )


def _baseline_for(runs, needle: str) -> float:
    return max(y for _x, y, _size, text in runs if needle in text)


def _pdf_for_template(template: str) -> _ResumePDF:
    regular, bold = _resolve_font_paths()
    layout = resolve_layout(template=template, base_px=14.0, format_config=None)
    pdf = _ResumePDF((15, 118, 110), layout)
    pdf.add_font("resume-cjk", "", regular)
    pdf.add_font("resume-cjk", "B", bold)
    pdf.add_page()
    return pdf


@needs_font
def test_fields_are_never_split_across_lines_and_wrap_between_fields():
    """真实 PDF：每个联系方式字段的完整文本都落在同一条视觉行；跨字段确实换行。"""
    result = build_resume_pdf(_document(), page_limit=2, format_config=_config())
    runs = _text_runs(result.content)
    lines = _visual_lines(runs)
    plan = build_document_plan(_document()).header
    fields = [text for line in plan.contact_lines for text in contact_field_texts(line)]
    assert len(fields) >= 7
    for field in fields:
        hits = [line for line in lines if _row_has_field(line, field)]
        assert len(hits) == 1, f"字段 {field!r} 必须完整落在同一行：{lines}"

    # 有 planner 行内的多个字段因宽度被拆到 ≥2 条视觉行（字段之间贪心装行真的发生）。
    wrapped_planner_line = False
    for planner_line in plan.contact_lines:
        texts = contact_field_texts(planner_line)
        row_indexes = {
            index
            for index, line in enumerate(lines)
            for text in texts
            if _row_has_field(line, text)
        }
        if len(row_indexes) >= 2:
            wrapped_planner_line = True
            # 同一行能放下多个字段时仍先装在一起（不是一字段一行）。
            assert any(
                sum(1 for text in texts if _row_has_field(lines[index], text)) >= 2
                for index in row_indexes
            ), lines
    assert wrapped_planner_line, lines
    # 每条联系方式视觉行都至少承载一个完整字段（不会出现只剩半个字段的碎行）。
    contact_rows = [line for line in lines if any(_row_has_field(line, field) for field in fields)]
    for row in contact_rows:
        assert any(_row_has_field(row, field) for field in fields), row


@needs_font
def test_long_field_overflows_alone_with_full_text_present():
    """超长单字段（超长 URL）独占一行并原样溢出，全文不丢字、不把相邻字段粘上来。"""
    document = _document(with_overflow_fields=False)
    long_url = "https://github.com/example-organization/resumeforge-super-long-repository-name"
    for item in document["header"]["items"]:
        if item["id"] == "hd_site0001":
            item["value"] = long_url
    # 只保留 github + website 同处 planner 第二行（contact_breaks=github）。
    keep = {"hd_name0001", "hd_github01", "hd_site0001"}
    document["header"]["items"] = [
        item for item in document["header"]["items"] if item["id"] in keep
    ]
    result = build_resume_pdf(
        document,
        page_limit=2,
        format_config={
            "object_roles": {
                "version": 1,
                "header.hd_github01:meta": {"font_scale": 1.18, "bold": True},
            }
        },
    )
    lines = _visual_lines(_text_runs(result.content))
    url_rows = [line for line in lines if long_url in line]
    assert len(url_rows) == 1, lines
    # 独占一行：这一行不含 GitHub 字段（即使两者 URL 前缀相同），长 URL 全文完整保留。
    assert "GitHub：" not in url_rows[0]
    github_rows = [line for line in lines if line.startswith("GitHub：")]
    assert len(github_rows) == 1, lines
    assert long_url not in github_rows[0]


@needs_font
def test_contact_breaks_are_never_merged_in_real_pdf():
    """contact_breaks=github：真实 PDF 里 GitHub 必须另起一行，不与前一行字段合并。"""
    document = _document(with_overflow_fields=False)
    result = build_resume_pdf(document, page_limit=2, format_config=_config())
    lines = _visual_lines(_text_runs(result.content))
    github_line = next(line for line in lines if "GitHub：" in line)
    assert "13800000000" not in github_line
    assert "zhangsan@example.com" not in github_line
    phone_line = next(line for line in lines if "13800000000" in line)
    assert "GitHub：" not in phone_line


@needs_font
def test_header_rule_sits_below_every_contact_line_and_above_section_title():
    """页眉底线必须低于全部联系方式基线、并高于首个板块标题（不穿字/不压标题）。"""
    document = _document()
    result = build_resume_pdf(document, page_limit=2, format_config=_config())
    reader = PdfReader(io.BytesIO(result.content))
    page = reader.pages[0]
    runs = _text_runs(result.content)
    rule_y = _online_header_rule(result.content, page)
    assert rule_y is not None, "经典模板页眉底线缺失"
    contact_needles = (
        "13800000000",
        "zhangsan@example.com",
        "GitHub：",
        "个人主页：",
        "到岗时间：",
    )
    contact_baselines = [
        y for _x, y, _size, text in runs if any(n in text for n in contact_needles)
    ]
    assert contact_baselines
    assert rule_y < min(contact_baselines) - 1.0, (
        f"页眉底线 y={rule_y} 穿过了联系方式（最低基线 y={min(contact_baselines)}）"
    )
    title_y = _baseline_for(runs, "个人总结")
    assert title_y < rule_y - 5.0, f"首个板块标题 y={title_y} 距页眉底线 y={rule_y} 过近"


@needs_font
def test_header_rule_stays_below_contacts_with_an_extra_wrapped_line():
    """联系方式因为字段级字号多折一行时，底线仍跟着实际最后一行下移。"""
    base = build_resume_pdf(_document(), page_limit=2, format_config=_config())
    taller = build_resume_pdf(
        _document(),
        page_limit=2,
        format_config=_config(),
        margin_mm=40.0,
    )
    base_page = PdfReader(io.BytesIO(base.content)).pages[0]
    tall_page = PdfReader(io.BytesIO(taller.content)).pages[0]
    base_rule = _online_header_rule(base.content, base_page)
    tall_rule = _online_header_rule(taller.content, tall_page)
    tall_runs = _text_runs(taller.content)
    needles = ("13800000000", "zhangsan@example.com", "GitHub：", "个人主页：", "到岗时间：")
    tall_contacts = [y for _x, y, _size, text in tall_runs if any(n in text for n in needles)]
    assert tall_rule < min(tall_contacts) - 1.0
    assert tall_rule < base_rule - 1.0  # 行数更多 → 页眉底边/底线更低（PDF 原点在左下）
    title_y = _baseline_for(tall_runs, "个人总结")
    assert title_y < tall_rule - 5.0


@needs_font
def test_modern_header_bg_block_bottom_matches_the_advanced_cursor():
    """带页眉底色块（modern）时：色块底边 == 绘制结束后的光标 y（文字实际底边）。"""
    pdf = _pdf_for_template("modern")
    header = build_document_plan(_document()).header
    query = _style_query("modern", _config())
    rects: list[tuple[float, float, float, float]] = []
    original_rect = pdf.rect

    def spy_rect(x, y, w, h, *args, **kwargs):
        rects.append((x, y, w, h))
        return original_rect(x, y, w, h, *args, **kwargs)

    pdf.rect = spy_rect
    top = pdf.get_y()
    draw_header(
        pdf,
        header,
        layout=pdf.layout,
        base=14.0,
        include_photo=False,
        role_style=query,
    )
    bg = [rect for rect in rects if rect[2] > 100]
    assert bg, "modern 页眉底色块没有绘制"
    _x, y, _w, h = bg[0]
    assert y == top
    # 无页眉底线：header_bottom = 光标 + hdr_pad_y，色块高度 = hdr_pad_y + 内容高 + hdr_pad_y。
    assert y + h == pytest.approx(pdf.get_y(), abs=0.02), (
        f"底色块底边 {y + h} 与光标 {pdf.get_y()} 不一致（联系方式高度没有算准）"
    )
    # 光标必须真的越过了全部联系方式（fpdf 的 y 向下增长）：至少 2 个行高 + 姓名/意向区。
    assert pdf.get_y() > top + 30.0


@needs_font
def test_draw_lines_advances_cursor_to_bottom_and_returns_height():
    pdf = _pdf_with_font()
    glyphs = _glyphs(
        pdf,
        [Inline(text="abc", role="body")],
        14.0,
        lambda *_args, **_kwargs: None,
        None,
    )
    lines = [glyphs[:1], glyphs[1:2], glyphs[2:]]
    top = pdf.get_y()
    height = _draw_lines(pdf, lines, pdf.l_margin, top, 100.0)
    expected = sum(max(pdf.line_advance(g.size) for g in line) for line in lines)
    assert height == pytest.approx(expected, abs=1e-6)
    assert pdf.get_y() == pytest.approx(top + expected, abs=1e-6)


@needs_font
def test_draw_lines_uses_the_final_page_cursor_when_it_breaks_across_pages():
    pdf = _pdf_with_font()
    glyphs = _glyphs(pdf, [Inline(text="abc", role="body")], 14.0, lambda *a, **k: None, None)
    lines = [[glyph] for glyph in glyphs]
    line_height = pdf.line_advance(glyphs[0].size)
    # 把起点放到"只放得下一行就触发换页"的位置：后两行落到第 2 页。
    top = pdf.page_break_trigger - 1.5 * line_height
    height = _draw_lines(pdf, lines, pdf.l_margin, top, 100.0)
    assert pdf.page_no() == 2
    # 最终光标 = 新页第一行画两行后的底部（不是旧页的 top，也不是第一行行顶）。
    assert pdf.get_y() == pytest.approx(pdf.t_margin + 2 * line_height, abs=1e-6)
    # 返回值仍按契约是「最终 y - 初始 top」（光标本身以 get_y 为准）。
    assert height == pytest.approx(pdf.get_y() - top, abs=1e-6)


@needs_font
def test_default_and_role_only_paths_stay_out_of_the_glyph_path(monkeypatch):
    """无字段级覆盖 / 仅角色级 meta 样式：不走 glyph 路径，绘制日志与空覆盖域逐项相同。"""
    from app.services.pdf_exporter import header as header_module

    def forbidden(*args, **kwargs):
        raise AssertionError("没有字段级覆盖时不应进入 _contact_glyph_lines")

    monkeypatch.setattr(header_module, "_contact_glyph_lines", forbidden)
    plain = build_resume_pdf(_document(), page_limit=2)
    role_only = build_resume_pdf(
        _document(), page_limit=2, format_config={"roles": {"meta": {"color": "#333333"}}}
    )
    empty_domain = build_resume_pdf(
        _document(), page_limit=2, format_config={"object_roles": {"version": 1}}
    )

    def log(result):
        return [
            (span.kind, span.section, span.page, span.y_top, span.y_bottom, span.text)
            for span in result.spans
        ]

    assert log(plain) == log(empty_domain)
    # 仅角色级样式仍是整行 cell 路径：联系方式行文本完整、行数稳定。
    assert len(_visual_lines(_text_runs(role_only.content))) == len(
        _visual_lines(_text_runs(plain.content))
    )
