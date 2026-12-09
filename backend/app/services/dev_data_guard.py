# SPDX-License-Identifier: Apache-2.0
"""开发版禁止直连桌面版数据目录（防呆闸门）。

2026-12-09 的真实故障：用仓库代码起的后端把 ``RF_DATA_DIR`` 指到
``%APPDATA%/ResumeForge/data``，启动时把正式资料库从 ``0038`` 升到 ``0040``；
随后已安装的 2.5.0（迁移链只到 ``0038``）打开这份库，被版本闸门按设计拒绝，
用户只看到 "Backend exited early (code=3)"——数据没坏，但那一版再也打不开。

版本闸门只能保护"数据不被旧版写坏"，保护不了"新版把数据升到旧版读不懂"。
所以在迁移之前再加一道：**非桌面形态的后端不得使用桌面版的数据目录**。

两个信号都从环境与自身位置读，不写死盘符：

- 桌面数据目录 = Electron ``userData`` 下的 ``data``（Windows ``%APPDATA%``、
  macOS ``Application Support``、Linux ``XDG_CONFIG_HOME``）；
- 桌面形态 = ``RF_DESKTOP_SHELL=1``（打包壳注入）或后端就躺在
  ``resources/payload`` 里（兜底启动器路径）。

放行条件是"两者同时成立"或"根本不是那个目录"，所以把 ``resume_forge.db``
复制到独立目录做迁移演练完全不受影响——那正是推荐做法。
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

from .. import config
from . import schema_epoch

# Electron 的 userData 目录名取自 productName；与 desktop/package.json 一致。
APP_DIRNAME = "ResumeForge"


def desktop_data_dir() -> Path | None:
    """桌面版的默认数据目录；当前平台无法判定时返回 None（不拦）。"""
    if sys.platform == "win32":
        base = os.environ.get("APPDATA")
        return Path(base) / APP_DIRNAME / "data" if base else None
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / APP_DIRNAME / "data"
    base = os.environ.get("XDG_CONFIG_HOME")
    root = Path(base) if base else Path.home() / ".config"
    return root / APP_DIRNAME / "data"


def runs_as_desktop_shell() -> bool:
    """是否由桌面壳拉起：打包壳注入 RF_DESKTOP_SHELL，兜底启动器则看所在目录。

    两条件取或：``RF_DESKTOP_SHELL`` 只在 ``packaged`` 时注入，而安装目录里的
    兜底启动器即便没带这个变量，后端也一定躺在 ``resources/payload`` 下。
    """
    if os.environ.get("RF_DESKTOP_SHELL") == "1":
        return True
    return config.BACKEND_DIR.parent.name == "payload"


def _same_path(left: Path, right: Path) -> bool:
    # Windows 盘符与目录名大小写不敏感；resolve() 顺带吃掉 ".." 与短路径差异。
    return os.path.normcase(str(left.resolve())) == os.path.normcase(str(right.resolve()))


def refusal_reason(data_dir: Path, *, desktop_shell: bool, desktop_dir: Path | None) -> str | None:
    """纯判定：该拒绝时返回面向用户的中文原因，放行时返回 None。

    单独拆出来是为了让用例不依赖运行环境——真机上 ``APPDATA`` 与
    ``BACKEND_DIR`` 都改不动，而这条规则的边界（同目录/不同目录、桌面/非桌面）
    才是需要被钉住的部分。
    """
    if desktop_shell or desktop_dir is None:
        return None
    if not _same_path(data_dir, desktop_dir):
        return None
    return (
        "检测到开发版正在使用桌面版的数据目录，已拒绝启动：\n"
        "这里的资料库一旦被升级到新结构，已经安装的桌面版就再也打不开它。\n"
        f"数据目录：{data_dir}\n"
        "请改用默认的 backend/data；确实要在真实数据上验证时，"
        "把 resume_forge.db 复制到独立目录，再把 RF_DATA_DIR 指向那个目录。\n"
        f"日志：{schema_epoch.LOG_FILE}"
    )


def enforce() -> None:
    """启动时调用；命中防呆规则直接抛 StartupGateError（零写入、不碰库）。"""
    reason = refusal_reason(
        # 调用时读模块全局：config.DATA_DIR 只在导入时按 RF_DATA_DIR 求值一次，
        # 用例要用 monkeypatch 替换它，按值导入会拿到旧路径。
        config.DATA_DIR,
        desktop_shell=runs_as_desktop_shell(),
        desktop_dir=desktop_data_dir(),
    )
    if reason:
        raise schema_epoch.StartupGateError(reason)


__all__ = [
    "APP_DIRNAME",
    "desktop_data_dir",
    "enforce",
    "refusal_reason",
    "runs_as_desktop_shell",
]
