# SPDX-License-Identifier: Apache-2.0
"""远端附件缓存目录（运行时产物，按 RUNTIME_ONLY 处理）。

路径规则：`user_files_dir(db).parent / "mail_attachments"`——与 `user_files/` 同一
数据集目录语义，测试库自动隔离。文件名 = `<sha 前 16 位>-<安全化原名>`，按 sha
前缀分桶；**禁止路径穿越**：所有读取都先 `resolve()` 再核对仍在根目录内。

远件字节不重复打进备份：服务器可重新下载，主 Agent 会把本目录登记为 RUNTIME_ONLY。
"""

from __future__ import annotations

import hashlib
import logging
from pathlib import Path

from ..user_files import user_files_dir
from .outgoing import sanitize_filename

logger = logging.getLogger(__name__)

MAIL_CACHE_DIRNAME = "mail_attachments"
DEFAULT_CATEGORY = "remote"


class MailCacheError(Exception):
    def __init__(self, message: str, *, code: str = "cache_error"):
        super().__init__(message)
        self.message = message
        self.code = code


def mail_cache_root(db) -> Path:
    """附件缓存根目录（不创建；调用方需要写入时自己 mkdir）。"""
    return user_files_dir(db.get_bind()).parent / MAIL_CACHE_DIRNAME


def store_bytes(db, data: bytes, filename: str, *, category: str = DEFAULT_CATEGORY) -> str:
    """把字节写入缓存，返回相对路径（`category/ab/<sha16>-<name>`）。"""
    if not data:
        raise MailCacheError("附件内容为空", code="empty")
    digest = hashlib.sha256(data).hexdigest()
    safe_category = "".join(ch for ch in category if ch.isalnum() or ch in "-_") or DEFAULT_CATEGORY
    safe_name = sanitize_filename(filename)
    rel_path = f"{safe_category}/{digest[:2]}/{digest[:16]}-{safe_name}"
    root = mail_cache_root(db)
    target = (root / rel_path).resolve()
    if root.resolve() not in target.parents:
        raise MailCacheError("附件缓存路径不合法", code="unsafe_path")
    target.parent.mkdir(parents=True, exist_ok=True)
    if not target.exists():
        target.write_bytes(data)
    return target.relative_to(root.resolve()).as_posix()


def resolve_path(db, rel_path: str) -> Path:
    """把相对路径还原成绝对路径；越界/缺失都抛 MailCacheError。"""
    text = (rel_path or "").strip()
    if not text or text.startswith("/") or text.startswith("\\") or ".." in text.split("/"):
        raise MailCacheError("附件缓存路径不合法", code="unsafe_path")
    root = mail_cache_root(db).resolve()
    target = (root / text).resolve()
    if root not in target.parents:
        raise MailCacheError("附件缓存路径不合法", code="unsafe_path")
    if not target.is_file():
        raise MailCacheError("附件缓存不存在，请从原邮件重新下载", code="cache_missing")
    return target


def read_bytes(db, rel_path: str) -> bytes:
    path = resolve_path(db, rel_path)
    try:
        return path.read_bytes()
    except OSError as exc:
        raise MailCacheError("读取附件缓存失败", code="cache_missing") from exc


def remove_bytes(db, rel_path: str) -> None:
    """删除一份缓存（best-effort；行被删除时调用，失败只记日志）。"""
    try:
        resolve_path(db, rel_path).unlink(missing_ok=True)
    except MailCacheError:
        return
    except OSError:
        logger.warning("删除邮件附件缓存失败 rel=%s", rel_path)


__all__ = [
    "DEFAULT_CATEGORY",
    "MAIL_CACHE_DIRNAME",
    "MailCacheError",
    "mail_cache_root",
    "read_bytes",
    "remove_bytes",
    "resolve_path",
    "store_bytes",
]
