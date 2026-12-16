# SPDX-License-Identifier: Apache-2.0
"""PDF 长技能条目：整行正文段落，不套标签外框。

从 `skill_tags.py` 拆出的原因：该文件已贴 500 行预算，长条目是与"标签形状绘制"
正交的一条出口——它不画胶囊/描边/项目符号，只按正文样式排一整行。分组口径（哪条算长
条目）由 `resume.skill_layout` 判定，本模块只负责绘制。
"""

from __future__ import annotations

from typing import TYPE_CHECKING

from fpdf.enums import XPos, YPos

from .fonts import FONT_FAMILY
from .layout import _PX_TO_PT

if TYPE_CHECKING:  # pragma: no cover - 只为类型检查，运行时不能真导入 canvas（会循环导入）
    from .canvas import _ResumePDF


def draw_long_entry(
    pdf: _ResumePDF,
    text: str,
    base: float,
    text_color: tuple[int, int, int],
) -> None:
    """长技能条目：整行正文段落，不套标签外框。

    字号跟随正文（不是标签比例），行距与正文一致；宽度按整栏，允许自然折行，不强行截断。
    """
    size_px = base
    pdf.set_font(FONT_FAMILY, "", size_px * _PX_TO_PT)
    pdf.set_text_color(*text_color)
    pdf.set_x(pdf.frame_left)
    pdf.multi_cell(
        pdf.frame_width,
        pdf.line_advance(size_px),
        text,
        align="L",
        new_x=XPos.LMARGIN,
        new_y=YPos.NEXT,
    )
