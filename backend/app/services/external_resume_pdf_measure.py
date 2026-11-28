# SPDX-License-Identifier: Apache-2.0
"""``#11`` 的保存前预算：垂直自适应 + 「还能写几行」，只读不写库。

**一处排版逻辑**：``plan_block_text`` 同时被 ``replace_block``（保存）与
``measure_block``（预算）调用，避免"预算说放得下、保存却溢出"。拆成独立模块
是为了让主文件留在 500 行预算内。
"""

from __future__ import annotations

from .external_resume_pdf_blocks import TextBlock
from .external_resume_pdf_document import analyse, blocks_of
from .external_resume_pdf_overlay import MAX_BLOCK_TEXT_CHARS, render_block_text
from .external_resume_pdf_scan import PdfEditError, scan_pdf, system_font_charset
from .external_resume_pdf_types import (
    CODE_BLOCK_GLYPHS,
    CODE_BLOCK_NOT_EDITABLE,
    CODE_BLOCK_NOT_FOUND,
    BlockBudget,
    BlockPlan,
    PageBox,
)

# 水平方向的交叠容差（pt）：同一水平带的块不算"下方"。
_GEOMETRY_TOL = 1.0
# 垂直自适应的字号档位：从原字号开始逐档缩，最多缩 15%。
_VERTICAL_SCALES = (1.0, 0.97, 0.94, 0.91, 0.88, 0.85)
# 没有下方块时，页面底部至少留出的安全边距（pt）。
_PAGE_BOTTOM_MARGIN = 18.0


def below_blocks(block: TextBlock, same_page_blocks: list[TextBlock]) -> list[TextBlock]:
    """同页、横向交叠、视觉上位于本块下方的块（最近的边界决定可用空间）。"""
    return [
        other
        for other in same_page_blocks
        if other.block_id != block.block_id
        and other.x1 > block.x0
        and other.x0 < block.x1
        and other.y1 <= block.y0 + _GEOMETRY_TOL
    ]


def available_pt(block: TextBlock, same_page_blocks: list[TextBlock], page_box: PageBox) -> float:
    """本块底部到最近下方块顶边（没有下方块时到页底安全边距）的距离。"""
    below = below_blocks(block, same_page_blocks)
    if below:
        return max(0.0, block.y0 - max(other.y1 for other in below))
    return max(0.0, min(block.y0, page_box.height) - _PAGE_BOTTOM_MARGIN)


def new_bottom(block: TextBlock, layout) -> float:
    """新排版的最低点估计：末行基线再往下留 0.3 个字号（字形下缘）。"""
    return min(block.y0, layout.last_baseline - layout.font_size * 0.3)


def plan_block_text(
    block: TextBlock,
    new_text: str,
    *,
    same_page_blocks: list[TextBlock],
    page_box: PageBox,
) -> BlockPlan:
    """垂直自适应：从原字号开始逐档缩，选第一个放得下的档位（#11）。

    全都不满足时回到 1.0 并如实报 overflow，不要拿 0.85 硬缩成"又小又溢出"。
    """
    available = round(available_pt(block, same_page_blocks, page_box), 2)
    fallback: BlockPlan | None = None
    for font_scale in _VERTICAL_SCALES:
        layout = render_block_text(
            block,
            new_text,
            page_width=page_box.width,
            page_height=page_box.height,
            font_scale=font_scale,
            emit_content=False,
        )
        bottom = new_bottom(block, layout)
        delta = round(max(0.0, block.y0 - bottom), 2)
        overflow = delta > available + 0.01
        plan = BlockPlan(
            layout=layout,
            font_scale=font_scale,
            scale=round(layout.font_size / max(block.size, 1.0), 3),
            available_pt=available,
            delta_pt=delta,
            overflow=overflow,
            spare_lines=0,
        )
        if fallback is None:
            fallback = plan
        if not overflow:
            fallback = plan
            break
    assert fallback is not None  # _VERTICAL_SCALES 非空
    if fallback.overflow:
        return fallback
    leading = max(fallback.layout.leading, 1.0)
    spare = int(max(0.0, available - fallback.delta_pt) // leading)
    return BlockPlan(
        layout=fallback.layout,
        font_scale=fallback.font_scale,
        scale=fallback.scale,
        available_pt=fallback.available_pt,
        delta_pt=fallback.delta_pt,
        overflow=fallback.overflow,
        spare_lines=spare,
    )


def measure_block(pdf_bytes: bytes, block_id: str, new_text: str) -> BlockBudget:
    """保存前预算（只读）：返回行数 / 需要下移多少 / 是否缩字号 / 还能再写几行。

    这是"输入时就知道放不放得下"的唯一入口，**不写库、不建版本**。
    """
    document = analyse(pdf_bytes)
    target = next((block for block in document.blocks if block.block_id == block_id), None)
    if target is None:
        raise PdfEditError(
            CODE_BLOCK_NOT_FOUND, block_id, message="这一块已经不存在了，请刷新后重试"
        )
    if not target.editable:
        raise PdfEditError(
            target.reason or CODE_BLOCK_NOT_EDITABLE,
            block_id,
            message="这一块不能在线编辑（旋转 / 倾斜 / 含系统字体渲染不出的字）",
        )
    if len(new_text) > MAX_BLOCK_TEXT_CHARS:
        raise PdfEditError(
            "pdf_text_too_long",
            f"{len(new_text)} 字",
            message=f"单块最多 {MAX_BLOCK_TEXT_CHARS} 字，请分几块改",
        )
    charset = system_font_charset()
    missing = sorted({ch for ch in new_text if not ch.isspace() and ch not in charset})
    if missing:
        raise PdfEditError(
            CODE_BLOCK_GLYPHS,
            "".join(missing[:10]),
            message="新文字里有系统字体渲染不出的字，请换掉这些字",
        )

    scan = scan_pdf(pdf_bytes)
    blocks = blocks_of(scan)
    block = next(item for item in blocks if item.block_id == block_id)
    box = document.page_sizes[target.page - 1]
    plan = plan_block_text(
        block,
        new_text,
        same_page_blocks=[item for item in blocks if item.page == block.page],
        page_box=box,
    )
    return BlockBudget(
        block_id=block_id,
        page=target.page,
        lines_before=len(block.lines),
        lines=plan.layout.lines,
        delta_pt=plan.delta_pt,
        overflow=plan.overflow,
        scale=plan.scale,
        font_size=plan.layout.font_size,
        scaled=plan.layout.scaled,
        available_pt=plan.available_pt,
        spare_lines=plan.spare_lines,
    )


__all__ = [
    "available_pt",
    "below_blocks",
    "measure_block",
    "plan_block_text",
]
