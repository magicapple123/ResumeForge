# SPDX-License-Identifier: Apache-2.0
"""``#13`` 的版面守卫：写入前发现块数暴涨 / 文本层碎成单字行就拒绝。

从 ``external_resume_pdf`` 拆出来，主文件只负责调用。``_verify`` 替换（测试
monkeypatch）仍留在主文件命名空间，所以这条守卫的输入是"验收后的扫描结果"。
"""

from __future__ import annotations

from .external_resume_pdf_blocks import split_into_lines
from .external_resume_pdf_document import blocks_of
from .external_resume_pdf_scan import PdfEditError, PdfScan
from .external_resume_pdf_types import CODE_GEOMETRY_DAMAGED

# 版面守卫阈值：下移后块数超过 `before * 1.2 + 2` 视为几何损坏；
# 正常文档单字符行占比 ≤10%，坏到 >50% 视为文本层碎了；平均行长从 ≥20 骤降到 <3 同理。
_GEOMETRY_BLOCK_TOL = 1.2
_GEOMETRY_BLOCK_ABS = 2
_SINGLE_LINE_OK = 0.1
_SINGLE_LINE_BAD = 0.5
_AVG_LINE_OK = 20.0
_AVG_LINE_BAD = 3.0


def shape_of(scan: PdfScan) -> tuple[int, int, float]:
    """文本层形状粗指标：``(行数, 单字符行数, 平均行长)``。

    2026-11-28 的事故里块数侥幸没看出来的一层是**文本层碎了**：每一行只剩一个字，
    提取文本从 2,729 字涨到 4,465 字。块分组与文本形状两条互补，缺一条都会漏。
    """
    total = 0
    single = 0
    chars = 0
    for glyphs in scan.pages:
        for line in split_into_lines(glyphs):
            text = line.text().strip()
            if not text:
                continue
            total += 1
            chars += len(text)
            if len(text) == 1:
                single += 1
    return total, single, (chars / total if total else 0.0)


def assert_geometry(before: PdfScan, after: PdfScan, *, blocks_before: int, shifted: bool) -> None:
    """写入前的版面守卫：块数暴涨或文本层碎成单字行 → 拒绝，不产出坏 PDF。

    **只在下移时比块数**：普通改字用 ``_verify`` 的字符多重集已经足够强；下移是整段
    几何平移，最容易把行基线打散（这正是 P0 事故的形态）。文本形状两条对两种操作都适用。
    """
    blocks_after = len(blocks_of(after))
    if shifted and blocks_after > blocks_before * _GEOMETRY_BLOCK_TOL + _GEOMETRY_BLOCK_ABS:
        raise PdfEditError(
            CODE_GEOMETRY_DAMAGED,
            f"{blocks_before}->{blocks_after}",
            message="这次下移会打乱版面，已中止（未保存）",
        )
    lines_before, single_before, avg_before = shape_of(before)
    lines_after, single_after, avg_after = shape_of(after)
    if lines_before and lines_after:
        ratio_before = single_before / lines_before
        ratio_after = single_after / lines_after
        if ratio_before <= _SINGLE_LINE_OK and ratio_after > _SINGLE_LINE_BAD:
            raise PdfEditError(
                CODE_GEOMETRY_DAMAGED,
                f"单字行 {ratio_before:.0%}->{ratio_after:.0%}",
                message="这次改动会把文本层拆成单字行，已中止（未保存）",
            )
        if avg_before >= _AVG_LINE_OK and avg_after < _AVG_LINE_BAD:
            raise PdfEditError(
                CODE_GEOMETRY_DAMAGED,
                f"平均行长 {avg_before:.1f}->{avg_after:.1f}",
                message="这次改动会把文本层拆成单字行，已中止（未保存）",
            )


__all__ = ["assert_geometry", "shape_of"]
