# SPDX-License-Identifier: Apache-2.0
"""R-34A：模板目录的「角色基准」必须带**真实**缩进 / 段后，不是 0。

背景：前端的「缩进」滑杆在未覆盖时读 `templateDefaults`；这个键缺席时它退回中性值 0，
于是用户在"经典（缩进 1.43 字）"上看到的是"缩进 0"——滑杆一动就从 0 开始，纸面立刻
比原来紧一大截。所以这里的判据是"读得到模板里那个数"，不是"字段存在"。
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest
from app.services.resume.resume_style_schema import template_role_defaults
from app.services.resume.resume_template_catalog import (
    RESUME_TEMPLATES,
    TEMPLATES_DIR,
    VISIBLE_TEMPLATE_NAMES,
)

# 模板 CSS 里 `ul { padding-left: calc(var(--fs) * X) }` 的 X（与上面三处同源）。
_LIST_INDENT = re.compile(r"ul\s*\{\s*padding-left:\s*calc\(\s*var\(--fs\)\s*\*\s*([0-9.]+)\s*\)")


def _css_indent(template: str) -> float:
    path = TEMPLATES_DIR / RESUME_TEMPLATES[template]["file"]
    match = _LIST_INDENT.search(Path(path).read_text(encoding="utf-8"))
    assert match, f"{template} 模板里找不到 ul 的 padding-left 系数"
    return float(match.group(1))


@pytest.mark.parametrize("template", VISIBLE_TEMPLATE_NAMES)
def test_body_indent_matches_template_css(template):
    """解出来的缩进必须**等于模板 CSS 里那个数**（抄错或模板改了没跟都会红）。"""
    defaults = template_role_defaults(template)
    assert defaults["body"]["indent"] == pytest.approx(_css_indent(template), abs=1e-6)


def test_known_templates_keep_their_documented_values():
    """三套模板的缩进写成常量：这是"面板基准"对外的承诺值。"""
    assert template_role_defaults("classic")["body"]["indent"] == pytest.approx(1.43)
    assert template_role_defaults("compact")["body"]["indent"] == pytest.approx(1.3)
    assert template_role_defaults("scholar")["body"]["indent"] == pytest.approx(1.28)


@pytest.mark.parametrize("template", VISIBLE_TEMPLATE_NAMES)
def test_section_title_space_after_is_populated(template):
    """块标题与正文之间的留白有模板来源，不该是 0。"""
    defaults = template_role_defaults(template)
    assert defaults["section_title"]["space_after"] > 0


def test_no_grounded_prop_is_invented():
    """没有 CSS 来源的属性**不要写**：缺键 = 面板显示中性值，比编一个 0 更诚实。

    `space_before` 是唯一一条：模板用 `.section` 的下外边距表达板块间距，没有段前概念。
    """
    for template in VISIBLE_TEMPLATE_NAMES:
        defaults = template_role_defaults(template)
        assert "space_before" not in defaults["section_title"]
        assert "space_before" not in defaults["entry_title"]


# ===== ISSUE-005：模板默认字重（bold）基准 =====
#
# 模板 CSS 是纸面字重的真源：`.header .name` / `.section-title` / `.entry-head .title`
# 都是 600/700。后端 `template_role_defaults` 必须把这份事实下发给前端，否则「调整排版」
# 在未覆盖时回退到 `STYLE_PROP_FALLBACKS.bold = false`，出现"纸面粗体、开关却关着"。
# 反向守卫：把 `template_role_defaults` 里的 `bold: True` 删掉或模板改回 400，这里会红。

_BOLD_SELECTORS: tuple[tuple[str, str], ...] = (
    ("name", r"\.header\s+\.name"),
    ("section_title", r"\.section-title"),
    ("entry_title", r"\.entry-head\s+\.title"),
)


def _css_font_weight(css: str, selector_pattern: str) -> int:
    match = re.search(selector_pattern + r"\s*\{[^}]*font-weight:\s*(\d+)", css, re.S)
    assert match, f"模板 CSS 里找不到 {selector_pattern} 的 font-weight"
    return int(match.group(1))


@pytest.mark.parametrize("template", sorted(RESUME_TEMPLATES))
def test_bold_defaults_match_template_css(template: str) -> None:
    css = (TEMPLATES_DIR / RESUME_TEMPLATES[template]["file"]).read_text(encoding="utf-8")
    defaults = template_role_defaults(template)
    for role, selector_pattern in _BOLD_SELECTORS:
        css_bold = _css_font_weight(css, selector_pattern) >= 600
        assert bool(defaults[role].get("bold", False)) is css_bold, (
            f"{template}.{role} 的 bold 默认值与模板 CSS 不一致（CSS 粗体={css_bold}）"
        )


@pytest.mark.parametrize("template", sorted(RESUME_TEMPLATES))
def test_only_the_three_bold_roles_carry_bold(template: str) -> None:
    """其余角色（body / meta / field_label）模板默认不粗：**不写** bold 键。"""
    defaults = template_role_defaults(template)
    assert {role for role, values in defaults.items() if values.get("bold")} == {
        "name",
        "section_title",
        "entry_title",
    }
    for role in ("body", "meta", "field_label"):
        assert "bold" not in defaults[role]


def test_font_scale_stays_float_on_bold_roles() -> None:
    """`bold: True` 不能把字号比例变成布尔/混入 ratios（True 在 Python 里是 1）。"""
    from app.services.resume.resume_style import _template_ratios

    for template in RESUME_TEMPLATES:
        defaults = template_role_defaults(template)
        assert isinstance(defaults["name"]["bold"], bool)
        assert isinstance(defaults["name"]["font_scale"], float)
        ratios = _template_ratios(template)
        assert set(ratios) == {
            "name",
            "section_title",
            "entry_title",
            "body",
            "meta",
            "field_label",
        }
        assert all(
            isinstance(value, float) and not isinstance(value, bool) for value in ratios.values()
        )


def test_template_ratios_and_indent_ignore_bool_values(monkeypatch: pytest.MonkeyPatch) -> None:
    """遍历角色基准时显式排除 bool：即使某属性误摆成 True 也不能当成 1.0。"""
    from app.services.resume import resume_style

    monkeypatch.setattr(
        resume_style,
        "template_role_defaults",
        lambda _template: {
            "name": {"font_scale": 1.86, "bold": True},
            "body": {"font_scale": True, "line_height": 1.5, "indent": True},
        },
    )
    assert resume_style._template_ratios("classic") == {"name": 1.86}
    assert resume_style._list_indent_base("classic") == 0.0


def test_explicit_bold_false_role_override_renders_weight_400() -> None:
    """关闭模板默认粗体必须写显式 ``bold: false`` → HTML ``font-weight: 400``；
    未覆盖时一条 CSS 都不多（纸面粗体仍由模板 CSS 决定，默认产物零变化）。"""
    from app.services.resume.resume_style import resolve_style, role_style_css

    for role in ("name", "section_title", "entry_title"):
        style = resolve_style(
            template="classic",
            format_config={"roles": {"version": 1, role: {"bold": False}}},
        )
        assert f'  [data-role="{role}"] {{ font-weight: 400; }}' in role_style_css(style)
    assert role_style_css(resolve_style(template="classic", format_config=None)) == ""
