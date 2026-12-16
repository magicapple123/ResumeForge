# SPDX-License-Identifier: Apache-2.0
"""逐页预览的纯几何与清单编码（#12 从 `preview_pages.py` 拆出，守住 500 行预算）。

这里不碰文件系统、不持有 PDFium 锁：只做「页盒点尺寸 → 像素尺寸」的换算与 manifest
JSON 编码。调用方（`preview_pages.py`）把**当时的**上限常量与文档打开函数传进来，
这样测试里对 `preview_pages.MAX_LONG_EDGE_PX` / `_open_document` 的 monkeypatch 仍然生效。
"""

from __future__ import annotations

import json
import math
from collections.abc import Callable
from typing import Protocol


class SizedDocument(Protocol):
    """只用到的三件事：页数、第 i 页的点尺寸、关闭句柄。

    参数名 `i` 与 `close()` 返回 `object` 是照 pypdfium2 的 `PdfDocument` 标注写的：
    协议兼容按位置参数名与返回类型判定，写成 `index` / `-> None` 会让真实句柄对不上。
    """

    def __len__(self) -> int: ...

    def __getitem__(self, i: int) -> SizedPage: ...

    def close(self) -> object: ...


class SizedPage(Protocol):
    def get_size(self) -> tuple[float, float]: ...


def render_scale(
    width_pt: float, height_pt: float, target_px: float, max_long_edge_px: int
) -> float:
    """目标像素宽 / 页面点宽 = 需要的缩放系数；再按长边上限收敛。"""
    scale = target_px / width_pt if width_pt else 1.0
    long_edge_pt = max(width_pt, height_pt)
    if long_edge_pt:
        scale = min(scale, max_long_edge_px / long_edge_pt)
    return scale


def pixel_size(
    width_pt: float, height_pt: float, target_px: float, max_long_edge_px: int
) -> tuple[int, int]:
    """由 PDF 页盒直接算出像素尺寸（不渲染）。

    pypdfium2 的位图宽高是 ``ceil(点尺寸 × scale)``（实测 900 CSS 宽 / dpr 3 的长边封顶
    场景：595.28pt × 3.5634 → 2122 而不是四舍五入的 2121），这里保持同一取整规则；
    `test_resume_preview_pages` 有一条断言把它与真实渲染输出钉在一起。
    """
    scale = render_scale(width_pt, height_pt, target_px, max_long_edge_px)
    return max(1, math.ceil(width_pt * scale)), max(1, math.ceil(height_pt * scale))


def measure_page_sizes(
    pdf_bytes: bytes,
    *,
    target_px: float,
    max_long_edge_px: int,
    open_document: Callable[[bytes], SizedDocument],
) -> list[tuple[int, int]]:
    """读每页页盒，算出**全部页**的像素尺寸（不渲染位图）。

    :raises ValueError: 文档里一页都没有。
    """
    document = open_document(pdf_bytes)
    try:
        count = len(document)
        if count == 0:
            raise ValueError("导出 PDF 里没有页面")
        sizes: list[tuple[int, int]] = []
        for index in range(count):
            width_pt, height_pt = document[index].get_size()
            sizes.append(pixel_size(width_pt, height_pt, target_px, max_long_edge_px))
        return sizes
    finally:
        document.close()


def encode_manifest(
    *,
    version: int,
    width: int,
    dpr: float,
    sizes: list[tuple[int, int]],
    rendered: tuple[int, ...],
) -> bytes:
    """manifest 的字节表示：全部页尺寸 + 已经落盘的页号（`rendered`）。"""
    manifest = {
        "version": version,
        "width": width,
        "dpr": dpr,
        "pages": [
            {"index": index, "width": width_px, "height": height_px}
            for index, (width_px, height_px) in enumerate(sizes)
        ],
        "rendered": list(rendered),
    }
    return json.dumps(manifest, ensure_ascii=False).encode("utf-8")
