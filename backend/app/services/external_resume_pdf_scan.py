# SPDX-License-Identifier: Apache-2.0
"""PDF 读侧：能力探测 + 字形提取（外部简历「覆盖式改字」的前半段）。

三件事，都是**只读**的：

1. **字形提取**（:func:`scan_pdf`）：pypdfium2 逐字取文本与几何，连同字号、基线
   （``FPDFText_GetCharOrigin`` 的 y，不是 bbox 顶边）与旋转角一起交出去。
2. **能力探测**：解析失败 / 加密 / 表单字段 / 没有文本层（扫描件）/ 文字已转曲
   → 抛 :class:`PdfEditError`（带原因码），由接口层转成 4xx。**宁可拒绝，不产出压坏的
   PDF**——这与项目里"登录状态无法判断要说清原因"是同一条原则。
3. **字体能力**：系统 CJK 字体的路径与字符集（导出链与编辑链共用）。

**为什么不再改写 ``/Encoding``**：fpdf2 2.9 用 OTF/CFF 字体导出时，Type0 字体的
``/Encoding`` 是内嵌 CMap 流，且 ``code → CID`` **不是恒等映射**。早先那版会把
``/Encoding`` 直接改写成 ``/Identity-H``（于是 code 直接当 CID），
``/ToUnicode`` 照旧负责 CID → Unicode，看上去"文本等价"——但 ``/W`` 的键是 CID，
映射被抹平后比例宽度字全部查不到、按 1 em 推进，同一条行内 x 逐字累积漂移：
实测自导出件上块宽可达 913pt 而页宽只有 595pt，英文词间空格也恢复不出来。
PDFium 原生就读内嵌 CMap，不需要这条改写；把映射抹平反而会把这个错位强加给新引擎
（实测 PDFium 读归一化副本的漂移与旧引擎逐值同量级）。所以这条路径整段删除，
连同它的 3 个生产调用点。

不在这层做的事：切块（见 ``external_resume_pdf_blocks``）与写回（见
``external_resume_pdf``）。这一层不认识"块"，只认识"字形"。
"""

from __future__ import annotations

import ctypes
import logging
import math
from dataclasses import dataclass, field
from io import BytesIO
from pathlib import Path
from typing import Any

import pypdfium2 as pdfium
import pypdfium2.raw as pdfium_raw
from fontTools.ttLib import TTFont
from pypdf import PdfReader

from .external_resume_pdf_blocks import Glyph

logger = logging.getLogger(__name__)

# 原因码：接口层把它放进 4xx 的 detail 里，前端据此决定"是拒绝还是可以引导"。
CODE_PARSE_FAILED = "pdf_parse_failed"
CODE_ENCRYPTED = "pdf_encrypted"
CODE_FORM_FIELDS = "pdf_form_fields"
CODE_NO_TEXT = "pdf_no_text_layer"
CODE_OUTLINED = "pdf_outlined_text"
CODE_UNSUPPORTED = "pdf_unsupported"

# 面向用户的拒绝文案：说清"为什么不行 + 用户该怎么办"，不写底层异常。
_MESSAGES = {
    CODE_PARSE_FAILED: "这份 PDF 无法解析，不支持在线编辑；请下载后用本地工具修改",
    CODE_ENCRYPTED: "这份 PDF 已加密，不支持在线编辑；请先解除密码后再上传",
    CODE_FORM_FIELDS: "这份 PDF 含表单字段，覆盖式改字会与表单控件冲突，不支持在线编辑",
    CODE_NO_TEXT: "这份 PDF 没有文字层（扫描件或纯图片），不支持在线编辑",
    CODE_OUTLINED: "这份 PDF 的文字已转曲（导出时被转成图形），不支持在线编辑",
    CODE_UNSUPPORTED: "这份 PDF 不支持在线编辑",
}

# 转曲判据：没有字形、却有大量矢量路径算子。
_OUTLINED_PATHS = 50
# PDFium 用这几个码点表示"这里没有可映射的字符"。它们不是正文，混进去会把
# 行/块的字符数算错（真实语料里 PDFium 返回 24253 个字符，其中 6039 个是空白）。
_BLANK_UNICODE = frozenset({"\ufffe", "\ufffd", "\uffff", "\u0000"})
# 页几何读不出来时的兜底：Letter。只在 pypdf 也读不出 mediabox 时才会用到。
_FALLBACK_BOX = (0.0, 0.0, 612.0, 792.0)


class PdfEditError(ValueError):
    """PDF 不能在线编辑（或改不动）。``code`` 给前端，文案直接展示。

    ``message`` 允许调用方自带（编辑链路上的"文字为空""块不存在"这类原因不在读侧），
    不给就用本模块的默认文案；两种情况下 ``str(exc)`` 都是可读的完整句子。
    """

    def __init__(self, code: str, detail: str = "", *, message: str = "") -> None:
        self.code = code
        self.detail = detail
        base = message or _MESSAGES.get(code, _MESSAGES[CODE_UNSUPPORTED])
        super().__init__(f"{base}（{code}{'：' + detail if detail else ''}）")


@dataclass
class PdfScan:
    """一份可编辑 PDF 的读侧结果。"""

    page_count: int = 0
    # 逐页字形（下标 0 = 第 1 页）。
    pages: list[list[Glyph]] = field(default_factory=list)

    @property
    def glyph_count(self) -> int:
        return sum(len(page) for page in self.pages)


def read_reader(data: bytes) -> PdfReader | None:
    """尽力打开 PDF；失败返回 None（调用方按解析失败处理）。"""
    try:
        return PdfReader(BytesIO(data), strict=False)
    except Exception:  # noqa: BLE001 - 坏文件是用户输入，不是程序缺陷
        return None


# --------------------------------------------------------------------------- #
# 坐标与角度对齐
# --------------------------------------------------------------------------- #
def _ctm_of(mediabox: tuple[float, float, float, float], rotate: int) -> tuple[float, ...]:
    """复现 ``PDFPageInterpreter.process_page``（旧读引擎）构造的 ctm。

    PDFium 给的是**未平移、未按 /Rotate 旋转**的 PDF 用户空间；编辑链下游（切块阈值、
    基线、右对齐）用的都是"按 MediaBox 原点平移 + 按 /Rotate 旋转"之后的空间。
    这里把前者换算到后者，换算公式与探针逐值一致（0/90/180/270 四个旋转下自检通过）。
    """
    x0, y0, x1, y1 = mediabox
    if rotate == 90:
        return (0.0, -1.0, 1.0, 0.0, -y0, x1)
    if rotate == 180:
        return (-1.0, 0.0, 0.0, -1.0, x1, y1)
    if rotate == 270:
        return (0.0, 1.0, -1.0, 0.0, y1, -x0)
    return (1.0, 0.0, 0.0, 1.0, -x0, -y0)


def _apply_ctm(ctm: tuple[float, ...], x: float, y: float) -> tuple[float, float]:
    a, b, c, d, e, f = ctm
    return (a * x + c * y + e, b * x + d * y + f)


def _norm_degrees(value: float) -> float:
    """归一到 (-180, 180]。"""
    while value > 180.0:
        value -= 360.0
    while value <= -180.0:
        value += 360.0
    return value


def _page_frame(reader: PdfReader, index: int) -> tuple[tuple[float, float, float, float], int]:
    """取第 ``index`` 页的（mediabox, /Rotate）。

    **必须走 pypdf，不能用 PDFium 的 ``get_mediabox()``**：fpdf2 把 ``/MediaBox`` 挂在
    ``/Pages`` 节点上（PDF 允许继承），而 ``FPDFPage_GetMediaBox`` 只读页字典，读不到就
    回退成 Letter ``612×792``——实测 16 份样本里 9 份读错，含真实语料 3/10（正是本应用
    自己导出的那三份「作品集」）。页尺寸本身用 ``get_size()`` 是对的（0/16 读错），但它
    拿不到**原点**，而 ctm 需要原点。所以页几何一律取 pypdf。
    """
    try:
        page = reader.pages[index]
        box = page.mediabox
        mediabox = (float(box.left), float(box.bottom), float(box.right), float(box.top))
        return mediabox, int(page.rotation or 0)
    except Exception:  # noqa: BLE001 - 页几何读不出来就用兜底，别让整份文件炸掉
        logger.info("读取第 %s 页的页几何失败，按 Letter 兜底", index + 1, exc_info=True)
        return _FALLBACK_BOX, 0


# --------------------------------------------------------------------------- #
# PDFium 逐字取字
# --------------------------------------------------------------------------- #
def _font_size(handle: object, index: int) -> float:
    """``Tf`` 的字号（**未**乘文本矩阵缩放）。"""
    return float(pdfium_raw.FPDFText_GetFontSize(handle, index))


def _matrix_scale(handle: object, index: int) -> float:
    """文本矩阵的缩放 ``hypot(a, b)``：把 ``Tf`` 字号还原成实际字号。

    真实语料里有 7/10 份带 0.75 缩放（``Tf 10.2`` + ``matrix a=d=0.75`` → 实际 7.65pt），
    直接用裸字号会让字号整体偏大 1/0.75，字号一致率只剩 24.67%。
    """
    matrix = pdfium_raw.FS_MATRIX()
    if not pdfium_raw.FPDFText_GetMatrix(handle, index, ctypes.byref(matrix)):
        return 1.0
    scale = math.hypot(float(matrix.a), float(matrix.b))
    return scale if scale > 0.0 else 1.0


def _char_origin(handle: object, index: int) -> tuple[float, float]:
    """字形原点 = 基线起点。"""
    x = ctypes.c_double(0.0)
    y = ctypes.c_double(0.0)
    if not pdfium_raw.FPDFText_GetCharOrigin(handle, index, ctypes.byref(x), ctypes.byref(y)):
        return (0.0, 0.0)
    return (x.value, y.value)


def _loose_box(handle: object, index: int) -> tuple[float, float, float, float]:
    """loose 盒 = ``origin.x → origin.x + advance``，即字形的推进盒（不是 ink 盒）。"""
    rect = pdfium_raw.FS_RECTF()
    if not pdfium_raw.FPDFText_GetLooseCharBox(handle, index, ctypes.byref(rect)):
        return (0.0, 0.0, 0.0, 0.0)
    return (float(rect.left), float(rect.right), float(rect.bottom), float(rect.top))


def _char_angle(handle: object, index: int) -> float:
    """字形旋转角（弧度）。PDFium 不含 /Rotate 的 ctm 旋转，调用方要显式减掉。"""
    return float(pdfium_raw.FPDFText_GetCharAngle(handle, index))


def _glyphs_of(textpage: Any, mediabox: tuple[float, float, float, float], rotate: int):
    """一页字形。空白字、PDFium 自动生成的字符（换行/连字符）与不可映射字符都丢弃。

    ``textpage`` 标成 ``Any`` 而不是 ``object``：pypdfium2 的 ``PdfTextPage`` 没有随包
    发布类型标注，标 ``object`` 会让 pyright 在 ``.raw`` / ``.get_text_range()`` 上报
    "Cannot access attribute"，而这两个成员正是这一层唯一依赖的接口。
    """
    ctm = _ctm_of(mediabox, rotate)
    ctm_angle = math.degrees(math.atan2(ctm[1], ctm[0]))
    handle = textpage.raw
    glyphs: list[Glyph] = []
    for index in range(int(pdfium_raw.FPDFText_CountChars(handle))):
        text = textpage.get_text_range(index, 1)
        if not text:
            code = int(pdfium_raw.FPDFText_GetUnicode(handle, index))
            text = chr(code) if code else ""
        if not text.strip() or text in _BLANK_UNICODE:
            continue
        if int(pdfium_raw.FPDFText_IsGenerated(handle, index)):
            # PDFium 自己插的换行/连字符：原 PDF 里不存在，会把行与块的切分算错。
            continue
        if int(pdfium_raw.FPDFText_HasUnicodeMapError(handle, index)):
            # /ToUnicode 映射失败：取到的是码位而不是字，留着只会污染正文。
            continue
        size = _font_size(handle, index) * _matrix_scale(handle, index)
        if size <= 0.0:
            continue
        origin_x, origin_y = _char_origin(handle, index)
        left, right, bottom, top = _loose_box(handle, index)

        x0, y0 = _apply_ctm(ctm, left, bottom)
        x1, y1 = _apply_ctm(ctm, right, top)
        _baseline_x, baseline = _apply_ctm(ctm, origin_x, origin_y)
        if x1 < x0:
            x0, x1 = x1, x0
        if y1 < y0:
            y0, y1 = y1, y0

        angle = _norm_degrees(math.degrees(_char_angle(handle, index)) - ctm_angle)
        # bbox 顶边按基线口径还原：loose.top 是 ascent 线（与 em 盒差 5.98pt / 8.06pt），
        # 而下游的"字号 ≈ y1 - y0"与行高判断都按 em 盒写的，所以取 y1 = y0 + size。
        glyphs.append(
            Glyph(
                ch=text,
                x0=x0,
                x1=x1,
                y0=y0,
                y1=y0 + size,
                size=size,
                baseline=baseline,
                angle=angle,
            )
        )
    return glyphs


def _page_glyphs(
    data: bytes, frames: list[tuple[tuple[float, float, float, float], int]]
) -> list[list[Glyph]]:
    """整份 PDF 的逐页字形：PDFium 文档只打开一次。"""
    pages: list[list[Glyph]] = []
    document = pdfium.PdfDocument(data)
    try:
        total = len(document)
        for index, (mediabox, rotate) in enumerate(frames):
            if index >= total:
                pages.append([])
                continue
            page = document[index]
            try:
                textpage = page.get_textpage()
                try:
                    pages.append(_glyphs_of(textpage, mediabox, rotate))
                finally:
                    textpage.close()
            finally:
                page.close()
    finally:
        document.close()
    return pages


def _content_stats(reader: PdfReader | None) -> tuple[int, int]:
    """返回（矢量路径算子数, 图像 XObject 数）：区分扫描件与转曲 PDF。"""
    if reader is None:
        return 0, 0
    paths = 0
    images = 0
    for page in reader.pages:
        try:
            contents = page.get_contents()
            if contents is not None:
                raw = contents.get_data() if hasattr(contents, "get_data") else b""
                tokens = raw.split()
                paths += sum(
                    1
                    for token in tokens
                    if token in (b"re", b"S", b"s", b"f", b"F", b"f*", b"B", b"B*", b"b", b"b*")
                )
        except Exception:  # noqa: BLE001 - 内容流坏了就当没有路径，后面还有文本层兜底
            logger.info("读取页面内容流失败（路径统计跳过）", exc_info=True)
        try:
            resources = page.get("/Resources") or {}
            for ref in dict(resources.get("/XObject") or {}).values():
                obj = ref.get_object() if hasattr(ref, "get_object") else ref
                if getattr(obj, "get", lambda *_: None)("/Subtype") == "/Image":
                    images += 1
        except Exception:  # noqa: BLE001
            logger.info("读取页面 XObject 失败（图像统计跳过）", exc_info=True)
    return paths, images


def scan_pdf(data: bytes) -> PdfScan:
    """读一份 PDF 的字形；不能编辑的情形抛 :class:`PdfEditError`。"""
    if not data:
        raise PdfEditError(CODE_PARSE_FAILED, "文件为空")
    reader = read_reader(data)
    if reader is None:
        raise PdfEditError(CODE_PARSE_FAILED, "无法打开 PDF 结构")
    try:
        if reader.is_encrypted:
            raise PdfEditError(CODE_ENCRYPTED)
    except PdfEditError:
        raise
    except Exception as exc:  # noqa: BLE001 - 加密状态读不出来按加密处理（保守）
        raise PdfEditError(CODE_ENCRYPTED, str(exc)[:80]) from exc
    try:
        root = reader.trailer.get("/Root") or {}
        if "/AcroForm" in root:
            raise PdfEditError(CODE_FORM_FIELDS)
    except PdfEditError:
        raise
    except Exception:  # noqa: BLE001 - 读不到根对象不算"有表单"
        logger.info("读取 PDF 根对象失败（表单检测跳过）", exc_info=True)

    try:
        try:
            frames = [_page_frame(reader, index) for index in range(len(reader.pages))]
        except Exception as exc:  # noqa: BLE001 - 页树坏了同样是"这份文件不能用"
            raise PdfEditError(CODE_PARSE_FAILED, f"{type(exc).__name__}") from exc
        pages = _page_glyphs(data, frames)
    except PdfEditError:
        raise
    except Exception as exc:  # noqa: BLE001 - 解析失败一律拒绝，不产出坏 PDF
        raise PdfEditError(CODE_PARSE_FAILED, f"{type(exc).__name__}") from exc

    scan = PdfScan(page_count=len(pages), pages=pages)
    if scan.glyph_count == 0:
        paths, images = _content_stats(reader)
        if images:
            raise PdfEditError(CODE_NO_TEXT, f"{images} 张整页图像")
        if paths > _OUTLINED_PATHS:
            raise PdfEditError(CODE_OUTLINED, f"{paths} 个矢量路径算子、无字形")
        raise PdfEditError(CODE_NO_TEXT, "页面没有可提取的文字")
    return scan


_SYSTEM_CHARSET: set[str] | None = None


def system_font_path() -> Path | None:
    """系统 CJK 字体（与导出链同一套解析：用户字体 → 系统候选 → 内置思源黑体）。"""
    try:
        from .pdf_exporter.fonts import resolve_font_paths

        pair = resolve_font_paths(None)
    except Exception:  # noqa: BLE001 - 字体探测失败不该让整条链路起不来
        logger.warning("系统 CJK 字体探测失败", exc_info=True)
        return None
    if pair is None:
        return None
    path = Path(pair[0])
    return path if path.is_file() else None


def system_font_charset() -> set[str]:
    """系统 CJK 字体能渲染的字符集合（结果缓存；字体文件在进程内不会增减）。

    探测不到字体时返回全集：此时编辑会在写字那一步明确失败（"找不到中文字体"），
    而不是在这里把所有块判成不可编辑——两件事对用户的意思不一样。
    """
    global _SYSTEM_CHARSET
    if _SYSTEM_CHARSET is not None:
        return _SYSTEM_CHARSET
    path = system_font_path()
    if path is None:
        _SYSTEM_CHARSET = set()
        return _SYSTEM_CHARSET
    try:
        # .ttc 是字体集合，取第一个字面（导出链用的也是它）。
        font = TTFont(str(path), fontNumber=0 if path.suffix.lower() == ".ttc" else -1, lazy=True)
        cmap = font.getBestCmap() or {}
        charset = {chr(code) for code in cmap}
        font.close()
    except Exception:  # noqa: BLE001
        logger.warning("解析系统中文字体失败：%s", path, exc_info=True)
        return set()
    _SYSTEM_CHARSET = charset
    return charset


__all__ = [
    "CODE_ENCRYPTED",
    "CODE_FORM_FIELDS",
    "CODE_NO_TEXT",
    "CODE_OUTLINED",
    "CODE_PARSE_FAILED",
    "CODE_UNSUPPORTED",
    "PdfEditError",
    "PdfScan",
    "read_reader",
    "scan_pdf",
    "system_font_charset",
    "system_font_path",
]
