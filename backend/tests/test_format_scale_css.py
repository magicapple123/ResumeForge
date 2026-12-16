# SPDX-License-Identifier: Apache-2.0
"""绝对尺寸键（#7）的 CSS 产出与 9 套模板钩子守卫。

三条性质：
1. 新键以 ``--*-em`` 变量注入（``f"{value:g}"``）——前端探针照同一格式；
2. 旧系数键不再产出任何变量（由 ``normalize_format_for_template`` 在出口换算成新键）；
3. 9 套模板的 5 个钩子都消费新变量，且回退值等于模板注册表默认——漏改一个模板就会
   静默忽略绝对尺寸（这正是 #7 要修的问题）。
"""

import re

import pytest
from app.services.resume.resume_absolute_sizes import normalize_format_for_template
from app.services.resume.resume_template_format import FORMAT_FIELDS, format_css
from app.services.resume.resume_templates import RESUME_TEMPLATES, TEMPLATES_DIR


@pytest.mark.parametrize(
    ("key", "value", "expected"),
    [
        ("name_size_em", 2.05, ":root { --name-em: 2.05; }"),
        ("section_title_size_em", 1.07, ":root { --section-title-em: 1.07; }"),
        ("entry_gap_em", 0.93, ":root { --entry-gap-em: 0.93; }"),
        ("photo_width_em", 7.25, ":root { --photo-w-em: 7.25; }"),
        ("photo_height_em", 9.2, ":root { --photo-h-em: 9.2; }"),
    ],
)
def test_absolute_size_vars_render_verbatim(key: str, value: float, expected: str):
    """新键的值走 ``f"{value:g}"``：原样输出，不带尾零、不补位。"""
    assert format_css({key: value}) == expected


def test_legacy_scale_keys_no_longer_emit_old_variables():
    """旧系数键直接传给 format_css 不再产出旧变量（出口归一化负责换算）。"""
    assert format_css({"name_scale": 1.12, "section_title_scale": 0.88, "entry_gap": 1.35}) == ""
    assert format_css({"photo_scale": 1.5}) == ""
    assert format_css({}) == ""


def test_normalize_then_format_emits_absolute_em():
    normalized = normalize_format_for_template(
        {"name_scale": 1.12, "section_title_scale": 0.88, "entry_gap": 1.35}, "classic"
    )
    assert format_css(normalized) == (
        ":root { --name-em: 2.083; --section-title-em: 1.003; --entry-gap-em: 1.161; }"
    )


def test_color_fields_use_the_css_variables_the_frontend_probe_writes():
    """四个颜色键的 CSS 变量名与前端 ``COLOR_CSS_VARS`` 逐字一致。"""
    colors = {
        field["key"]: field["css"]
        for field in FORMAT_FIELDS
        if field["type"] == "color" and "css" in field
    }
    assert colors == {
        "accent": "--accent",
        "text_color": "--text",
        "muted_color": "--muted",
        "line_color": "--line",
    }
    css = format_css({"accent": "#123456", "muted_color": "#654321"})
    assert css == ":root { --accent: #123456; --muted: #654321; }"


# ===== 消费侧：9 套模板的钩子 =====
#
# 选择器 → (新变量名, 注册表的回退值键)。回退值必须等于模板默认，否则"没设过"时
# 渲染就会与模板默认漂移。
_HOOKS: dict[str, tuple[str, str]] = {
    ".header .name": ("--name-em", "name_ratio"),
    ".section-title": ("--section-title-em", "section_title_ratio"),
    ".entry": ("--entry-gap-em", "entry_gap"),
    ".profile-photo": ("--photo-w-em", "photo_width_ratio"),
}


@pytest.mark.parametrize("name", sorted(RESUME_TEMPLATES))
def test_every_template_consumes_the_absolute_size_variables(name):
    """每套模板都消费新变量，回退值等于注册表默认，且不再出现旧 `--*-scale` 变量。"""
    from app.services.resume.resume_template_layout import TEMPLATE_LAYOUT_DEFAULTS

    spec = RESUME_TEMPLATES[name]
    defaults = TEMPLATE_LAYOUT_DEFAULTS[name]
    css = (TEMPLATES_DIR / spec["file"]).read_text(encoding="utf-8")

    for selector, (var, default_key) in _HOOKS.items():
        block = re.search(re.escape(selector) + r"\s*\{([^}]*)\}", css)
        assert block, f"{spec['file']} 里没找到 {selector}"
        match = re.search(re.escape(var) + r",\s*([\d.]+)\)", block.group(1))
        assert match, f"{spec['file']} 的 {selector} 少了 {var}"
        assert float(match.group(1)) == float(defaults[default_key]), (
            f"{spec['file']} 的 {selector} 回退值 {match.group(1)} != {defaults[default_key]}"
        )
    # 照片高度钩子单独找（同一行两个 max-*）。
    height = re.search(
        r"max-height:\s*calc\(var\(--fs\)\s*\*\s*var\(--photo-h-em,\s*([\d.]+)\)\)", css
    )
    assert height, f"{spec['file']} 缺少 --photo-h-em"
    assert float(height.group(1)) == float(defaults["photo_height_ratio"]), name

    for old in ("--photo-scale", "--name-scale", "--section-title-scale", "var(--entry-gap,"):
        assert old not in css, f"{spec['file']} 仍残留旧变量 {old}"
