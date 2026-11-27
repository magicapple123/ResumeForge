# SPDX-License-Identifier: Apache-2.0
"""PDF 内容流改写：删掉一个块里的文字算子、把下方内容整体下移（外部简历改字的写侧）。

**为什么必须删算子，而不是"白底盖住"**：只覆盖不删的话旧文字仍留在文本层——搜索、复制、
**ATS 解析**都读得到旧内容，等于改了个寂寞（简历场景是硬伤）。所以这里按 ISO 32000 的
`BT/ET` + `Tm/Td/TJ` 语义重建页面内容流，只移除 `Tj / TJ / ' / "` 这四种**显示文字**的
算子，**绝不碰** `re` / `S` / `Do`——表格线、底纹、图片因此一个字节不动（"挖出白补丁"
正是碰了它们的结果）。

## 位置怎么算（跟 `q/Q`、`cm`、`Tm` 的变换）

* `q` 压栈、`Q` 出栈 CTM；`cm` 右乘当前 CTM（PDF 用行向量，点 × 矩阵）；
* `BT` 把 `Tm` / `Tlm` 重置为单位阵；`Td` / `TD` / `T*` / `Tm` 维护 `Tlm`；
* `'` 与 `"` 先按 `TL` 换行（等价 `T*`）再显示文字；
* 每个显示文字算子的**起点** = `(Tm.e, Tm.f)` 经 CTM 变换。

**判据只看起点**：起点落在块 bbox 内（留 ``BBOX_PADDING``）就整笔删掉。按算子整段估算
终点要每个字体的字宽表，而 Base14 字体没有 `/Widths`，估出来偏大反而漏删；"漏删 / 多删"
都由调用方在写完后**重扫文本层**兜底（漏删或多删都会让守卫失败 → 整体拒绝，不产出坏
PDF）。这条分工是本模块与 ``external_resume_pdf`` 之间最重要的约定。

## 下移

**按每段文字自己的视觉位置判断，而不是按它在内容流里的位置**（2026-11-28 的 P0 事故：
页眉在流里排在正文之后，旧实现"从第一个低于阈值的算子起全改"把页眉一起下移、行基线
打散，块数 30 → 917）。每条"定位算子管辖的连续显示文字"（一个 `Tm` / `Td` / `T*` 之后
的若干 `Tj/TJ/'/"`）作为一段：段内首个显示文字的 `origin.y` 低于阈值就整段移动，同一段
跨阈值两侧时按首个为准并记 `ambiguous_shift`。

移动方式是**改定位算子自己的坐标**，不新增算子：`Tm` 改 f、`Td` / `TD` 改 ty
（差值补上"已写出的基线偏移"`carry`，让相对定位继续接在正确的基线上）；`T*` 没有
可改的操作数，换成一条等价的 `Tm`；`'` / `"` 自带 `T*`，需要改变基线时插一条 `Tm`
并改写为 `Tj` / `Tw Tc Tj`。这样上下两段互不牵连，段与段的相对位置一个字节不变。

**为什么不能"每个显示文字前插一条 Tm"**（第一版实现踩过的坑）：fpdf 这类生成器把
一行字按"一个字形一条 `Tj` + 一条 `Td`"写出来，逐字形插 `Tm` 会让每个字都带独立
文本矩阵——pypdf 的 `extract_text` 据此把每个字判成独立一行，`text_chars` 从 2729
涨到 8136（正文层看起来"碎成一字一行"，与 2026-11-28 事故同形）。改坐标而不是插
算子时，内容流里 `Tm/Td` 的条数与改写前完全一致，文本层提取结果不变。
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from io import BytesIO

from pypdf import PdfReader, PdfWriter
from pypdf.generic import ContentStream, FloatObject

logger = logging.getLogger(__name__)

# 显示文字的四种算子（ISO 32000-1 §9.4.3）。**只有这四种**会被删。
SHOW_TEXT_OPS = (b"Tj", b"TJ", b"'", b'"')
# bbox 容差（pt）：字形 bbox 与算子起点之间有极小的舍入差。
BBOX_PADDING = 1.5
_IDENTITY = (1.0, 0.0, 0.0, 1.0, 0.0, 0.0)


@dataclass(frozen=True)
class ContentRewrite:
    """页面内容流改写结果。"""

    content: bytes
    removed_ops: int
    shifted: bool

    @property
    def changed(self) -> bool:
        return bool(self.removed_ops) or self.shifted


def _mult(left: tuple, right: tuple) -> tuple:
    """矩阵右乘：点先经 ``left`` 再经 ``right``。"""
    a1, b1, c1, d1, e1, f1 = left
    a2, b2, c2, d2, e2, f2 = right
    return (
        a1 * a2 + b1 * c2,
        a1 * b2 + b1 * d2,
        c1 * a2 + d1 * c2,
        c1 * b2 + d1 * d2,
        e1 * a2 + f1 * c2 + e2,
        e1 * b2 + f1 * d2 + f2,
    )


def _translate(x: float, y: float) -> tuple:
    return (1.0, 0.0, 0.0, 1.0, float(x), float(y))


def _as_matrix(operands) -> tuple:
    values = [float(item) for item in operands[:6]]
    return tuple(values)  # type: ignore[return-value]


def _num(operand) -> float:
    try:
        return float(operand)
    except (TypeError, ValueError):
        return 0.0


def _inside_point(
    point: tuple[float, float],
    bbox: tuple[float, float, float, float],
    padding: float,
) -> bool:
    x0, y0, x1, y1 = bbox
    return x0 - padding <= point[0] <= x1 + padding and y0 - padding <= point[1] <= y1 + padding


def _rewrite(
    pdf_bytes: bytes,
    *,
    page_index: int,
    erase_boxes: list[tuple[float, float, float, float]] | None,
    shift_below: tuple[float, float] | None,
) -> ContentRewrite:
    """重建第 ``page_index`` 页（0 基）的内容流。

    ``erase_boxes`` 是**逐行**的 bbox 列表（不是整块的合并 bbox）：块长高以后，两个块
    在竖直方向可能交错，用合并 bbox 删字会顺手把邻块的字删掉。按行带判定就不会。

    ``shift_below`` 是 ``(y 阈值, delta)``：**视觉上** y 小于该阈值（PDF 坐标里更靠下）
    的文字段整体下移 ``delta`` pt，见模块注释「下移」。
    """
    reader = PdfReader(BytesIO(pdf_bytes), strict=False)
    writer = PdfWriter(clone_from=reader)
    if not 0 <= page_index < len(writer.pages):
        raise ValueError(f"页序号越界：{page_index}")
    page = writer.pages[page_index]
    contents = page.get_contents()
    if contents is None:
        return ContentRewrite(content=pdf_bytes, removed_ops=0, shifted=False)

    stream = ContentStream(contents, writer)
    removed = 0
    kept: list[tuple[list, bytes]] = []
    ctm: tuple = _IDENTITY
    stack: list[tuple] = []
    tm: tuple = _IDENTITY
    tlm: tuple = _IDENTITY
    leading = 0.0
    threshold = shift_below[0] if shift_below else 0.0
    wanted_delta = shift_below[1] if shift_below else 0.0
    shifting = shift_below is not None and wanted_delta > 0
    shifted = False
    ambiguous = 0
    unshiftable = 0
    # 已写出的文本行矩阵相对逻辑矩阵的 f 偏移（文本空间单位）：相对定位算子要补上它。
    carry = 0.0
    # 最近一条还没被任何显示文字用掉的定位算子：要不要改它的坐标，等看到首个文字再定。
    pending: tuple[int, bytes, list, float] | None = None
    # 当前这一段（一条定位算子管辖的连续显示文字）在阈值哪一侧；None = 还没遇到文字。
    run_below: bool | None = None

    def local_shift() -> float | None:
        """屏幕上"下移 ``delta``"换算成本地文本矩阵的 f 偏移；不支持纯竖直位移时 None。"""
        d = ctm[3]
        if abs(d) < 1e-6 or abs(ctm[1]) > 1e-6:
            return None
        return -wanted_delta / d

    def shifted_matrix(matrix: tuple, offset: float) -> list:
        return [
            FloatObject(matrix[0]),
            FloatObject(matrix[1]),
            FloatObject(matrix[2]),
            FloatObject(matrix[3]),
            FloatObject(matrix[4]),
            FloatObject(matrix[5] + offset),
        ]

    def apply_shift(below: bool) -> None:
        """把这一段的"移 / 不移"落到待定那条定位算子上（只改坐标，不新增算子）。"""
        nonlocal pending, carry, shifted, unshiftable
        need = local_shift() if below else 0.0
        if need is None:
            unshiftable += 1
            pending = None
            return
        if pending is None:
            # 文字直接跟在 BT 后面，或跟在上一笔文字后面：矩阵没被定位算子改过。
            if need != carry:
                kept.append((shifted_matrix(tm, need), b"Tm"))
                carry = need
        else:
            index, position_op = pending[0], pending[1]
            carried = pending[3]
            if position_op == b"Tm":
                kept[index] = (shifted_matrix(_as_matrix(kept[index][0]), need), b"Tm")
            elif position_op in (b"Td", b"TD"):
                kept[index][0][1] = FloatObject(float(kept[index][0][1]) + need - carried)
            else:  # T* 没有可改的操作数：换成一条等价的绝对 Tm
                kept[index] = (shifted_matrix(tm, need), b"Tm")
            carry = need
            pending = None
        if need:
            shifted = True

    for operands, operator in stream.operations:
        op = operator if isinstance(operator, bytes) else str(operator).encode()
        if op in (b"q", b"Q", b"cm"):
            if op == b"q":
                stack.append(ctm)
            elif op == b"Q":
                ctm = stack.pop() if stack else _IDENTITY
            else:
                ctm = _mult(_as_matrix(operands), ctm)
            kept.append((list(operands), op))
        elif op == b"BT":
            tm = tlm = _IDENTITY
            carry = 0.0
            pending = None
            run_below = None
            kept.append((list(operands), op))
        elif op == b"ET":
            pending = None
            run_below = None
            kept.append((list(operands), op))
        elif op == b"TL":
            leading = _num(operands[0]) if operands else 0.0
            kept.append((list(operands), op))
        elif op in (b"Td", b"TD", b"T*", b"Tm"):
            run_below = None
            if op == b"Td":
                tlm = _mult(_translate(_num(operands[0]), _num(operands[1])), tlm)
                tm = tlm
            elif op == b"TD":
                leading = -_num(operands[1])
                tlm = _mult(_translate(_num(operands[0]), _num(operands[1])), tlm)
                tm = tlm
            elif op == b"T*":
                tlm = _mult(_translate(0.0, -leading), tlm)
                tm = tlm
            else:
                tlm = tm = _as_matrix(operands)
            kept.append((list(operands), op))
            pending = (len(kept) - 1, op, kept[-1][0], carry)
        elif op in SHOW_TEXT_OPS:
            if op in (b"'", b'"'):
                # `'` / `"` 自带换行（T*）：先把逻辑基线挪到下一行，再决定这一行要不要动。
                tlm = _mult(_translate(0.0, -leading), tlm)
                tm = tlm
                origin = _mult(_translate(tm[4], tm[5]), ctm)
                if erase_boxes and any(
                    _inside_point((origin[4], origin[5]), box, BBOX_PADDING)
                    for box in erase_boxes
                ):
                    removed += 1
                    pending = None
                    continue
                below = origin[5] < threshold if shifting else False
                need = local_shift() if below else 0.0
                if need is None:
                    unshiftable += 1
                    need = 0.0
                moved = need != carry
                if moved:
                    kept.append((shifted_matrix(tm, need), b"Tm"))
                    carry = need
                if op == b"'" and moved:
                    # `'` = T* + Tj；T* 已经折进上面那条 Tm 的坐标里。
                    kept.append((list(operands), b"Tj"))
                elif op == b'"' and moved:
                    # `"` = aw Tw ac Tc T* Tj，同样把 T* 折进 Tm。
                    kept.append(([operands[0]], b"Tw"))
                    kept.append(([operands[1]], b"Tc"))
                    kept.append(([operands[2]], b"Tj"))
                else:
                    kept.append((list(operands), op))
                if need:
                    shifted = True
                run_below = below
                pending = None
                continue
            origin = _mult(_translate(tm[4], tm[5]), ctm)
            if erase_boxes and any(
                _inside_point((origin[4], origin[5]), box, BBOX_PADDING) for box in erase_boxes
            ):
                removed += 1
                continue
            if shifting:
                below = origin[5] < threshold
                if run_below is None:
                    run_below = below
                    apply_shift(below)
                elif run_below != below:
                    # 同一段横跨阈值两侧：只能整段移或整段不动，按首个为准（记日志）。
                    ambiguous += 1
            kept.append((list(operands), op))
        else:
            kept.append((list(operands), op))

    if unshiftable:
        raise ValueError("这一页的文字坐标系不支持整体下移（旋转或斜切页面），本次未改动")
    if ambiguous:
        logger.warning("ambiguous_shift page=%s runs=%s（同一段文字横跨下移阈值）", page_index, ambiguous)

    if removed == 0 and not shifted:
        return ContentRewrite(content=pdf_bytes, removed_ops=0, shifted=False)

    stream.operations = kept
    page.replace_contents(stream)
    buffer = BytesIO()
    writer.write(buffer)
    logger.info("页面内容流已改写：page=%s removed=%s shifted=%s", page_index, removed, shifted)
    return ContentRewrite(content=buffer.getvalue(), removed_ops=removed, shifted=shifted)


def erase_block_text(
    pdf_bytes: bytes,
    bbox: tuple[float, float, float, float],
    *,
    page_index: int,
) -> ContentRewrite:
    """删掉落在 ``bbox`` 内的显示文字算子（返回整份新 PDF 的字节）。"""
    return _rewrite(pdf_bytes, page_index=page_index, erase_boxes=[bbox], shift_below=None)


def shift_content_below(
    pdf_bytes: bytes,
    bbox: tuple[float, float, float, float],
    delta: float,
    *,
    page_index: int,
) -> ContentRewrite:
    """把 ``bbox`` 下方（y 更小）的全部内容下移 ``delta`` pt。

    **只在用户点「下移下方内容」时调用**——默认什么都不动（与 Acrobat 的文本框行为一致）。
    """
    if delta <= 0:
        return ContentRewrite(content=pdf_bytes, removed_ops=0, shifted=False)
    return _rewrite(
        pdf_bytes, page_index=page_index, erase_boxes=None, shift_below=(bbox[1], delta)
    )


def erase_and_shift(
    pdf_bytes: bytes,
    boxes: list[tuple[float, float, float, float]],
    *,
    page_index: int,
    delta: float = 0.0,
) -> ContentRewrite:
    """删字与下移一次做完（避免连着两次改写整页内容流）。

    ``boxes`` 逐行传（见 :func:`_rewrite` 的说明）。下移阈值取**首行的底边**：
    块长高之后它的最后一行可能已经压到下方内容上，用"整块底边"当阈值会把下方内容
    算成"在块里"而不移动——那正是用户点「下移」想要解决的情形。
    """
    if not boxes:
        return ContentRewrite(content=pdf_bytes, removed_ops=0, shifted=False)
    threshold = boxes[0][1]
    return _rewrite(
        pdf_bytes,
        page_index=page_index,
        erase_boxes=boxes,
        shift_below=(threshold, delta) if delta > 0 else None,
    )


__all__ = [
    "BBOX_PADDING",
    "SHOW_TEXT_OPS",
    "ContentRewrite",
    "erase_and_shift",
    "erase_block_text",
    "shift_content_below",
]
