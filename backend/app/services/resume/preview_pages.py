# SPDX-License-Identifier: Apache-2.0
"""精确预览的**逐页位图**（P3-2）：把导出 PDF 光栅化成 WebP，交给前端用 `<img>` 逐页铺开。

- 分辨率口径：`width × dpr × 1.5`，单页长边封顶 `MAX_LONG_EDGE_PX`。**别再往 2× 调回去**。
- 不复用 `services/pdf_page_images.py`（那是给模型视觉用的 150DPI / 长边 1600px，屏幕上看糊）。
- 并发：PDFium 不支持并发，整趟渲染走 `pdfium_guard.run_locked` 共用进程锁，逐页串行。
- 缓存：落在系统临时目录（`%TEMP%/resumeforge-preview-pages/<token>/`），不进数据集、不进备份。
  token = `sha256(PDF 字节 + 宽高桶 + 超采样倍数)`，内容或版式一变 token 就变，无需失效逻辑；
  宽高分桶（宽 64px、dpr 0.25），**前端 `previewPages.ts::previewWidthBucket` 必须用同一个 64**。
  LRU（OrderedDict + 条数/总字节上限 + 整目录回收）与 `services/pdf_preview_cache.py` 同一套。
- 写盘一律先写临时文件再 `os.replace`，避免半张图被 GET 到。

#12 起 `prepare_preview_pages` 只同步渲染第 0 页并给出全部页尺寸，其余页由
`ensure_preview_page` 在对应 `<img>` 首次被请求时按需渲染（manifest 的 `rendered` 记账）。
"""

from __future__ import annotations

import contextlib
import hashlib
import io
import json
import logging
import os
import re
import shutil
import tempfile
import threading
from collections import OrderedDict
from dataclasses import dataclass
from pathlib import Path
from typing import cast

import pypdfium2 as pdfium

from app.services.pdfium_guard import run_locked
from app.services.resume.preview_page_geometry import (
    encode_manifest,
    measure_page_sizes,
    render_scale,
)

logger = logging.getLogger(__name__)

# 1.5× 超采样（#23 P1）。改这一项 token 指纹自动跟着变（已折进 page_token）。
RENDER_SUPERSAMPLE = 1.5
# 单页位图长边上限（px）。
MAX_LONG_EDGE_PX = 3000
# WebP 质量/档位（#23 P1）：82 + method 2 在 A4 文字页上肉眼无差、编码更快。
WEBP_QUALITY = 82
WEBP_METHOD = 2
# 宽度分桶 64px（#23 P3）：**前端 `previewWidthBucket` 必须同值**。
WIDTH_BUCKET_PX = 64
DPR_BUCKET = 0.25
MIN_DPR = 1.0
MAX_DPR = 3.0
# 最多留几组 token；#12 起再加总字节上限（按条数挡不住"页面越来越多"）。
MAX_TOKENS = 12
MAX_CACHE_BYTES = 64 * 1024 * 1024
# manifest 版本：2 起支持按需逐页渲染（`rendered` 只列已经落盘的页号）。
MANIFEST_VERSION = 2

CACHE_ROOT_NAME = "resumeforge-preview-pages"
MANIFEST_NAME = "manifest.json"
PDF_NAME = "document.pdf"
PAGE_MEDIA_TYPE = "image/webp"
#: token 的**唯一**合法形状：`sha256(...).hexdigest()[:32]`，即 32 位小写十六进制。
_TOKEN_RE = re.compile(r"[0-9a-f]{32}")
PDFIUM_ERROR_MESSAGE = "PDF 引擎无法解析当前产物，请重试；持续出现请重启应用"


class PreviewPagesError(RuntimeError):
    """PDF 无法光栅化。字体错误在生成阶段处理，调用方将此异常转成 409。"""


@dataclass(frozen=True)
class PreviewPageSize:
    """一页位图的**像素**尺寸（不是 CSS 尺寸：前端按宽高比自己折算）。"""

    index: int
    width: int
    height: int


@dataclass(frozen=True)
class RenderedPreviewPages:
    """一趟渲染的结果：token（也是缓存目录名）+ 逐页像素尺寸。"""

    token: str
    pages: tuple[PreviewPageSize, ...]
    #: 已经落盘的页号（#12 起默认只同步渲染第 0 页，其余页按需渲染）。
    rendered: tuple[int, ...] = ()

    @property
    def page_count(self) -> int:
        return len(self.pages)


_lock = threading.Lock()
_tokens: OrderedDict[str, None] = OrderedDict()


def bucket_width(width_px: int) -> int:
    """把请求的 CSS 宽度折进 `WIDTH_BUCKET_PX` 的桶（向上取，绝不小于 1）。"""
    width = int(width_px)
    if width <= 0:
        raise ValueError("预览页宽度必须为正数")
    return max(WIDTH_BUCKET_PX, -(-width // WIDTH_BUCKET_PX) * WIDTH_BUCKET_PX)


def bucket_dpr(dpr: float) -> float:
    """把 device pixel ratio 折进 `DPR_BUCKET` 的桶，并夹在 `[MIN_DPR, MAX_DPR]`。"""
    try:
        value = float(dpr)
    except (TypeError, ValueError):
        value = MIN_DPR
    if value != value or value <= 0:  # NaN / 非正数：按 1 处理（宁可能糊一点，也别空白）
        value = MIN_DPR
    stepped = round(value / DPR_BUCKET) * DPR_BUCKET
    return round(min(MAX_DPR, max(MIN_DPR, stepped)), 2)


def page_token(pdf_bytes: bytes, *, width_px: int, dpr: float) -> str:
    """内容寻址的 token：同一份 PDF 字节 + 同一个宽高桶 → 同一个 token。

    不掺时间、不掺随机数：前端把 token 写进 `<img src>`，GET 必须能命中同一份；
    版式一变 PDF 就变，token 自然跟着变（见模块 docstring 的「缓存」一节）。
    """
    digest = hashlib.sha256()
    digest.update(pdf_bytes)
    digest.update(b"|")
    digest.update(f"{bucket_width(width_px)}x{bucket_dpr(dpr)}{RENDER_SUPERSAMPLE}".encode())
    return digest.hexdigest()[:32]


def cache_root() -> Path:
    """派生数据的根目录：系统临时目录，**不进数据集/备份**（见模块 docstring）。"""
    return Path(tempfile.gettempdir()) / CACHE_ROOT_NAME


def cache_dir(token: str) -> Path:
    return cache_root() / token


def page_path(token: str, index: int) -> Path:
    return cache_dir(token) / f"{int(index)}.webp"


def pdf_path(token: str) -> Path:
    return cache_dir(token) / PDF_NAME


def _find_bundle(token: str) -> Path | None:
    """按名字在缓存根下找 token 目录；形状不合或不存在返回 ``None``。

    只做白名单查找、不用请求字符串拼路径（CodeQL ``py/path-injection`` 要求路径不来自输入）。
    """
    if not _TOKEN_RE.fullmatch(token):
        return None
    root = cache_root()
    try:
        children = list(root.iterdir())
    except OSError:  # 目录还没建（从未渲染过）或没有读权限
        return None
    for child in children:
        if child.name == token and child.is_dir():
            return child
    return None


def lookup_page(token: str, index: int) -> Path | None:
    """GET 用：``(token, index)`` 对应的那页位图；不存在返回 ``None``（调用方回 404）。"""
    bundle = _find_bundle(token)
    if bundle is None:
        return None
    page = bundle / f"{int(index)}.webp"
    return page if page.is_file() else None


def lookup_pdf(token: str) -> Path | None:
    """GET 用：``token`` 对应的那份 PDF（「在新标签打开」）；不存在返回 ``None``。"""
    bundle = _find_bundle(token)
    if bundle is None:
        return None
    document = bundle / PDF_NAME
    return document if document.is_file() else None


def _write_atomic(target: Path, payload: bytes) -> None:
    """先写同目录临时文件再 `os.replace`：GET 永远读不到半张图。"""
    target.parent.mkdir(parents=True, exist_ok=True)
    handle, temp_name = tempfile.mkstemp(dir=str(target.parent), suffix=".part")
    try:
        # `mkstemp` 给的是 fd：用 `os.fdopen` 接管，避免泄漏句柄。
        with os.fdopen(handle, "wb") as stream:
            stream.write(payload)
        os.replace(temp_name, target)
    except BaseException:
        # 半成品文件必须清掉，否则下一次写同一页会撞上残留（`os.replace` 会覆盖，但临时
        # 文件名是随机的，留着只会脏目录）。清理失败不能盖住原始异常，所以只抑制 OSError。
        with contextlib.suppress(OSError):
            Path(temp_name).unlink()
        raise


def _cache_total_bytes() -> int:
    """缓存根下所有文件的总字节数（LRU 按字节回收用；目录数很小，遍历代价可忽略）。"""
    total = 0
    root = cache_root()
    if root.is_dir():
        for path in root.rglob("*"):
            if path.is_file():
                with contextlib.suppress(OSError):
                    total += path.stat().st_size
    return total


def _remember(token: str) -> None:
    """登记 token 并按**条数 + 总字节**回收最久未用的整目录（LRU）。"""
    with _lock:
        _tokens.pop(token, None)
        _tokens[token] = None
        total = _cache_total_bytes()
        while len(_tokens) > 1 and (len(_tokens) > MAX_TOKENS or total > MAX_CACHE_BYTES):
            dropped, _ = _tokens.popitem(last=False)
            dropped_dir = cache_dir(dropped)
            dropped_size = 0
            if dropped_dir.is_dir():
                for path in dropped_dir.rglob("*"):
                    if path.is_file():
                        with contextlib.suppress(OSError):
                            dropped_size += path.stat().st_size
            shutil.rmtree(dropped_dir, ignore_errors=True)
            total = max(0, total - dropped_size)


def _read_manifest(token: str) -> RenderedPreviewPages | None:
    """读 manifest；文件缺失/损坏/关键页不存在都按"没渲染过"处理。

    旧版（v1）要求每一页文件都在；v2 只要求第 0 页在（其余页按需渲染）。
    """
    manifest = cache_dir(token) / MANIFEST_NAME
    try:
        payload = json.loads(manifest.read_text(encoding="utf-8"))
        pages = tuple(
            PreviewPageSize(
                index=int(item["index"]), width=int(item["width"]), height=int(item["height"])
            )
            for item in payload["pages"]
        )
        version = int(payload.get("version", 1))
        rendered = tuple(int(i) for i in payload.get("rendered", []))
    except (OSError, ValueError, KeyError, TypeError):
        return None
    if not pages:
        return None
    if version >= MANIFEST_VERSION:
        if not page_path(token, pages[0].index).is_file():
            return None
    elif not all(page_path(token, page.index).is_file() for page in pages):
        return None
    with _lock:
        if token in _tokens:
            _tokens.move_to_end(token)
    return RenderedPreviewPages(token=token, pages=pages, rendered=rendered)


def _open_document(pdf_bytes: bytes) -> pdfium.PdfDocument:
    """打开 PDF 句柄；调用者必须持有进程级 PDFium 锁直到关闭。"""
    try:
        return pdfium.PdfDocument(io.BytesIO(pdf_bytes))
    except Exception as exc:  # noqa: BLE001 - pdfium 的失败类型没有稳定基类
        logger.warning("PDFium could not open generated PDF", exc_info=True)
        raise PreviewPagesError(PDFIUM_ERROR_MESSAGE) from exc


def _page_count(pdf_bytes: bytes) -> int:
    """页数：在调用者持有的 PDFium 锁内开一份临时句柄，数完即关。

    :raises PreviewPagesError: PDF 打不开 / 里面一页都没有。
    """
    document = _open_document(pdf_bytes)
    try:
        count = len(document)
    finally:
        document.close()
    if count == 0:
        raise PreviewPagesError("导出 PDF 里没有页面")
    return count


def _measure_pages(pdf_bytes: bytes, *, target_px: float) -> tuple[PreviewPageSize, ...]:
    """读每页页盒，算出**全部页**的像素尺寸（不渲染位图）。调用者须持有 PDFium 锁。"""
    try:
        sizes = measure_page_sizes(
            pdf_bytes,
            target_px=target_px,
            max_long_edge_px=MAX_LONG_EDGE_PX,
            open_document=_open_document,
        )
    except ValueError as exc:
        raise PreviewPagesError("导出 PDF 里没有页面") from exc
    return tuple(
        PreviewPageSize(index=index, width=width, height=height)
        for index, (width, height) in enumerate(sizes)
    )


def _render_one_page(
    pdf_bytes: bytes, index: int, *, token: str, target_px: float
) -> PreviewPageSize:
    """在调用者持有的进程级 PDFium 锁内渲染一页并落盘。``target_px`` 已乘过超采样。"""
    document = _open_document(pdf_bytes)
    try:
        page = document[index]
        width_pt, height_pt = page.get_size()
        scale = render_scale(width_pt, height_pt, target_px, MAX_LONG_EDGE_PX)
        # pypdfium2 的 `scale` 没有类型标注（默认 `1` 让静态检查以为只收 int），
        # 运行时是浮点系数；取整会把 1.5× 掉回 1×，所以按浮点传 + `cast` 说明。
        bitmap = page.render(scale=cast(int, scale))
        image = bitmap.to_pil()
        if image.mode != "RGB":
            # WebP 支持 alpha，但 PDF 的"透明"应当显示成白纸：先并到白底再丢 alpha，
            # 直接 `convert("RGB")` 会把透明区压成黑色。
            canvas = image.convert("RGBA")
            background = type(image).new("RGBA", canvas.size, (255, 255, 255, 255))
            image = type(image).alpha_composite(background, canvas).convert("RGB")
        buffer = io.BytesIO()
        image.save(buffer, format="WEBP", quality=WEBP_QUALITY, method=WEBP_METHOD)
        _write_atomic(page_path(token, index), buffer.getvalue())
        return PreviewPageSize(index=index, width=image.width, height=image.height)
    except PreviewPagesError:
        raise
    except Exception as exc:  # noqa: BLE001 - 同上
        logger.warning("PDFium could not render generated page index=%d", index, exc_info=True)
        raise PreviewPagesError(PDFIUM_ERROR_MESSAGE) from exc
    finally:
        document.close()


def _manifest_payload(
    width_px: int,
    dpr: float,
    sizes: tuple[PreviewPageSize, ...],
    rendered: tuple[int, ...],
) -> bytes:
    return encode_manifest(
        version=MANIFEST_VERSION,
        width=bucket_width(width_px),
        dpr=bucket_dpr(dpr),
        sizes=[(page.width, page.height) for page in sizes],
        rendered=rendered,
    )


def _render_pages(
    pdf_bytes: bytes, *, token: str, width_px: int, dpr: float
) -> RenderedPreviewPages:
    """在调用者持有的 PDFium 锁内按页串行渲染、编码并落盘（兼容入口：一次性渲染全部页）。"""
    target_px = bucket_width(width_px) * bucket_dpr(dpr) * RENDER_SUPERSAMPLE
    count = _page_count(pdf_bytes)
    try:
        sizes = [
            _render_one_page(pdf_bytes, index, token=token, target_px=target_px)
            for index in range(count)
        ]
    except PreviewPagesError:
        raise
    except Exception as exc:  # noqa: BLE001 - 同上
        logger.warning("PDFium could not render generated PDF", exc_info=True)
        raise PreviewPagesError(PDFIUM_ERROR_MESSAGE) from exc
    rendered = tuple(page.index for page in sizes)
    # manifest 最后写：它是"这一组页已经渲染完"的唯一标志（见 `_read_manifest`）。
    _write_atomic(
        cache_dir(token) / MANIFEST_NAME,
        _manifest_payload(width_px, dpr, tuple(sizes), rendered),
    )
    return RenderedPreviewPages(token=token, pages=tuple(sizes), rendered=rendered)


@run_locked
def render_preview_pages(pdf_bytes: bytes, *, width_px: int, dpr: float) -> RenderedPreviewPages:
    """把 PDF **全部页**渲染成逐页 WebP（命中缓存则 0 次光栅化）。

    兼容入口：HTTP 端点（#12 起）走 `prepare_preview_pages`，只先渲染第 0 页，其余页由
    `ensure_preview_page` 在首次访问时按需渲染。

    :param pdf_bytes: 导出管线的产物字节（与「导出 PDF」逐字节相同）。
    :param width_px: 前端相框的 CSS 像素宽（分桶后使用）。
    :param dpr: 设备像素比（分桶并夹在 `[1, 3]`）。
    :raises PreviewPagesError: PDF 打不开 / 渲染失败。
    """
    token = page_token(pdf_bytes, width_px=width_px, dpr=dpr)
    cached = _read_manifest(token)
    if cached is not None:
        return cached
    directory = cache_dir(token)
    # 半成品目录（上一趟崩在中途）：先清掉，避免 manifest 与图片错位。
    if directory.exists() and not (directory / MANIFEST_NAME).is_file():
        shutil.rmtree(directory, ignore_errors=True)
    rendered = _render_pages(pdf_bytes, token=token, width_px=width_px, dpr=dpr)
    # 「在新标签打开」用同一份字节：落一份 PDF 进同一目录，GET 直接读，不再重排。
    pdf_target = pdf_path(token)
    if not pdf_target.is_file():
        _write_atomic(pdf_target, pdf_bytes)
    _remember(token)
    return rendered


@run_locked
def prepare_preview_pages(pdf_bytes: bytes, *, width_px: int, dpr: float) -> RenderedPreviewPages:
    """#12：返回**全部页**的尺寸清单，但只同步渲染第 0 页（首屏先出图）。

    命中（manifest 完整 + 第 0 页在）直接返回；未命中则写 `document.pdf` → 量页盒 → 只渲染
    第 0 页 → 写 manifest（`rendered: [0]`）。其余页由 `ensure_preview_page` 按需渲染。
    """
    token = page_token(pdf_bytes, width_px=width_px, dpr=dpr)
    cached = _read_manifest(token)
    if cached is not None:
        if not pdf_path(token).is_file():
            _write_atomic(pdf_path(token), pdf_bytes)
        _remember(token)
        return cached
    directory = cache_dir(token)
    # 半成品目录（上一趟崩在中途）：整目录清掉重建，避免新旧文件错位。
    if directory.exists():
        shutil.rmtree(directory, ignore_errors=True)
    target_px = bucket_width(width_px) * bucket_dpr(dpr) * RENDER_SUPERSAMPLE
    try:
        sizes = _measure_pages(pdf_bytes, target_px=target_px)
    except PreviewPagesError:
        raise
    except Exception as exc:  # noqa: BLE001 - 与 `_render_pages` 同一口径
        logger.warning("PDFium could not measure generated PDF", exc_info=True)
        raise PreviewPagesError(PDFIUM_ERROR_MESSAGE) from exc
    _write_atomic(pdf_path(token), pdf_bytes)
    _render_one_page(pdf_bytes, 0, token=token, target_px=target_px)
    _write_atomic(
        cache_dir(token) / MANIFEST_NAME,
        _manifest_payload(width_px, dpr, sizes, (0,)),
    )
    _remember(token)
    return RenderedPreviewPages(token=token, pages=sizes, rendered=(0,))


@run_locked
def ensure_preview_page(token: str, index: int) -> Path | None:
    """按需渲染一页（single-flight：PDFium 全局锁 + 锁内二次检查）。不存在/越界返回 None。"""
    if index < 0:
        return None
    existing = lookup_page(token, index)
    if existing is not None:
        return existing
    cached = _read_manifest(token)
    if cached is None or index >= len(cached.pages):
        return None
    bundle = _find_bundle(token)
    if bundle is None:
        return None
    manifest_file = bundle / MANIFEST_NAME
    try:
        payload = json.loads(manifest_file.read_text(encoding="utf-8"))
        width = int(payload["width"])
        dpr = float(payload["dpr"])
    except (OSError, ValueError, KeyError, TypeError):
        return None
    document_file = bundle / PDF_NAME
    if not document_file.is_file():
        return None
    pdf_bytes = document_file.read_bytes()
    target_px = width * dpr * RENDER_SUPERSAMPLE
    try:
        _render_one_page(pdf_bytes, index, token=token, target_px=target_px)
    except PreviewPagesError:
        return None
    payload["rendered"] = sorted(set(cached.rendered) | {index})
    payload.setdefault("version", MANIFEST_VERSION)
    _write_atomic(manifest_file, json.dumps(payload, ensure_ascii=False).encode("utf-8"))
    _remember(token)
    return page_path(token, index)


def clear_cache() -> None:
    """整份清掉：测试隔离用（也让"换数据集"将来有明确出口）。"""
    with _lock:
        _tokens.clear()
    shutil.rmtree(cache_root(), ignore_errors=True)


def cache_stats() -> tuple[int, int]:
    """(登记的 token 数, 目录总字节)：调试与测试断言用。"""
    with _lock:
        tokens = len(_tokens)
    total = 0
    root = cache_root()
    if root.is_dir():
        for path in root.rglob("*"):
            if path.is_file():
                total += path.stat().st_size
    return tokens, total
