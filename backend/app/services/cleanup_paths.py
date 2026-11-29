# SPDX-License-Identifier: Apache-2.0
"""#19 存储删除链路：路径安全校验 + 移入清理区 / 清空清理区。

从 :mod:`services.cleanup` 拆出：批量删除的白名单口径、``resolve()`` 防逃逸与
移动/清空实现集中在这里；类别化的"超期预览 / 执行"仍留在 ``cleanup.py``。

**绝不硬删**：批量删除只移动到 ``.cleanup-trash/<时间戳>/``；清空清理区才是
用户显式发起的彻底释放。
"""

from __future__ import annotations

import re
import shutil
from datetime import datetime
from pathlib import Path
from typing import Any

from ..config import DATA_DIR
from .data_backup.auto_backup import AUTO_BACKUP_DIRNAME
from .storage_stats import (
    APPLY_PROFILE_DIR_NAME,
    BACKUPS_DIRNAME,
    BROWSER_CACHE_DIRS,
    WEBFORM_PROFILE_DIR_NAME,
    reset_storage_cache,
)

TRASH_DIRNAME = ".cleanup-trash"

# 批量删除端点允许的首段目录：备份/日志/浏览器缓存/回收区。数据集、附件、
# 数据库与浏览器登录态一律不在白名单内。
DELETE_ALLOWED_FIRST_PARTS = frozenset(
    {
        BACKUPS_DIRNAME,
        AUTO_BACKUP_DIRNAME,
        "logs",
        APPLY_PROFILE_DIR_NAME,
        WEBFORM_PROFILE_DIR_NAME,
        TRASH_DIRNAME,
    }
)

_WINDOWS_DRIVE_RE = re.compile(r"^[A-Za-z]:")


def _data_root() -> Path:
    return Path(DATA_DIR)


def _dir_size(path: Path) -> int:
    total = 0
    for child in path.rglob("*"):
        try:
            if child.is_file() and not child.is_symlink():
                total += child.stat(follow_symlinks=False).st_size
        except OSError:
            continue
    return total


def _resolve_delete_target(root: Path, raw: Any) -> Path:
    """把前端回传的相对路径还原成本机路径，并做完删除前的全部安全校验。

    校验顺序先便宜后碰盘：拒绝非字符串/空值、绝对路径（含盘符）、``..`` 穿越；
    首段必须在删除白名单内；``resolve()`` 解开软链后仍必须落在数据目录内；
    浏览器目录下只允许指向四个缓存子目录。任一不过抛 ``ValueError``（接口层翻 400）。
    """
    if not isinstance(raw, str):
        raise ValueError("路径必须是字符串")
    text = raw.strip()
    if not text:
        raise ValueError("缺少要删除的路径")
    posix = text.replace("\\", "/")
    if posix.startswith("/") or posix.startswith("~") or _WINDOWS_DRIVE_RE.match(posix):
        raise ValueError("只接受数据目录下的相对路径")
    parts = [part for part in posix.split("/") if part not in ("", ".")]
    if not parts or ".." in parts:
        raise ValueError("路径不能包含上级目录引用")
    if parts[0] not in DELETE_ALLOWED_FIRST_PARTS:
        raise ValueError("该目录不在可清理范围内")
    candidate = (root / Path(*parts)).resolve()
    if not candidate.is_relative_to(root):
        raise ValueError("路径不在数据目录内")
    resolved_parts = candidate.relative_to(root).parts
    if not resolved_parts or resolved_parts[0] not in DELETE_ALLOWED_FIRST_PARTS:
        raise ValueError("该目录不在可清理范围内")
    if parts[0] in (
        APPLY_PROFILE_DIR_NAME,
        WEBFORM_PROFILE_DIR_NAME,
    ) and not _browser_cache_path_allowed(parts):
        raise ValueError("浏览器目录下只允许清理缓存子目录")
    return candidate


def _browser_cache_path_allowed(parts: list[str]) -> bool:
    """浏览器目录下允许删除的缓存路径形态。

    - 旧版：``<profile>/<cache>``；
    - 新版 webform：``<profile>/Default/<cache>``；
    - 新版 apply：``<profile>/<browser>/Default/<cache>``（chrome/edge/custom-*）。
    登录态与扩展组件目录一律不在内。
    """
    return (
        (len(parts) == 2 and parts[1] in BROWSER_CACHE_DIRS)
        or (len(parts) == 3 and parts[1] == "Default" and parts[2] in BROWSER_CACHE_DIRS)
        or (len(parts) == 4 and parts[2] == "Default" and parts[3] in BROWSER_CACHE_DIRS)
    )


def delete_paths(paths: list[str]) -> dict[str, Any]:
    """按用户勾选的路径移入 ``.cleanup-trash/<时间戳>/``，绝不硬删。

    先统一做路径校验：任一非法直接抛 ``ValueError``（接口层 400），不在半校验半移动
    的状态下边错边动。校验通过后逐个移动，占用/权限失败逐项记进 ``failed`` 并继续。
    """
    root = _data_root()
    targets: list[Path] = []
    for raw in paths:
        targets.append(_resolve_delete_target(root, raw))
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    trash_dir = root / TRASH_DIRNAME / stamp
    moved: list[str] = []
    failed: list[dict[str, str]] = []
    seen: set[str] = set()
    for source in targets:
        rel = source.relative_to(root).as_posix()
        if rel in seen:
            continue
        seen.add(rel)
        target = trash_dir / rel
        try:
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(source), str(target))
            moved.append(rel)
        except OSError:
            failed.append({"path": rel, "reason": "文件被占用或权限不足"})
    reset_storage_cache()
    return {"moved": moved, "failed": failed}


def purge_trash() -> dict[str, Any]:
    """清空 ``.cleanup-trash``：这是用户在界面上显式发起的彻底释放。"""
    trash = _data_root() / TRASH_DIRNAME
    removed = 0
    freed = 0
    if trash.is_dir():
        for child in list(trash.iterdir()):
            try:
                if child.is_dir() and not child.is_symlink():
                    freed += _dir_size(child)
                    shutil.rmtree(child)
                else:
                    freed += child.stat().st_size
                    child.unlink()
                removed += 1
            except OSError:
                continue
    reset_storage_cache()
    return {"removed": removed, "freed_bytes": freed}


__all__ = [
    "DELETE_ALLOWED_FIRST_PARTS",
    "TRASH_DIRNAME",
    "delete_paths",
    "purge_trash",
]
