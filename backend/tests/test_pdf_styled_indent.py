# SPDX-License-Identifier: Apache-2.0
"""DF-8：PDF「带样式字段标签」分支的缩进口径与批量路径对齐。

守卫 ``_styled_indent_mm``：字段 ``indent`` 是**绝对**行首偏移，**不设下限**。
旧实现对 bullet 用了 ``max(indent, li_indent)`` 夹下限，滑杆拖到 0—li_indent 这段时
PDF 纹丝不动（草稿侧负 margin 已放开，两边对不上）。本文件钉住：

- ``indent < li_indent`` 时结果就是 ``gap_mm(indent)``，不被夹到 ``li_indent``；
- 未设置时列表项回落 ``li_indent``、段落块为 0；
- 高于基准的缩进原样保留。
"""

from __future__ import annotations

from app.services.pdf_exporter import resolve_layout
from app.services.pdf_exporter.document_body import _styled_indent_mm
from app.services.resume.resume_style_types import RoleStyle


def _layout():
    return resolve_layout(template="classic", base_px=14.0, format_config=None)


def test_below_baseline_indent_is_not_clamped():
    layout = _layout()
    li_mm = layout.gap_mm(layout.li_indent)
    style = RoleStyle(indent=0.5)

    result = _styled_indent_mm(layout, style, True)

    assert result == layout.gap_mm(0.5)
    # 确认这个值确实落在下限以下——若实现又夹回 li_indent，这条断言会先断在这里。
    assert result < li_mm


def test_unset_indent_falls_back_to_bullet_or_zero():
    layout = _layout()

    assert _styled_indent_mm(layout, None, True) == layout.gap_mm(layout.li_indent)
    assert _styled_indent_mm(layout, None, False) == 0.0


def test_above_baseline_indent_is_kept():
    layout = _layout()
    style = RoleStyle(indent=3.0)

    assert _styled_indent_mm(layout, style, True) == layout.gap_mm(3.0)
