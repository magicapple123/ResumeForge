# SPDX-License-Identifier: Apache-2.0
"""读一份 PDF 并切成可点选的文本块（``analyse`` / ``blocks_of``）。

从 ``external_resume_pdf`` 拆出来，是为了让"读 + 切块"与"改字 + 验收"各自
留在 500 行预算内（#11 加入垂直自适应后主文件超了）。对外仍由前者统一再导出。
"""

from __future__ import annotations

import logging
from io import BytesIO

from pypdf import PdfReader

from .external_resume_pdf_blocks import TextBlock, group_blocks, mark_tabular, split_into_lines
from .external_resume_pdf_scan import PdfEditError, PdfScan, scan_pdf, system_font_charset
from .external_resume_pdf_types import (
    CODE_BLOCK_GLYPHS,
    CODE_BLOCK_NOT_EDITABLE,
    CODE_BLOCK_ROTATED,
    CODE_PAGE_ROTATED,
    BlockDocument,
    BlockView,
    PageBox,
)

logger = logging.getLogger(__name__)


def page_boxes(reader: PdfReader) -> tuple[PageBox, ...]:
    boxes: list[PageBox] = []
    for page in reader.pages:
        box = page.mediabox
        boxes.append(PageBox(width=float(box.width), height=float(box.height)))
    return tuple(boxes)


def block_reason(block: TextBlock, charset: set[str]) -> str:
    """块不可编辑的原因码（可编辑返回空串）。顺序即优先级：先说最不可绕过的。"""
    if block.rotated:
        return CODE_BLOCK_ROTATED
    if not block.text.strip():
        return CODE_BLOCK_NOT_EDITABLE
    if not block.rerenderable(charset):
        return CODE_BLOCK_GLYPHS
    if block.width <= 0 or block.size < 4:
        return CODE_BLOCK_NOT_EDITABLE
    return ""


def blocks_of(scan: PdfScan) -> list[TextBlock]:
    blocks: list[TextBlock] = []
    for index, page_glyphs in enumerate(scan.pages, start=1):
        blocks.extend(group_blocks(mark_tabular(split_into_lines(page_glyphs)), index))
    return blocks


def analyse(pdf_bytes: bytes) -> BlockDocument:
    """切块 + 判可编辑性；不能编辑的文件直接抛 :class:`PdfEditError`。"""
    if has_rotated_page(pdf_bytes):
        raise PdfEditError(
            CODE_PAGE_ROTATED,
            message="这份 PDF 的页面被旋转过，坐标与显示不一致，不支持在线编辑",
        )
    scan = scan_pdf(pdf_bytes)
    reader = PdfReader(BytesIO(pdf_bytes), strict=False)
    charset = system_font_charset()
    views: list[BlockView] = []
    for block in blocks_of(scan):
        reason = block_reason(block, charset)
        views.append(
            BlockView(
                block_id=block.block_id,
                page=block.page,
                x0=round(block.x0, 2),
                y0=round(block.y0, 2),
                x1=round(block.x1, 2),
                y1=round(block.y1, 2),
                size=block.size,
                leading=block.leading,
                align=block.align,
                text=block.text,
                editable=not reason,
                reason=reason,
            )
        )
    document = BlockDocument(
        page_count=scan.page_count,
        page_sizes=page_boxes(reader),
        blocks=tuple(views),
    )
    if document.editable_count == 0:
        raise PdfEditError(
            CODE_BLOCK_NOT_EDITABLE,
            message="这份 PDF 里没有可编辑的文字块（全是图形或旋转文字），不支持在线编辑",
        )
    return document


def has_rotated_page(pdf_bytes: bytes) -> bool:
    try:
        reader = PdfReader(BytesIO(pdf_bytes), strict=False)
        for page in reader.pages:
            rotation = page.get("/Rotate") or 0
            if int(rotate_value(rotation)) % 360 != 0:
                return True
    except Exception:  # noqa: BLE001 - 读不出旋转信息时交给后续解析去报错
        logger.info("读取页面旋转信息失败，按未旋转处理", exc_info=True)
        return False
    return False


def rotate_value(value: object) -> float:
    """`/Rotate` 可能是间接引用或字符串，统一成数字（认不出来按 0 处理）。"""
    getter = getattr(value, "get_object", None)
    raw: object = getter() if callable(getter) else value
    if isinstance(raw, (int, float, str)):
        try:
            return float(raw)
        except ValueError:
            return 0.0
    return 0.0


# 兼容旧内部名字（拆分前主文件里叫 `_blocks_of`）。
_blocks_of = blocks_of
_page_boxes = page_boxes


__all__ = [
    "analyse",
    "blocks_of",
    "has_rotated_page",
    "rotate_value",
]
