# SPDX-License-Identifier: Apache-2.0
"""外部简历 PDF 块级编辑的公共类型与失败码（#5 / #11 / #13）。

这个模块**不依赖**任何 PDF 读写实现，只放 dataclass 与常量，避免
``external_resume_pdf`` / ``external_resume_pdf_document`` /
``external_resume_pdf_measure`` 之间出现循环导入。对外仍由
``external_resume_pdf`` 统一再导出，调用方不需要改 import 路径。
"""

from __future__ import annotations

from dataclasses import dataclass

from .external_resume_pdf_overlay import OverlayLayout

# 块级失败原因码（与读侧的 pdf_* 同一套命名）。
CODE_BLOCK_NOT_FOUND = "pdf_block_not_found"
CODE_BLOCK_NOT_EDITABLE = "pdf_block_not_editable"
CODE_BLOCK_ROTATED = "pdf_block_rotated"
CODE_BLOCK_GLYPHS = "pdf_block_missing_glyphs"
CODE_PAGE_ROTATED = "pdf_page_rotated"
CODE_ERASE_FAILED = "pdf_erase_failed"
CODE_VERIFY_FAILED = "pdf_edit_verify_failed"
# 改字 / 下移之后版面被拆散（块数暴涨或文本层碎成单字行）：不落库，返回固定错误。
CODE_GEOMETRY_DAMAGED = "pdf_geometry_damaged"


@dataclass(frozen=True)
class PageBox:
    """页面尺寸（pt，未旋转的 MediaBox）。"""

    width: float
    height: float


@dataclass(frozen=True)
class BlockView:
    """一个可点选的文本块（接口直接吐这个形状）。"""

    block_id: str
    page: int
    x0: float
    y0: float
    x1: float
    y1: float
    size: float
    leading: float
    align: str
    text: str
    editable: bool
    # 不可编辑的原因码（可编辑时为空串）；前端据此显示"这一块为什么不能改"。
    reason: str = ""


@dataclass(frozen=True)
class BlockDocument:
    """一份 PDF 的切块结果。"""

    page_count: int
    page_sizes: tuple[PageBox, ...]
    blocks: tuple[BlockView, ...]

    @property
    def editable_count(self) -> int:
        return sum(1 for block in self.blocks if block.editable)


@dataclass(frozen=True)
class ReplaceOutcome:
    """一次改字的结果（连同"要不要提醒用户下移"的判定）。"""

    content: bytes
    block_id: str
    page: int
    font_size: float
    scaled: bool
    lines_before: int
    lines_after: int
    # 块高的变化（pt，> 0 = 变高，即向下多占了空间）。
    delta_pt: float
    # 变高后是否会压到下方的其它块（前端据此画红框 + 给「下移」按钮）。
    overflow: bool
    shifted: bool
    # #11：实际字号比例（1.0 = 原字号）与下方可用空间（pt）。
    scale: float = 1.0
    available_pt: float = 0.0


@dataclass(frozen=True)
class BlockBudget:
    """一次「保存前预算」的结果：不写库，只回答放不放得下。"""

    block_id: str
    page: int
    lines_before: int
    lines: int
    delta_pt: float
    overflow: bool
    # 实际字号比例（1.0 = 未缩）；宽度不够时也计入。
    scale: float
    font_size: float
    scaled: bool
    available_pt: float
    # 当前排版之后还能再加几行（按实际行距估算；溢出时为 0）。
    spare_lines: int


@dataclass(frozen=True)
class BlockPlan:
    """``plan_block_text`` 的排版计划（替换与测量共用同一份计算）。"""

    layout: OverlayLayout
    # 垂直自适应选中的档位（render_block_text 的 font_scale）。
    font_scale: float
    scale: float
    available_pt: float
    delta_pt: float
    overflow: bool
    spare_lines: int


__all__ = [
    "BlockBudget",
    "BlockDocument",
    "BlockPlan",
    "BlockView",
    "CODE_BLOCK_GLYPHS",
    "CODE_BLOCK_NOT_EDITABLE",
    "CODE_BLOCK_NOT_FOUND",
    "CODE_BLOCK_ROTATED",
    "CODE_ERASE_FAILED",
    "CODE_GEOMETRY_DAMAGED",
    "CODE_PAGE_ROTATED",
    "CODE_VERIFY_FAILED",
    "PageBox",
    "ReplaceOutcome",
]
