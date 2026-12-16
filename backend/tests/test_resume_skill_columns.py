# SPDX-License-Identifier: Apache-2.0
"""技能「每行个数」与长条目分组（#6 / §10.6）。

口径唯一实现是 `app.services.resume.skill_layout`：长条目判定、生效列数、行组装箱；
HTML 规划层 / PDF / Word 三处读同一份结果。本文件钉：

1. `skill_columns` 仍是合法格式配置（1–4）；
2. `format_css` 不再产出 `--skill-columns` 变量或 `.skill-list li { max-width }` 限宽；
3. planner 把短标签按每行最多 N 个装箱、长条目独占整行；scholar 未设默认 3、其余流式；
4. HTML 渲染：每个标签行一个 `ul.skill-list`，长条目是 `.skill-long` 整行正文块。
"""

from __future__ import annotations

import copy
import re

from app.services.exporter import render_html
from app.services.pdf_exporter.layout import resolve_layout
from app.services.resume.document_plan import build_document_plan
from app.services.resume.resume_template_format import format_css
from tests.document_export_samples import make_document

#: 长条目样例：全角字符占 2 半角单位，30 个全角字 = 60 半角，超过 40 阈值。
_LONG_SKILL = "熟练使用各类专业软件并能独立完成复杂项目交付与客户沟通"


def _doc_with_skills(skills: list[str]) -> dict:
    """构造一份只替换技能板块条目的 v2 文档（dict；可直接交给 planner / exporter）。"""
    doc = copy.deepcopy(make_document())
    entries = []
    for index, name in enumerate(skills):
        entries.append(
            {
                "id": f"ob_skl{index:06d}",
                "items": [
                    {
                        "kind": "field",
                        "id": f"it_skl{index:06d}",
                        "key": "name",
                        "value": name,
                        "placement": "body",
                        "show_label": False,
                    }
                ],
            }
        )
    for section in doc["sections"]:
        if section["key"] == "skills":
            section["entries"] = entries
    return doc


def _skills_section(plan):
    return next(section for section in plan.sections if section.key == "skills")


# ===== 1. 格式配置仍是合法键，范围 1–4 =====


def test_validated_format_config_clamps_skill_columns():
    """用户选 1–4 原样保留；越界值被夹紧（与前端分段控件 1/2/3/4 一致）。"""
    from app.services.resume.resume_template_format import validated_format_config

    for value in (1, 2, 3, 4):
        assert validated_format_config({"skill_columns": value})["skill_columns"] == value
    assert validated_format_config({"skill_columns": 9})["skill_columns"] == 4
    assert validated_format_config({"skill_columns": 0})["skill_columns"] == 1


# ===== 2. format_css 不再产出限宽规则 =====


def test_format_css_omits_skill_width_rules():
    """技能每行个数由 planner 分组表达，CSS 不写 `--skill-columns` 变量，也不压标签宽度。"""
    css = format_css({"skill_columns": 3})
    assert "--skill-columns" not in css
    assert "skill-list" not in css
    assert "max-width" not in css
    # 未设这个键时不产出任何技能规则。
    assert "skill" not in format_css({})


# ===== 3. planner 分组 =====


def test_plan_groups_short_tags_per_row():
    """5 个短标签、每行 2 个 → 2/2/1 三个标签组。"""
    doc = _doc_with_skills(["A", "B", "C", "D", "E"])
    plan = build_document_plan(doc, {"skill_columns": 2}, template="classic")
    groups = _skills_section(plan).skill_groups
    assert [len(group.rows) for group in groups] == [2, 2, 1]
    assert all(group.kind == "tags" for group in groups)


def test_plan_groups_long_entry_as_its_own_group():
    """长条目先结束当前标签行、单独成组，不占 N 配额；顺序保持不变。"""
    doc = _doc_with_skills(["A", _LONG_SKILL, "B"])
    plan = build_document_plan(doc, {"skill_columns": 2}, template="classic")
    groups = _skills_section(plan).skill_groups
    assert [group.kind for group in groups] == ["tags", "long", "tags"]
    long_text = "".join(segment.text for cell in groups[1].rows[0] for segment in cell.segments)
    assert long_text == _LONG_SKILL


def test_plan_scholar_defaults_to_three_columns():
    """scholar 未设 `skill_columns` 时默认 3 个一行（5 个 → 3/2）。"""
    doc = _doc_with_skills(["A", "B", "C", "D", "E"])
    plan = build_document_plan(doc, None, template="scholar")
    groups = _skills_section(plan).skill_groups
    assert [len(group.rows) for group in groups] == [3, 2]


def test_plan_classic_defaults_flow_single_group():
    """其余模板未设时自然流式：短标签归入同一个标签组，不按每行 N 个拆分。"""
    doc = _doc_with_skills(["A", "B", "C"])
    plan = build_document_plan(doc, None, template="classic")
    groups = _skills_section(plan).skill_groups
    assert len(groups) == 1
    assert groups[0].kind == "tags"
    assert len(groups[0].rows) == 3


def test_layout_keeps_user_columns_and_template_tag_columns():
    """layout 仍分别保留用户覆盖（skill_columns）与模板默认（tag_columns），不互相覆盖。"""
    layout = resolve_layout(
        template="scholar",
        base_px=14.0,
        format_config={"skill_columns": 4},
        margin_mm=12.0,
    )
    assert layout.skill_columns == 4
    assert layout.tag_columns == 3


# ===== 4. HTML 渲染 =====


def test_html_renders_tag_groups_and_long_block():
    """每个标签行一个 `ul.skill-list`；长条目是 `.skill-long` 整行正文块；无 CSS 限宽。"""
    doc = _doc_with_skills(["Python", "SQL", _LONG_SKILL])
    html = render_html(doc, template="classic", format_config={"skill_columns": 2})

    # 短标签一行（Python / SQL），长条目一个整行块。
    assert html.count('class="skill-list"') == 1
    assert 'class="skill-long"' in html

    compact = re.sub(r"\s+", " ", html)
    assert "--skill-columns" not in compact
    assert "skill-list li { max-width" not in compact
