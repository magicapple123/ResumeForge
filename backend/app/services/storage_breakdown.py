# SPDX-License-Identifier: Apache-2.0
"""#19 存储分项的细分条目清单。

按分类列出条目：名称 / 相对路径 / 体积 / 修改时间 / 是否可删 / 备注。与
:mod:`services.storage_stats` 同一统计根，只 ``stat`` 不读内容；可删条目仅限
备份、自动备份与浏览器缓存，数据集、附件、登录态一律只读。
"""

from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import Any

from ..config import DATA_DIR
from ..dataset_registry import DATASETS_DIRNAME
from .data_backup.auto_backup import AUTO_BACKUP_DIRNAME

BACKUPS_DIRNAME = "backups"


def _data_root() -> Path:
    """统计根：与 :func:`services.storage_stats._data_root` 同一口径（配置库所在目录）。"""
    from ..dataset_registry import data_directory

    try:
        return data_directory()
    except Exception:  # noqa: BLE001 - 非 SQLite 配置时退回默认数据目录
        return DATA_DIR


# 两个受控浏览器的用户目录（与 services/browser、services/webform/browser 同名）。
APPLY_PROFILE_DIR_NAME = "browser-profile"
WEBFORM_PROFILE_DIR_NAME = "webform-browser-profile"

# 浏览器用户目录里可以安全清掉的四个缓存子目录；其余内容（登录态等）只读。
BROWSER_CACHE_DIRS = ("Cache", "Code Cache", "GPUCache", "DawnCache")

# 可细分查看的存储分类；未知分类由接口层翻成 400。
BREAKDOWN_CATEGORIES: tuple[str, ...] = (
    "backups",
    "auto-backups",
    "apply-browser",
    "webform-browser",
    "datasets",
    "unclassified",
)

# 未分类兜底项最多列多少个最大条目（其余在汇总里仍有体积口径）。
_UNCLASSIFIED_LIMIT = 20


def _entry(path: Path, root: Path, *, deletable: bool, note: str = "") -> dict[str, Any]:
    """把一个磁盘对象收成 breakdown 条目：只回传标签、相对路径、体积与时间，不读内容。"""
    try:
        stat = path.stat()
        size = stat.st_size
        mtime = datetime.fromtimestamp(stat.st_mtime).astimezone().isoformat(timespec="seconds")
    except OSError:
        size, mtime = 0, ""
    return {
        "name": path.name,
        "path": path.relative_to(root).as_posix(),
        "size": size,
        "mtime": mtime,
        "deletable": deletable,
        "note": note,
    }


def _dir_size(path: Path) -> int:
    """目录总体积：不跟随符号链接，权限/消失失败逐项跳过，不抛异常。"""
    total = 0
    for child in path.rglob("*"):
        try:
            if child.is_file() and not child.is_symlink():
                total += child.stat(follow_symlinks=False).st_size
        except OSError:
            continue
    return total


def _list_files(directory: Path, root: Path, *, deletable: bool) -> list[dict[str, Any]]:
    if not directory.is_dir():
        return []
    entries: list[Path] = []
    for item in directory.iterdir():
        if item.is_symlink():
            continue
        if item.is_file():
            entries.append(item)
        elif item.is_dir():
            entries.extend(
                child for child in item.rglob("*") if child.is_file() and not child.is_symlink()
            )
    entries.sort(key=lambda item: item.name)
    return [_entry(item, root, deletable=deletable) for item in entries]


def browser_cache_targets(user_data: Path) -> list[Path]:
    """解析一个浏览器用户目录下的四个缓存目录。

    Chromium 真实结构是 ``<user_data>/Default/<cache>``；旧版直放
    ``<user_data>/<cache>``，两种都兼容。只返回确实存在的目录。
    """
    default_dir = user_data / "Default"
    targets: list[Path] = []
    for cache_name in BROWSER_CACHE_DIRS:
        modern = default_dir / cache_name
        legacy = user_data / cache_name
        if modern.exists():
            targets.append(modern)
        elif legacy.exists():
            targets.append(legacy)
    return targets


def _list_browser_user_data(user_data: Path, root: Path, *, prefix: str) -> list[dict[str, Any]]:
    """单个浏览器用户目录：四个缓存行可清，其余内容合并成一条只读汇总。

    登录态、扩展组件目录等不再逐条罗列——否则界面会被几十条组件目录刷屏；体积汇总取
    ``Default`` 目录（兼容旧版整目录）。
    """
    if not user_data.is_dir():
        return []
    items: list[dict[str, Any]] = []
    for target in browser_cache_targets(user_data):
        label = f"{prefix} · {target.name}" if prefix else target.name
        items.append(
            {
                "name": label,
                "path": target.relative_to(root).as_posix(),
                "size": _dir_size(target),
                "mtime": "",
                "deletable": True,
                "note": "cache",
            }
        )
    summary_dir = user_data / "Default"
    if not summary_dir.is_dir():
        summary_dir = user_data
    items.append(
        {
            "name": f"{prefix} · 登录数据" if prefix else "登录数据",
            "path": user_data.relative_to(root).as_posix(),
            "size": _dir_size(summary_dir),
            "mtime": "",
            "deletable": False,
            "note": "profile",
        }
    )
    return items


def _list_apply_browser(root: Path) -> list[dict[str, Any]]:
    """投递浏览器：``browser-profile/`` 下每个浏览器目录（chrome/edge/custom-*）各自列缓存。"""
    base = root / APPLY_PROFILE_DIR_NAME
    if not base.is_dir():
        return []
    items: list[dict[str, Any]] = []
    for browser_dir in sorted(base.iterdir(), key=lambda item: item.name):
        if browser_dir.is_symlink() or not browser_dir.is_dir():
            continue
        items.extend(_list_browser_user_data(browser_dir, root, prefix=browser_dir.name))
    return items


def _list_datasets(datasets_dir: Path, root: Path) -> list[dict[str, Any]]:
    """数据集本体与回收站：只读，界面不提供任何删除入口。"""
    if not datasets_dir.is_dir():
        return []
    items: list[dict[str, Any]] = []
    for child in sorted(datasets_dir.iterdir(), key=lambda item: item.name):
        size = (
            _dir_size(child) if child.is_dir() else (child.stat().st_size if child.is_file() else 0)
        )
        items.append(
            {
                "name": child.name,
                "path": child.relative_to(root).as_posix(),
                "size": size,
                "mtime": "",
                "deletable": False,
                "note": "dataset",
            }
        )
    return items


def _list_unclassified(root: Path) -> list[dict[str, Any]]:
    """根目录下不属于任何已知分项的条目：取最大的前 20 个，只读。"""
    from .storage_stats import _DIR_KEY

    known = set(_DIR_KEY) | {DATASETS_DIRNAME}
    entries: list[Path] = []
    try:
        for child in root.iterdir():
            if child.is_symlink():
                continue
            entries.append(child)
    except OSError:
        return []
    scored: list[tuple[int, Path]] = []
    for child in entries:
        if child.name in known or child.name == BACKUPS_DIRNAME:
            continue
        size = (
            _dir_size(child) if child.is_dir() else (child.stat().st_size if child.is_file() else 0)
        )
        scored.append((size, child))
    scored.sort(key=lambda item: item[0], reverse=True)
    return [
        _entry(child, root, deletable=False, note="unclassified")
        for _, child in scored[:_UNCLASSIFIED_LIMIT]
    ]


def storage_breakdown(category: str) -> dict[str, Any]:
    """按分类列出可细分条目：名称 / 相对路径 / 体积 / 修改时间 / 是否可删 / 备注。

    与 :func:`services.storage_stats.storage_overview` 同一统计根；只 stat 不读内容。
    未知分类抛 ``ValueError``，由接口层翻成 400。
    """
    if category not in BREAKDOWN_CATEGORIES:
        raise ValueError(f"未知的存储分类：{category}")
    root = _data_root()
    if category == "backups":
        items = _list_files(root / BACKUPS_DIRNAME, root, deletable=True)
    elif category == "auto-backups":
        items = _list_files(root / AUTO_BACKUP_DIRNAME, root, deletable=True)
    elif category == "apply-browser":
        items = _list_apply_browser(root)
    elif category == "webform-browser":
        items = _list_browser_user_data(root / WEBFORM_PROFILE_DIR_NAME, root, prefix="")
    elif category == "datasets":
        items = _list_datasets(root / DATASETS_DIRNAME, root)
    else:
        items = _list_unclassified(root)
    return {"category": category, "items": items}


__all__ = [
    "APPLY_PROFILE_DIR_NAME",
    "BREAKDOWN_CATEGORIES",
    "BROWSER_CACHE_DIRS",
    "WEBFORM_PROFILE_DIR_NAME",
    "storage_breakdown",
]
