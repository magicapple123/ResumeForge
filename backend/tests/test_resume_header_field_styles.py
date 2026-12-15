# SPDX-License-Identifier: Apache-2.0
"""QW-6：页眉字段（字段名 / 字段值）的逐字段样式在四个出口的行为。

三条断言对应三种事故：

1. 白名单漏了 `header.{id}` → 保存时样式被静默剪掉（面板显示"已调整"、纸面没变）；
2. 拆段只改 HTML → PDF/Word 仍按整串画，导出与预览不一致；
3. 没有字段覆盖时 PDF/Word 换了绘制路径 → 存量简历的导出产物发生无意义变化。
"""

import pytest
from app.services.docx_document_parts import _has_header_field_style as docx_has_field_style
from app.services.pdf_exporter import font_available
from app.services.pdf_exporter.document_fields import (
    _contact_glyph_lines,
    _Glyph,
    _pack_glyph_fields,
)
from app.services.pdf_exporter.header import _has_header_field_style as pdf_has_field_style
from app.services.resume.document_plan import build_document_plan
from app.services.resume.resume_contact import PDF_SEPARATOR, contact_field_texts
from app.services.resume.resume_style import resolve_style
from test_pdf_exporter import _pdf_with_font

needs_font = pytest.mark.skipif(not font_available(), reason="本机没有可用的中文字体")

HEADER_ID = "hd_00000001"
HEADER_PATH = f"header.{HEADER_ID}"


def _header_plan():
    document = {
        "version": 2,
        "language": "zh-CN",
        "header": {
            "items": [
                {
                    "kind": "field",
                    "id": HEADER_ID,
                    "key": "phone",
                    "value": "13800000000",
                    "placement": "contact",
                    "label_mode": "show",
                }
            ]
        },
        "sections": [],
    }
    return build_document_plan(document).header


def _query(format_config: dict):
    style = resolve_style(template="classic", format_config=format_config)
    return lambda role, object_id=None: style.effective(role, object_id=object_id)


def test_label_and_value_merge_back_into_one_contact_field():
    """装行与分隔的最小单元仍是"字段"：标签段 + 值段拼回一整串。"""
    line = _header_plan().contact_lines[0]
    assert contact_field_texts(line) == ["电话：13800000000"]


def test_role_level_style_keeps_the_byte_identical_pdf_and_word_path():
    """只在角色层调（meta）时，PDF/Word 继续走整行绘制——存量产物零变化。"""
    query = _query({"roles": {"version": 1, "meta": {"color": "#333333"}}})
    plan = _header_plan()
    assert pdf_has_field_style(plan, query) is False
    assert docx_has_field_style(plan, query) is False


def test_header_field_style_switches_pdf_and_word_to_segment_rendering():
    """字段级覆盖（标签段加粗）时，两个导出都必须按段渲染，否则标签样式会被丢掉。"""
    query = _query({"object_roles": {"version": 1, f"{HEADER_PATH}:field_label": {"bold": True}}})
    plan = _header_plan()
    assert pdf_has_field_style(plan, query) is True
    assert docx_has_field_style(plan, query) is True


# ===== ISSUE-011：字段级样式路径下，联系方式以「字段组」为最小装行单元 =====

_FIELD_IDS = {
    "phone": "hd_phone001",
    "email": "hd_email001",
    "github": "hd_github01",
    "website": "hd_site0001",
}


def _multi_contact_plan():
    document = {
        "version": 2,
        "language": "zh-CN",
        "header": {
            "items": [
                {
                    "kind": "field",
                    "id": _FIELD_IDS["phone"],
                    "key": "phone",
                    "value": "13800000000",
                    "placement": "contact",
                },
                {
                    "kind": "field",
                    "id": _FIELD_IDS["email"],
                    "key": "email",
                    "value": "zhangsan@example.com",
                    "placement": "contact",
                },
                {
                    "kind": "field",
                    "id": _FIELD_IDS["github"],
                    "key": "github",
                    "label": "GitHub",
                    "value": "https://github.com/example-organization",
                    "placement": "contact",
                },
                {
                    "kind": "field",
                    "id": _FIELD_IDS["website"],
                    "key": "personal_website",
                    "label": "个人主页",
                    "value": "https://zhangsan.example.com/portfolio",
                    "placement": "contact",
                },
            ],
            "contact_breaks": ["github"],
        },
        "sections": [],
    }
    return build_document_plan(document).header


def _glyph(char: str, width: float) -> _Glyph:
    return _Glyph(text=char, size=10.0, bold=False, color=(0, 0, 0), width=width)


def test_pack_glyph_fields_breaks_only_between_field_groups():
    """宽度只容得下 A+B、容不下 C：只在字段组之间换行，分隔符不留在行尾。"""
    fields = [[_glyph("A", 3.0)], [_glyph("B", 3.0)], [_glyph("C", 3.0)]]
    sep = [_glyph(" ", 1.0)]
    lines = _pack_glyph_fields(fields, sep, width=7.0)
    assert ["".join(g.text for g in line) for line in lines] == ["A B", "C"]


def test_pack_glyph_fields_lets_an_oversized_field_overflow_alone():
    """单个字段自身超宽：独占一行并完整保留（不拆字、不丢弃、不与后一个字段同行）。"""
    long_field = [_glyph(ch, 5.0) for ch in "https://example.com/long"]
    fields = [[_glyph("A", 3.0)], long_field, [_glyph("B", 3.0)]]
    lines = _pack_glyph_fields(fields, [_glyph(" ", 1.0)], width=6.0)
    joined = ["".join(g.text for g in line) for line in lines]
    assert joined == ["A", "https://example.com/long", "B"]


@needs_font
def test_contact_glyph_lines_never_split_a_field_even_in_a_narrow_width():
    """窄宽度下：每个字段（标签+值）的完整文本都落在同一条输出行里。"""
    pdf = _pdf_with_font()
    plan = _multi_contact_plan()
    query = _query({"object_roles": {"version": 1, f"{HEADER_PATH}:meta": {"font_scale": 1.18}}})
    lines = _contact_glyph_lines(
        pdf,
        plan,
        base=14.0,
        style=query,
        width=30.0,
        ratio=pdf.layout.contact_ratio,
        separator=PDF_SEPARATOR,
    )
    rendered = ["".join(g.text for g in line) for line in lines]
    expected = [text for line in plan.contact_lines for text in contact_field_texts(line)]
    assert len(expected) == 4
    assert len(rendered) >= 4  # 30mm 很窄：跨字段确实发生了换行
    for text in expected:
        hits = [line for line in rendered if text in line]
        assert len(hits) == 1, f"字段 {text!r} 必须完整落在同一行：{rendered}"


@needs_font
def test_contact_glyph_lines_keep_contact_breaks_even_when_everything_fits():
    """planner 按 contact_breaks 切好的行绝不合并：极宽画布下 GitHub 仍另起一行。"""
    pdf = _pdf_with_font()
    plan = _multi_contact_plan()
    query = _query({"object_roles": {"version": 1, f"{HEADER_PATH}:meta": {"color": "#000000"}}})
    lines = _contact_glyph_lines(
        pdf,
        plan,
        base=14.0,
        style=query,
        width=10_000.0,
        ratio=pdf.layout.contact_ratio,
        separator=PDF_SEPARATOR,
    )
    rendered = ["".join(g.text for g in line) for line in lines]
    assert len(rendered) == 2
    assert "GitHub：" not in rendered[0] and "GitHub：" in rendered[1]
    assert "13800000000" in rendered[0] and "13800000000" not in rendered[1]


@needs_font
def test_contact_glyph_lines_overflow_a_long_field_alone_without_losing_text():
    """超宽的单字段（超长 URL）独占一行、全文保留。"""
    pdf = _pdf_with_font()
    plan = _multi_contact_plan()
    long_url = "https://github.com/example-organization/resumeforge-very-long-repository"
    github = [seg for seg in plan.contact_lines[1] if seg.path == "header." + _FIELD_IDS["github"]]
    plan.contact_lines = [github]
    for seg in plan.contact_lines[0]:
        if seg.role == "meta":
            seg.text = long_url
    query = _query({"object_roles": {"version": 1, f"{HEADER_PATH}:meta": {"bold": True}}})
    lines = _contact_glyph_lines(
        pdf,
        plan,
        base=14.0,
        style=query,
        width=25.0,
        ratio=pdf.layout.contact_ratio,
        separator=PDF_SEPARATOR,
    )
    rendered = ["".join(g.text for g in line) for line in lines]
    assert len(rendered) == 1
    assert long_url in rendered[0]
    assert rendered[0].startswith("GitHub：")
