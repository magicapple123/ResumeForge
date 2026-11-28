# SPDX-License-Identifier: Apache-2.0
"""外部简历 PDF 的块级编辑：列块、改一块、可选下移（`#5` 的对外立面）。

三件事，串起来就是一次编辑：

1. :func:`analyse` —— 读一份 PDF，切出可点选的文本块（读侧实现已拆到
   ``external_resume_pdf_document``）。
2. :func:`replace_block` —— 删掉该块旧的**显示文字算子**（``external_resume_pdf_erase``，
   只删字不碰线条图片）→ 用系统 CJK 字体按原块宽度/字号/行距/对齐重新断行画成透明覆盖层
   （``external_resume_pdf_overlay``）→ ``merge_page`` 合到原页。垂直自适应与预算在
   ``external_resume_pdf_measure``，版面守卫在 ``external_resume_pdf_geometry``。
3. 写完**必须验收**（:func:`_verify`）：页数不变、块内文本层是新字、同页其它块的文字
   一个不少。任一不满足就抛错、**不产出 PDF**——"看起来成功但压花了"是这里最不能接受的
   结果，与项目里"登录状态无法判断要说清原因"同一条原则。

**改字能力边界（写进接口文档，不承诺做不到的）**：只支持水平正向文本、单页内的块；
扫描件 / 转曲 / 旋转 / 加密 / 表单页在比这更早的一层就明确拒绝了。行数变多时按垂直
自适应优先缩字号；仍放不下且有下方内容时，只有调用方显式给 ``shift_below`` 才下移。
"""

from __future__ import annotations

import logging
from collections import Counter
from io import BytesIO

from pypdf import PdfReader, PdfWriter

from .external_resume_pdf_blocks import TextBlock
from .external_resume_pdf_document import (
    analyse,
    blocks_of,
    has_rotated_page,
    page_boxes,
)
from .external_resume_pdf_erase import erase_and_shift
from .external_resume_pdf_geometry import assert_geometry
from .external_resume_pdf_measure import measure_block, plan_block_text
from .external_resume_pdf_overlay import render_block_text
from .external_resume_pdf_scan import (
    CODE_NO_TEXT,
    PdfEditError,
    PdfScan,
    scan_pdf,
    system_font_charset,
)
from .external_resume_pdf_types import (
    CODE_BLOCK_GLYPHS,
    CODE_BLOCK_NOT_EDITABLE,
    CODE_BLOCK_NOT_FOUND,
    CODE_BLOCK_ROTATED,
    CODE_ERASE_FAILED,
    CODE_PAGE_ROTATED,
    CODE_VERIFY_FAILED,
    BlockBudget,
    BlockDocument,
    BlockPlan,
    BlockView,
    PageBox,
    ReplaceOutcome,
)

logger = logging.getLogger(__name__)

# 一次编辑后的比对容差（pt）：覆盖层与原块的位置差在 1pt 内都算对齐。
_GEOMETRY_TOL = 1.0
# 判定"这一笔旧字删干净了"的容差（pt）。
_ERASE_TOL = 1.0


def _merge_overlay(pdf_bytes: bytes, page_index: int, overlay: bytes) -> bytes:
    """把覆盖层合到指定页（`clone_from` 保证页面归属 writer，避免弃用告警）。"""
    reader = PdfReader(BytesIO(pdf_bytes), strict=False)
    writer = PdfWriter(clone_from=reader)
    stamp = PdfReader(BytesIO(overlay), strict=False).pages[0]
    writer.pages[page_index].merge_page(stamp)
    buffer = BytesIO()
    writer.write(buffer)
    return buffer.getvalue()


def _page_text(page_glyphs) -> str:
    return "".join(glyph.ch for glyph in page_glyphs)


def _verify(
    content: bytes,
    *,
    before_text: str,
    old_text: str,
    new_text: str,
    page_count: int,
) -> PdfScan:
    """写完之后的硬验收：页数不变，且整页字符**逐字**等于"原页 − 旧块 + 新块"。

    **为什么按字符计数验，而不按"新文字是否连续出现在整页文本里"验**：新文字换行后
    可能落到原 bbox 下方，甚至与下一块的行带交错（这正是要给用户红框警告的情形）。
    那时整页文本的顺序是"新块的前几行 → 邻块 → 新块的后几行"，任何"整段连续包含"的
    断言都会假红。改成字符多重集比对后，这条断言反而更强：它同时证明了旧字已不在
    文本层、新字一个不少、其余内容一个不多不少（被挖掉的表格文字、丢掉的邻块都会露馅）。
    """
    scan = scan_pdf(content)
    if scan.page_count != page_count:
        raise PdfEditError(CODE_VERIFY_FAILED, f"页数 {page_count}→{scan.page_count}")
    after = Counter("".join("".join(_page_text(page) for page in scan.pages).split()))
    expected = (
        Counter("".join(before_text.split()))
        - Counter("".join(old_text.split()))
        + Counter("".join(new_text.split()))
    )
    if after == expected:
        return scan
    missing = expected - after
    extra = after - expected
    detail = []
    if missing:
        detail.append("少了 " + "".join(sorted(missing.elements()))[:20])
    if extra:
        detail.append("多了 " + "".join(sorted(extra.elements()))[:20])
    raise PdfEditError(CODE_VERIFY_FAILED, "；".join(detail))


def _assert_erased(content: bytes, block: TextBlock) -> None:
    """删算子那一步之后，原块的每一行都**不能再有字形**。

    这是"旧文字真的没了"最直接的证据：覆盖层的字在合并之前根本不存在，所以此时块内
    只要还有字，就一定是没删掉的旧字。漏删会让搜索 / 复制 / ATS 读到旧内容，是这条
    链路上最不能接受的失败。
    """
    try:
        scan = scan_pdf(content)
    except PdfEditError as exc:
        if exc.code == CODE_NO_TEXT:
            # 整页文字都被删光了：这正是"删干净"的极端情形，不是失败。
            return
        raise
    if block.page > len(scan.pages):
        return
    leftover: list[str] = []
    for glyph in scan.pages[block.page - 1]:
        for line in block.lines:
            if (
                line.x0 - _ERASE_TOL <= glyph.x0
                and glyph.x1 <= line.x1 + _ERASE_TOL
                and line.y0 - _ERASE_TOL <= glyph.y0
                and glyph.y1 <= line.y1 + _ERASE_TOL
            ):
                leftover.append(glyph.ch)
                break
    if leftover:
        raise PdfEditError(
            CODE_ERASE_FAILED,
            f"残留 {len(leftover)} 个字形：{''.join(leftover)[:20]}",
            message="旧文字没能从文本层删干净，为避免改完还能被搜到，本次未保存",
        )


def replace_block(
    pdf_bytes: bytes,
    block_id: str,
    new_text: str,
    *,
    shift_below: float = 0.0,
) -> ReplaceOutcome:
    """把 ``block_id`` 这一块的文字改成 ``new_text``（其余版式不动）。

    ``shift_below`` 只有在用户确认「下移并保存」时才传（>0），默认 0 = 什么都不动。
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
    charset = system_font_charset()
    missing = sorted({ch for ch in new_text if not ch.isspace() and ch not in charset})
    if missing:
        raise PdfEditError(
            CODE_BLOCK_GLYPHS,
            "".join(missing[:10]),
            message="新文字里有系统字体渲染不出的字，请换掉这些字",
        )
    if "".join(new_text.split()) == "".join(target.text.split()) and shift_below <= 0:
        # 文字没变、也不下移：再写一版只会多一条空历史，还让"删旧字"这一步无从验收。
        # 但"同文 + 下移"是合法的一次操作——界面上「下移下方内容」就是在已经改完字之后，
        # 拿同样的文字再提交一次并带上 delta，那一次必须放行。
        raise PdfEditError(
            CODE_BLOCK_NOT_EDITABLE, block_id, message="新文字与原文字相同，没有需要保存的修改"
        )

    scan = scan_pdf(pdf_bytes)
    blocks = blocks_of(scan)
    block = next(item for item in blocks if item.block_id == block_id)
    box = document.page_sizes[target.page - 1]
    same_page = [item for item in blocks if item.page == block.page]
    plan = plan_block_text(
        block,
        new_text,
        same_page_blocks=same_page,
        page_box=box,
    )
    # 预算阶段只算行与几何（不生成字节）；选中档位后这里只渲染一次真正要合并的覆盖层。
    layout = render_block_text(
        block,
        new_text,
        page_width=box.width,
        page_height=box.height,
        font_scale=plan.font_scale,
    )

    rewritten = erase_and_shift(
        pdf_bytes,
        [(line.x0, line.y0, line.x1, line.y1) for line in block.lines],
        page_index=target.page - 1,
        delta=shift_below,
    )
    if rewritten.removed_ops == 0:
        raise PdfEditError(
            CODE_ERASE_FAILED,
            block_id,
            message="没能在这块文字上定位到可删除的文字算子，为避免压坏原文已中止",
        )
    _assert_erased(rewritten.content, block)
    content = _merge_overlay(rewritten.content, target.page - 1, layout.content)
    after_scan = _verify(
        content,
        before_text="".join(_page_text(page) for page in scan.pages),
        old_text=block.text,
        new_text=new_text,
        page_count=document.page_count,
    )
    assert_geometry(scan, after_scan, blocks_before=len(blocks), shifted=rewritten.shifted)

    # 溢出以预算为准（与 measure 同一份计算）；用户确认下移且位移够时就不再报溢出，
    # 避免"已经下移保存成功、红框还挂着"的矛盾状态。
    overflow = plan.overflow and shift_below + _GEOMETRY_TOL < plan.delta_pt
    outcome = ReplaceOutcome(
        content=content,
        block_id=block_id,
        page=target.page,
        font_size=layout.font_size,
        scaled=layout.scaled,
        lines_before=len(block.lines),
        lines_after=layout.lines,
        delta_pt=plan.delta_pt,
        overflow=overflow,
        shifted=rewritten.shifted,
        scale=plan.scale,
        available_pt=plan.available_pt,
    )
    logger.info(
        "外部简历 PDF 改字成功 block=%s page=%s lines=%s→%s delta=%.1f",
        block_id,
        target.page,
        outcome.lines_before,
        outcome.lines_after,
        outcome.delta_pt,
    )
    return outcome


# 拆分前测试/调用方可能引用这些内部名字：保留别名，行为不变。
_blocks_of = blocks_of
_page_boxes = page_boxes
_assert_geometry = assert_geometry
_has_rotated_page = has_rotated_page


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
    "CODE_PAGE_ROTATED",
    "CODE_VERIFY_FAILED",
    "PageBox",
    "ReplaceOutcome",
    "analyse",
    "measure_block",
    "plan_block_text",
    "replace_block",
]
