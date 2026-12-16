# SPDX-License-Identifier: Apache-2.0
"""#7：四个相对系数的绝对尺寸化（后端纯函数 + 9 模板一致性）。"""

from __future__ import annotations

import pytest
from app.services.exporter import render_html
from app.services.pdf_exporter import resolve_layout
from app.services.pdf_exporter.layout import PAGE_WIDTH_MM
from app.services.resume.resume_absolute_sizes import (
    ABSOLUTE_BOUNDS,
    CLASSIC_ENTRY_GAP_EM,
    CLASSIC_NAME_EM,
    CLASSIC_PHOTO_HEIGHT_EM,
    CLASSIC_PHOTO_WIDTH_EM,
    CLASSIC_SECTION_TITLE_EM,
    clamp_absolute_size,
    normalize_format_for_template,
    resolve_entry_gap_em,
    resolve_name_size_em,
    resolve_photo_size,
    resolve_section_title_size_em,
)
from app.services.resume.resume_template_format import format_css
from app.services.resume.resume_template_layout import TEMPLATE_LAYOUT_DEFAULTS
from app.services.resume.resume_templates import RESUME_TEMPLATES

TEMPLATES = sorted(TEMPLATE_LAYOUT_DEFAULTS)


def test_classic_base_constants():
    assert (CLASSIC_PHOTO_WIDTH_EM, CLASSIC_PHOTO_HEIGHT_EM) == (6.3, 8.0)
    assert (CLASSIC_NAME_EM, CLASSIC_SECTION_TITLE_EM, CLASSIC_ENTRY_GAP_EM) == (1.86, 1.14, 0.86)


@pytest.mark.parametrize("template", TEMPLATES)
def test_new_keys_are_template_independent(template: str):
    """同一组新键在 9 套模板下解析出的绝对尺寸完全一致（不再乘模板基准）。"""
    cfg = {
        "photo_width_em": 7.5,
        "photo_height_em": 9.6,
        "name_size_em": 2.1,
        "section_title_size_em": 1.2,
        "entry_gap_em": 0.95,
    }
    assert resolve_photo_size(cfg, template) == (7.5, 9.6)
    assert resolve_name_size_em(cfg, template) == 2.1
    assert resolve_section_title_size_em(cfg, template) == 1.2
    assert resolve_entry_gap_em(cfg, template) == 0.95
    layout = resolve_layout(template=template, base_px=14.0, format_config=cfg)
    assert (layout.photo_width_ratio, layout.photo_height_ratio) == (7.5, 9.6)
    assert layout.name_ratio == 2.1
    assert layout.section_title_ratio == 1.2
    assert layout.entry_gap == 0.95
    # CSS 只写新绝对变量，不含旧 --*-scale。
    css = format_css(cfg)
    assert "--photo-w-em: 7.5;" in css and "--name-em: 2.1;" in css
    for old in ("--photo-scale", "--name-scale", "--section-title-scale", "--entry-gap:"):
        assert old not in css


@pytest.mark.parametrize("template", TEMPLATES)
def test_legacy_keys_convert_with_the_current_template_base(template: str):
    """旧系数按**当时模板**基准换算，结果等于旧渲染语义（模板基准 × 系数）。"""
    defaults = TEMPLATE_LAYOUT_DEFAULTS[template]
    cfg = {
        "photo_scale": 1.5,
        "name_scale": 1.2,
        "section_title_scale": 0.9,
        "entry_gap": 1.3,
    }
    normalized = normalize_format_for_template(cfg, template)
    assert normalized["photo_width_em"] == clamp_absolute_size(
        "photo_width_em", 1.5 * float(defaults["photo_width_ratio"])
    )
    assert normalized["photo_height_em"] == clamp_absolute_size(
        "photo_height_em", 1.5 * float(defaults["photo_height_ratio"])
    )
    assert normalized["name_size_em"] == clamp_absolute_size(
        "name_size_em", 1.2 * float(defaults["name_ratio"])
    )
    assert normalized["section_title_size_em"] == clamp_absolute_size(
        "section_title_size_em", 0.9 * float(defaults["section_title_ratio"])
    )
    assert normalized["entry_gap_em"] == clamp_absolute_size(
        "entry_gap_em", 1.3 * float(defaults["entry_gap"])
    )
    # 入参不被原地修改。
    assert "photo_width_em" not in cfg


def test_new_key_wins_over_legacy_and_is_clamped():
    cfg = {"photo_scale": 1.5, "photo_width_em": 8.0, "name_scale": 1.2, "name_size_em": 2.2}
    normalized = normalize_format_for_template(cfg, "classic")
    assert normalized["photo_width_em"] == 8.0
    assert normalized["name_size_em"] == 2.2
    # 越界新键夹到边界。
    clamped = normalize_format_for_template(
        {"photo_width_em": 99, "photo_height_em": 0.1, "name_size_em": 9, "entry_gap_em": 9},
        "classic",
    )
    assert clamped["photo_width_em"] == ABSOLUTE_BOUNDS["photo_width_em"][1]
    assert clamped["photo_height_em"] == ABSOLUTE_BOUNDS["photo_height_em"][0]
    assert clamped["name_size_em"] == ABSOLUTE_BOUNDS["name_size_em"][1]
    assert clamped["entry_gap_em"] == ABSOLUTE_BOUNDS["entry_gap_em"][1]


@pytest.mark.parametrize("template", TEMPLATES)
def test_unset_resolves_to_template_defaults(template: str):
    d = TEMPLATE_LAYOUT_DEFAULTS[template]
    assert resolve_photo_size({}, template) == pytest.approx(
        (float(d["photo_width_ratio"]), float(d["photo_height_ratio"]))
    )
    assert resolve_name_size_em({}, template) == pytest.approx(float(d["name_ratio"]))
    assert resolve_section_title_size_em({}, template) == pytest.approx(
        float(d["section_title_ratio"])
    )
    assert resolve_entry_gap_em({}, template) == pytest.approx(float(d["entry_gap"]))
    layout = resolve_layout(template=template, base_px=14.0, format_config={})
    assert layout.name_ratio == pytest.approx(float(d["name_ratio"]))
    assert layout.photo_width_ratio == pytest.approx(float(d["photo_width_ratio"]))


def test_photo_size_new_keys_and_pdf_agree_across_templates():
    """同一组照片新键在 9 套模板的 PDF layout 里宽度一致（切模板不缩水）。"""
    cfg = {"photo_width_em": 9.0, "photo_height_em": 11.0}
    widths = {
        resolve_layout(template=t, base_px=14.0, format_config=cfg).photo_width_ratio
        for t in TEMPLATES
    }
    assert widths == {9.0}
    old_heights = {
        resolve_layout(
            template=t, base_px=14.0, format_config={"photo_scale": 1.6}
        ).photo_height_ratio
        for t in TEMPLATES
    }
    # 旧键在 9 模板下仍按各自基准换算（保持向后兼容的旧行为），值各不相同。
    assert len(old_heights) > 1


def test_photo_range_40_240_percent_maps_to_em_bounds():
    """40%–240%（经典基准 6.3×8.0em）→ 宽 2.52–15.12 / 高 3.20–19.20（#9 口径保留）。"""
    assert ABSOLUTE_BOUNDS["photo_width_em"] == (2.52, 15.12)
    assert ABSOLUTE_BOUNDS["photo_height_em"] == (3.2, 19.2)
    w, h = resolve_photo_size(
        {
            "photo_width_em": CLASSIC_PHOTO_WIDTH_EM * 2.4,
            "photo_height_em": CLASSIC_PHOTO_HEIGHT_EM * 2.4,
        },
        "classic",
    )
    assert (w, h) == pytest.approx((15.12, 19.2))
    w40, h40 = resolve_photo_size(
        {
            "photo_width_em": CLASSIC_PHOTO_WIDTH_EM * 0.4,
            "photo_height_em": CLASSIC_PHOTO_HEIGHT_EM * 0.4,
        },
        "classic",
    )
    assert (w40, h40) == pytest.approx((2.52, 3.2))


@pytest.mark.parametrize("template", TEMPLATES)
def test_legacy_keys_render_the_same_absolute_sizes_in_html_and_pdf(template: str):
    """9 套模板逐一抽验：旧系数经出口归一化后，HTML 变量值 == PDF layout 值（= 公式换算值）。"""
    cfg = {
        "photo_scale": 1.6,
        "name_scale": 1.2,
        "section_title_scale": 0.9,
        "entry_gap": 1.3,
    }
    normalized = normalize_format_for_template(cfg, template)
    html = render_html(
        {"name": "张三", "summary": "一句话。"},
        template=template,
        page_limit=1,
        format_config=cfg,
    )
    for key, css_var in (
        ("photo_width_em", "--photo-w-em"),
        ("photo_height_em", "--photo-h-em"),
        ("name_size_em", "--name-em"),
        ("section_title_size_em", "--section-title-em"),
        ("entry_gap_em", "--entry-gap-em"),
    ):
        assert f"{css_var}: {normalized[key]:g};" in html, (template, key)
    for old_var in ("--photo-scale", "--name-scale", "--section-title-scale", "var(--entry-gap,"):
        assert old_var not in html, (template, old_var)

    layout = resolve_layout(template=template, base_px=14.0, format_config=cfg)
    assert layout.photo_width_ratio == pytest.approx(normalized["photo_width_em"])
    assert layout.photo_height_ratio == pytest.approx(normalized["photo_height_em"])
    assert layout.name_ratio == pytest.approx(normalized["name_size_em"])
    assert layout.section_title_ratio == pytest.approx(normalized["section_title_size_em"])
    assert layout.entry_gap == pytest.approx(normalized["entry_gap_em"])


@pytest.mark.parametrize("template", TEMPLATES)
def test_240_percent_photo_leaves_room_for_the_header_text(template: str):
    """#9：9 套模板在照片 240%（15.12×19.20em）时页头仍给文字留出 ≥一半宽度（不重叠）。"""
    layout = resolve_layout(
        template=template,
        base_px=14.0,
        format_config={
            "photo_width_em": CLASSIC_PHOTO_WIDTH_EM * 2.4,
            "photo_height_em": CLASSIC_PHOTO_HEIGHT_EM * 2.4,
        },
    )
    assert layout.photo_width_ratio == pytest.approx(15.12)
    assert layout.photo_height_ratio == pytest.approx(19.2)
    inner_width = (
        PAGE_WIDTH_MM
        - layout.margin_left
        - layout.margin_right
        - 2 * layout.gap_mm(layout.header_pad_x)
    )
    photo_box = layout.gap_mm(layout.photo_width_ratio) + layout.gap_mm(layout.header_photo_gap)
    text_width = inner_width - photo_box
    assert photo_box > 0
    assert text_width >= inner_width * 0.5, (template, inner_width, text_width)


def test_duplicate_keys_are_not_created_for_all_templates_in_html():
    """HTML 出口对旧键做归一化后输出新变量（不再输出旧变量）。"""
    html = render_html(
        {"name": "张三", "summary": "一句话。"},
        template="classic",
        page_limit=1,
        format_config={"name_scale": 1.2, "photo_scale": 1.5},
    )
    assert "--name-em:" in html and "--photo-w-em:" in html and "--photo-h-em:" in html
    assert "--name-scale" not in html and "--photo-scale" not in html
    assert "font-size: calc(var(--fs) * var(--name-em," in html
    assert len(RESUME_TEMPLATES) == 9


def test_word_docx_uses_absolute_sizes_without_multiplying_template_bases():
    """Word 走 `resolve_layout`：同一组新键在 9 套模板里写出相同的姓名字号（绝对 em）。"""
    import io
    import re
    import zipfile

    from app.schemas.resume import ResumeContent
    from app.services.docx_exporter import build_resume_docx

    cfg = {"name_size_em": 2.5, "section_title_size_em": 1.4, "entry_gap_em": 1.2}
    resume = ResumeContent(name="张三", summary="负责后端服务开发。")
    name_sizes: set[str] = set()
    title_sizes: set[str] = set()
    for template in TEMPLATES:
        content = build_resume_docx(
            resume, template=template, page_limit=2, format_config=cfg
        ).content
        xml = zipfile.ZipFile(io.BytesIO(content)).read("word/document.xml").decode("utf-8")
        for needle, bucket in (("张三", name_sizes), ("个人总结", title_sizes)):
            idx = xml.find(needle)
            assert idx > 0, (template, needle)
            found = re.findall(r'<w:sz w:val="(\d+)"', xml[max(0, idx - 500) : idx])
            assert found, (template, needle)
            bucket.add(found[-1])
    assert len(name_sizes) == 1 and len(title_sizes) == 1, (name_sizes, title_sizes)
