# SPDX-License-Identifier: Apache-2.0
"""助手产出可下载文件（Q-30）：导出简历 / 写文本文件，产物落资料箱。

两个工具共用同一套落盘口径：复用既有 ``user_files.save_from_bytes``（sha256 去重、
安全命名、自愈补写），不自己往目录里写文件。导出简历复用既有导出管线
（``export_pipeline.build_export_delivery``），与前端导出按钮走同一份渲染器，字节一致。

错误口径：不支持的格式抛 ``ActionError("invalid_request")``（工具侧映射成
``invalid_request``，路由侧 400）；简历不存在抛 ``ActionError("not_found")``。
本模块只做业务收口，工具/路由两侧的参数契约由 ``actions/domains/assistant_files``
的 ActionSpec 声明。
"""

from __future__ import annotations

import hashlib
import re
from typing import Any

from sqlalchemy.orm import Session

from ..models.resume import ResumeRecord
from ..schemas.resume_generation import UNLIMITED_PAGE_LIMIT, mode_page_limit
from . import trash, user_files
from .actions.spec import ActionError
from .export_pipeline import ExportRequest, RenderContext, build_export_delivery
from .resume import document_io
from .resume.resume_delivery import default_render_context
from .resume.resume_labels import DEFAULT_RESUME_LANGUAGE

#: 助手可导出的简历格式（与 ``export_pipeline.FORMAT_RENDERERS`` 的键对齐）。
EXPORT_FORMATS: tuple[str, ...] = ("html", "pdf", "docx", "md", "txt", "json")

#: 助手可写入的纯文本格式。
TEXT_FORMATS: tuple[str, ...] = ("md", "csv", "txt", "json")

#: 产物在用户文件副本库里的来源类型（已在 ``user_file_refs`` 登记）。
SOURCE_TYPE = "assistant_doc"

#: 纯文本格式 → MIME 类型。
_TEXT_MIME: dict[str, str] = {
    "md": "text/markdown; charset=utf-8",
    "csv": "text/csv; charset=utf-8",
    "txt": "text/plain; charset=utf-8",
    "json": "application/json; charset=utf-8",
}

#: 纯文本格式 → 落盘扩展名。
_TEXT_EXT: dict[str, str] = {
    "md": ".md",
    "csv": ".csv",
    "txt": ".txt",
    "json": ".json",
}

#: 受控文档 PDF 的扩展名与 MIME（Q-30 二期）。
_PDF_EXT = ".pdf"
_PDF_MIME = "application/pdf"

_UNSAFE_NAME_RE = re.compile(r"[\\/:*?\"<>|\x00-\x1f]")
_MAX_NAME_CHARS = 120


def _resolve_resume(db: Session, resume_id: int) -> ResumeRecord:
    record = trash.get_live(db, ResumeRecord, resume_id)
    if record is None:
        raise ActionError("not_found", f"简历 {resume_id} 不存在或已被删除")
    return record


def _export_context(db: Session, record: ResumeRecord) -> RenderContext:
    """按导出路由（``api/resumes/export_routes``）同一口径构建渲染上下文。

    与前端导出按钮同一份模板解析 / 版式配置 / 页数上限 / 语言取值，保证产物字节一致。
    """
    base = default_render_context(db, record)
    raw_page_limit = record.page_limit
    page_limit = mode_page_limit(raw_page_limit, record.document_mode or "resume")
    return RenderContext(
        template=base["template"],
        template_html=base["template_html"],
        style_config=base["style_config"],
        page_limit=page_limit,
        font_scale=record.font_scale,
        format_config=base["format_config"],
        language=record.language or DEFAULT_RESUME_LANGUAGE,
        page_limit_is_unlimited=int(raw_page_limit or 0) == UNLIMITED_PAGE_LIMIT,
    )


def _safe_filename(name: str, ext: str) -> str:
    """清洗文件名：去掉路径成分与非法字符，强制换成调用方给的扩展名。"""
    # 取最后一段路径，拒绝任何目录穿越；再剥掉原有扩展名。
    leaf = _UNSAFE_NAME_RE.sub("_", str(name or "").replace("\\", "/").rsplit("/", 1)[-1])
    stem, _, _ = leaf.rpartition(".")
    if leaf.endswith(".") or not stem:
        stem = leaf.rstrip(".")
    stem = stem.strip().strip(".") or "document"
    stem = stem[:_MAX_NAME_CHARS]
    return f"{stem}{ext}"


def export_resume_file(db: Session, resume_id: int, fmt: str) -> dict[str, Any]:
    """把一份简历按指定格式导出并存入资料箱，返回可下载文件的元信息。"""
    if fmt not in EXPORT_FORMATS:
        raise ActionError(
            "invalid_request",
            f"不支持的导出格式：{fmt}（可选：{', '.join(EXPORT_FORMATS)}）",
        )
    record = _resolve_resume(db, resume_id)
    document, _report = document_io.document_for_record(db, record)
    context = _export_context(db, record)
    delivery = build_export_delivery(
        ExportRequest(format=fmt),
        document,
        context,
        source_resume_id=record.id,
    )
    artifact = delivery.artifact
    file_id = user_files.save_from_bytes(
        db,
        artifact.content,
        original_name=artifact.filename,
        mime=artifact.media_type,
        source_type=SOURCE_TYPE,
        source_ref=f"resume:{record.id}",
    )
    if file_id is None:
        raise ActionError("internal", "导出产物为空，未能写入资料箱")
    return {
        "file_id": file_id,
        "filename": artifact.filename,
        "format": fmt,
        "mime": artifact.media_type,
        "size": len(artifact.content),
        "sha256": delivery.content_sha256,
        "raw_url": f"/api/user-files/{file_id}/raw",
    }


def write_text_file(db: Session, name: str, content: str, fmt: str) -> dict[str, Any]:
    """把一段文本（md/csv/txt/json）存入资料箱，返回可下载文件的元信息。"""
    if fmt not in TEXT_FORMATS:
        raise ActionError(
            "invalid_request",
            f"不支持的文本格式：{fmt}（可选：{', '.join(TEXT_FORMATS)}）",
        )
    if not content or not str(content).strip():
        raise ActionError("invalid_input", "文件内容不能为空")
    safe_name = _safe_filename(name, _TEXT_EXT[fmt])
    body = str(content).encode("utf-8")
    file_id = user_files.save_from_bytes(
        db,
        body,
        original_name=safe_name,
        mime=_TEXT_MIME[fmt],
        source_type=SOURCE_TYPE,
        source_ref=f"text:{safe_name}",
    )
    if file_id is None:
        raise ActionError("internal", "文件内容为空，未能写入资料箱")
    return {
        "file_id": file_id,
        "filename": safe_name,
        "format": fmt,
        "mime": _TEXT_MIME[fmt],
        "size": len(body),
        "sha256": hashlib.sha256(body).hexdigest(),
        "raw_url": f"/api/user-files/{file_id}/raw",
    }


def write_document_pdf(db: Session, name: str, title: str, markdown: str) -> dict[str, Any]:
    """把一份 Markdown 文档渲染成 PDF 存入资料箱，返回可下载文件的元信息。

    只认六种受控块（标题 / 段落 / 列表 / 表格 / 代码 / 引用，见 ``doc_render``）：
    fpdf2 不是浏览器，任意 HTML/CSS 一律不支持，所以"任意 PDF"在这里的定义是
    "任意受控文档 → PDF"。排版原语复用 ``pdf_exporter``（字体候选表 + 中文断行 + A4），
    不引入浏览器内核、不往发行包里塞字体文件；产物带 ``PDF_ENGINE_NAME`` 元数据。
    """
    from .doc_render import MarkdownDocError, document_from_markdown, render_controlled_document
    from .pdf_exporter.fonts import ResumePDFError

    try:
        document = document_from_markdown(markdown, title)
    except MarkdownDocError as exc:
        raise ActionError("invalid_input", str(exc)) from exc
    try:
        body = render_controlled_document(document)
    except ResumePDFError as exc:
        # 本机没有任何中文字体候选时渲染器会走到这里；这是环境问题，不是入参问题。
        raise ActionError("internal", str(exc)) from exc
    if not body:
        raise ActionError("internal", "渲染产物为空，未能写入资料箱")
    safe_name = _safe_filename(name or document.title or "document", _PDF_EXT)
    file_id = user_files.save_from_bytes(
        db,
        body,
        original_name=safe_name,
        mime=_PDF_MIME,
        source_type=SOURCE_TYPE,
        source_ref=f"doc:{safe_name}",
    )
    if file_id is None:
        raise ActionError("internal", "渲染产物为空，未能写入资料箱")
    return {
        "file_id": file_id,
        "filename": safe_name,
        "format": "pdf",
        "mime": _PDF_MIME,
        "size": len(body),
        "sha256": hashlib.sha256(body).hexdigest(),
        "raw_url": f"/api/user-files/{file_id}/raw",
    }


__all__ = [
    "EXPORT_FORMATS",
    "SOURCE_TYPE",
    "TEXT_FORMATS",
    "export_resume_file",
    "write_document_pdf",
    "write_text_file",
]
