# SPDX-License-Identifier: Apache-2.0
"""ISSUE-003：草稿 HTML 的页眉字段字号比例改用模板各区域真实基准。

PDF（`pdf_exporter/header.py::draw_header`）的公式是唯一基准：

* 姓名 `base × name_ratio × font_scale`、性别 `base × name_extra_ratio × font_scale`、
  意向 `base × intent_ratio × font_scale`、联系方式 `base × contact_ratio × font_scale`。

HTML 的 `entry_style_css` 过去对 `object_roles["header.<id>:meta"]` 一律取角色 `meta`
的 `entry_meta_ratio`（经典 0.93），于是姓名 3× 草稿只有精确的一半、1.14× 反而比默认
还小。本文件钉住：每个区域按 `template_layout_defaults` 的对应比例展开（不手写数字）、
经典姓名 3× 产出 `calc(var(--fs) * 3 * 1.86)`、HTML 与 PDF 公式逐项一致、未设字段
样式时 CSS 输出零变化。
"""

from __future__ import annotations

import re

import pytest
from app.services.pdf_exporter import build_resume_pdf
from app.services.resume.document_plan import build_document_plan
from app.services.resume.resume_header_field_ratio import header_field_ratios
from app.services.resume.resume_render_overrides import (
    render_overrides_css,
    resolve_render_overrides,
)
from app.services.resume.resume_style import entry_style_css, resolve_style
from app.services.resume.resume_template_catalog import RESUME_TEMPLATES
from app.services.resume.resume_template_layout import template_layout_defaults
from app.services.resume.resume_templates import FONT_SCALES
from test_pdf_exporter import _text_runs, needs_font

NAME_ID = "hd_name0001"
GENDER_ID = "hd_gender01"
INTENT_ID = "hd_intent01"
EMAIL_ID = "hd_email001"

NAMES = {
    "name": (NAME_ID, "name_ratio"),
    "gender": (GENDER_ID, "name_extra_ratio"),
    "intent": (INTENT_ID, "intent_ratio"),
    "contact": (EMAIL_ID, "contact_ratio"),
}


def _document() -> dict:
    return {
        "version": 2,
        "language": "zh-CN",
        "header": {
            "items": [
                {
                    "kind": "field",
                    "id": NAME_ID,
                    "key": "name",
                    "value": "张三",
                    "placement": "name",
                    "label_mode": "hide",
                },
                {
                    "kind": "field",
                    "id": GENDER_ID,
                    "key": "gender",
                    "value": "男",
                    "placement": "name_meta",
                    "label_mode": "hide",
                },
                {
                    "kind": "field",
                    "id": INTENT_ID,
                    "key": "job_intent",
                    "value": "后端开发工程师",
                    "placement": "subtitle",
                    "label_mode": "show",
                },
                {
                    "kind": "field",
                    "id": EMAIL_ID,
                    "key": "email",
                    "value": "zhangsan@example.com",
                    "placement": "contact",
                    "label_mode": "show",
                },
            ]
        },
        "sections": [],
    }


def _plan(document: dict | None = None):
    return build_document_plan(document or _document())


def _header_ratios(
    document: dict | None = None,
    template: str = "classic",
    format_config: dict | None = None,
) -> dict[str, float]:
    return header_field_ratios(_plan(document).header, template, format_config=format_config)


def _field_css(
    template: str, path: str, role: str, *, extra_config: dict | None = None, **style
) -> str:
    config = {**(extra_config or {}), "object_roles": {"version": 1, f"{path}:{role}": style}}
    resolved = resolve_style(template=template, format_config=config)
    return entry_style_css(
        resolved, header_ratios=_header_ratios(template=template, format_config=config)
    )


def _number(value: float) -> str:
    return f"{value:g}"


def test_classic_name_three_times_uses_name_ratio_not_meta_ratio():
    path = f"header.{NAME_ID}"
    css = _field_css("classic", path, "meta", font_scale=3)
    assert "font-size: calc(var(--fs) * 3 * 1.86);" in css
    assert "* 3 * 0.93" not in css


def test_classic_name_1_14_is_larger_than_the_default_name_size():
    """用户反馈的「调大反而变小」：1.14× 必须大于默认姓名（默认 = 1.0 × 1.86）。"""
    path = f"header.{NAME_ID}"
    css = _field_css("classic", path, "meta", font_scale=1.14)
    assert "font-size: calc(var(--fs) * 1.14 * 1.86);" in css
    default_ratio = float(template_layout_defaults("classic")["name_ratio"])
    assert 1.14 * default_ratio > default_ratio


def test_legacy_call_without_header_ratios_stays_on_the_old_ratio_table():
    """未传映射（旧调用方/普通正文字段）不改变既有 CSS 产物。"""
    resolved = resolve_style(
        template="classic",
        format_config={"object_roles": {"version": 1, f"header.{NAME_ID}:meta": {"font_scale": 3}}},
    )
    legacy = entry_style_css(resolved)
    assert "font-size: calc(var(--fs) * 3 * 0.93);" in legacy


@pytest.mark.parametrize("template", sorted(RESUME_TEMPLATES))
def test_every_template_maps_all_four_header_areas_to_its_registry_ratios(template):
    defaults = template_layout_defaults(template)
    ratios = _header_ratios(template=template)
    for area, (item_id, key) in NAMES.items():
        assert ratios[f"header.{item_id}"] == pytest.approx(float(defaults[key])), (template, area)

    # 每个区域（值与标签段同区域比例）的 CSS 都用模板默认值展开，不手写数字。
    for area, (item_id, key) in NAMES.items():
        ratio = _number(float(defaults[key]))
        path = f"header.{item_id}"
        value_css = _field_css(template, path, "meta", font_scale=3)
        assert f"font-size: calc(var(--fs) * 3 * {ratio});" in value_css, (template, area)
        label_css = _field_css(template, path, "field_label", font_scale=3)
        assert f"font-size: calc(var(--fs) * 3 * {ratio});" in label_css, (template, area)


def test_unknown_or_empty_header_falls_back_to_classic_and_empty_map():
    assert header_field_ratios(None, "classic") == {}
    empty = {"version": 2, "language": "zh-CN", "header": {"items": []}, "sections": []}
    assert _header_ratios(empty) == {}
    unknown = _header_ratios(template="not-a-real-template")
    assert unknown[f"header.{NAME_ID}"] == pytest.approx(
        float(template_layout_defaults("classic")["name_ratio"])
    )


def test_non_header_field_paths_keep_the_role_ratio_table():
    """普通正文/条目字段路径不在映射里，输出与未传 header_ratios 时逐字相同。"""
    path = "projects.ob_entry0001.ob_field0001"
    resolved = resolve_style(
        template="classic",
        format_config={
            "object_roles": {"version": 1, f"{path}:body": {"font_scale": 2, "color": "#ff0000"}}
        },
    )
    with_map = entry_style_css(resolved, header_ratios=_header_ratios())
    without_map = entry_style_css(resolved)
    assert with_map == without_map
    assert f'[data-resume-path="{path}"]' in with_map


def test_render_overrides_css_is_empty_without_field_styles_and_unchanged_for_role_only():
    ratios = _header_ratios()
    empty = resolve_render_overrides(template="classic", format_config={})
    assert render_overrides_css(empty, header_ratios=ratios) == ""
    role_only = resolve_render_overrides(
        template="classic", format_config={"roles": {"meta": {"color": "#333333"}}}
    )
    assert render_overrides_css(role_only, header_ratios=ratios) == render_overrides_css(role_only)
    assert render_overrides_css(role_only, header_ratios=ratios) != ""


@needs_font
@pytest.mark.parametrize("area", ["name", "gender", "intent", "contact"])
def test_html_css_and_pdf_use_the_same_header_formula(area):
    """同一模板、同一 font_scale：HTML 声明倍率 == PDF 实际字号 / 基准字号。"""
    template = "classic"
    scale = 3.0
    item_id, ratio_key = NAMES[area]
    path = f"header.{item_id}"
    ratio = float(template_layout_defaults(template)[ratio_key])
    css = _field_css(template, path, "meta", font_scale=scale)
    decl = re.search(r"font-size: calc\(var\(--fs\) \* ([\d.]+) \* ([\d.]+)\);", css)
    assert decl is not None, css
    html_scale, html_ratio = map(float, decl.groups())
    assert (html_scale, html_ratio) == (scale, ratio)
    html_px = float(FONT_SCALES["standard"]["base_px"]) * html_scale * html_ratio

    result = build_resume_pdf(
        _document(),
        template=template,
        font_scale="standard",
        page_limit=2,
        format_config={"object_roles": {"version": 1, f"{path}:meta": {"font_scale": scale}}},
    )
    needles = {
        "name": "张三",
        "gender": "男",
        "intent": "后端开发工程师",
        "contact": "zhangsan@example.com",
    }
    runs = [run for run in _text_runs(result.content) if needles[area] in run[3]]
    assert runs, f"PDF 中没找到 {area} 字段文本"
    # _text_runs 的 size 是 pt（1px = 0.75pt）。
    pdf_px = runs[0][2] / 0.75
    assert pdf_px == pytest.approx(html_px, abs=0.05)


def test_name_scale_override_is_folded_exactly_like_pdf_layout():
    """真实简历的 `format_config.name_scale`（经典 1.06）必须和 PDF `layout.name_ratio` 同口径。

    PDF `resolve_layout` 把姓名基准算成 `name_ratio × name_scale`（HTML 模板用
    `var(--name-scale, 1)` 表达）；页眉字段规则若只写裸 1.86 会丢掉这个系数，草稿就比
    精确预览小 6%。这里钉住两者都等于 `1.86 × 1.06`。
    """
    path = f"header.{NAME_ID}"
    fc = {"name_scale": 1.06}
    css = _field_css("classic", path, "meta", extra_config=fc, font_scale=3)
    # #7：name_scale=1.06 先按模板基准换算成绝对 em（1.86 × 1.06 = 1.9716 → 3 位小数 1.972），
    # 页眉字段规则与 PDF `layout.name_ratio` 读同一个 1.972。
    assert "font-size: calc(var(--fs) * 3 * 1.972);" in css
    ratios = _header_ratios(template="classic", format_config=fc)
    assert ratios[path] == pytest.approx(1.972)


@needs_font
def test_name_scale_override_html_and_pdf_font_sizes_match():
    path = f"header.{NAME_ID}"
    fc = {
        "name_scale": 1.06,
        "object_roles": {"version": 1, f"{path}:meta": {"font_scale": 3}},
    }
    result = build_resume_pdf(_document(), template="classic", page_limit=2, format_config=fc)
    run = next(run for run in _text_runs(result.content) if "张三" in run[3])
    pdf_px = run[2] / 0.75
    html_px = float(FONT_SCALES["standard"]["base_px"]) * 3 * 1.86 * 1.06
    assert pdf_px == pytest.approx(html_px, abs=0.05)
