# SPDX-License-Identifier: Apache-2.0
"""文件副本的文本读取助手（ISSUE-018）。

把 ``GET /api/user-files/{id}/text`` 同款的体积上限、路径穿越守卫与文本提取收口到
服务层，供助手工具 ``read_user_file`` 复用；与 API 层各自的薄壳保持同一套口径。
"""

from __future__ import annotations

from pathlib import Path
from typing import TYPE_CHECKING

from ..models.user_file import UserFile
from .user_files import user_files_dir

if TYPE_CHECKING:
    from sqlalchemy.orm import Session

#: 文本预览的体积上限：再大就不是预览（与 API 层同口径）。
_MAX_TEXT_PREVIEW_BYTES = 50 * 1024 * 1024


def get_file_copy(db: Session, file_id: int) -> UserFile | None:
    """按 id 取一条文件副本；不存在或已删除返回 None（不做磁盘路径解析）。"""
    return db.get(UserFile, file_id)


def resolved_copy_path(db: Session, row: UserFile) -> Path:
    """按服务端 disk_name 解析最终副本路径；越界或文件缺失抛 ``FileNotFoundError``。"""
    directory = user_files_dir(db.get_bind()).resolve()
    candidate = (directory / row.disk_name).resolve()
    if candidate.parent != directory or not candidate.is_file():
        raise FileNotFoundError("文件副本不存在")
    return candidate


def read_file_copy_text(db: Session, file_id: int) -> dict | None:
    """读取单条副本的元信息 + 已提取文本。

    返回 ``{"meta": {...}, "text": str, "warnings": list[str]}``；记录不存在返回 None。
    50MB 上限与路径穿越守卫和 ``GET /api/user-files/{id}/text`` 同口径。
    """
    from . import document_text

    row = get_file_copy(db, file_id)
    if row is None:
        return None
    path = resolved_copy_path(db, row)
    if path.stat().st_size > _MAX_TEXT_PREVIEW_BYTES:
        raise ValueError("文件超过 50MB，暂不支持在线读取")
    meta = {
        "id": row.id,
        "original_name": row.original_name,
        "mime": row.mime,
        "size": row.size,
        "source_type": row.source_type,
    }
    name = row.original_name or path.name
    suffix = name.rsplit(".", 1)[-1].lower() if "." in name else ""
    declared = (row.mime or "").split(";", 1)[0].strip().lower()
    # 先判可提取文本的格式：图片/不支持格式不抛 ValueError（浏览器预览的 400 语义不该搬进助手工具）。
    supported = (
        suffix in ("docx", "pdf")
        or declared in ("application/pdf", document_text.DOCX_MIME)
        or suffix in document_text._PLAIN_TEXT_SUFFIXES
        or declared.startswith("text/")
    )
    if not supported:
        return {"meta": meta, "text": "", "warnings": []}
    try:
        text, warnings = document_text.preview_text_of_file(name, row.mime, path.read_bytes())
    except ValueError as exc:
        # 只把「提取结果为空」归为正常的无文字情形；损坏 docx/pdf 等真实错误原样抛出给调用方报错。
        if str(exc) == document_text._EMPTY_TEXT_MESSAGE:
            return {"meta": meta, "text": "", "warnings": []}
        raise
    return {"meta": meta, "text": text, "warnings": warnings}


__all__ = ["get_file_copy", "read_file_copy_text", "resolved_copy_path"]
