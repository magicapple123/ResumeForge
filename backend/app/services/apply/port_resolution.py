# SPDX-License-Identifier: Apache-2.0
"""投递浏览器端口的解析、避让与持久化（#1 / #2 的端口口径唯一出口）。

为什么单独成模块：``_site_browser.py`` 已贴 500 行预算；端口优先级、三分类探测结果、
避让扫描与 ``apply_browser_port.json`` 持久化都是可独立测试的纯逻辑，管理器与路由只取
:class:`BrowserPortResolution`。

## 优先级（高 → 低）

1. 设置页「外部连接 → 浏览器调试端口」（``system_sources`` 覆盖）——本机端口冲突逃生口；
2. 数据集 ``ApplyConfig.browser_port`` 的**显式值**（出厂哨兵 9333 按"没配过"处理）；
3. ``config.apply_browser_port()`` 按数据目录派生的 9000–9299 值。

前两条是**显式端口**：命中占用要在启动前快速失败，不自动改用户指定的端口。第三条是
**自动端口**：派生端口被占用时在 9000–9299 内环形避让，选中后落盘，下次重启稳定沿用。
"""

from __future__ import annotations

import json
import logging
import secrets
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

from ... import config
from ...schemas.apply import ApplyConfigIn
from .. import system_sources
from ..browser.port_probe import (
    PortProbeResult,
    find_free_or_cdp_port,
    inspect_port,
)
from ._base import ApplyConflict

logger = logging.getLogger(__name__)

#: 避让端口持久化文件名（落在数据目录，不进 global_settings.json：那一份有格式号与校验闸）。
PERSIST_FILE_NAME = "apply_browser_port.json"

SourceKind = Literal["system", "dataset", "auto"]


@dataclass(frozen=True)
class BrowserPortResolution:
    """解析结果：最终端口 + 来源 + 是否显式 + 探测结论 + 是否相对派生值做了避让。"""

    port: int
    source: SourceKind
    explicit: bool
    probe: PortProbeResult
    auto_avoided: bool = False


def _persist_path() -> Path:
    return Path(config.DATA_DIR) / PERSIST_FILE_NAME


def _read_persisted_port() -> int | None:
    """读上次避让选中的端口；文件缺失 / 损坏 / 越界都按"没有持久值"处理（坏文件不删）。"""
    target = _persist_path()
    try:
        raw = json.loads(target.read_text(encoding="utf-8"))
    except (FileNotFoundError, OSError, json.JSONDecodeError):
        return None
    if not isinstance(raw, dict):
        return None
    value = raw.get("port")
    if not isinstance(value, int) or isinstance(value, bool):
        return None
    low, high = config.APPLY_BROWSER_PORT_RANGE
    return value if low <= value <= high else None


def _persist_port(port: int) -> None:
    """原子写避让端口：临时文件 + ``replace``，避免两个进程写同一个文件。"""
    target = _persist_path()
    target.parent.mkdir(parents=True, exist_ok=True)
    temp = target.with_name(f".{target.name}.{secrets.token_hex(4)}.tmp")
    temp.write_text(json.dumps({"port": port}, ensure_ascii=False, indent=2), encoding="utf-8")
    temp.replace(target)


def priority_port(cfg: ApplyConfigIn) -> int:
    """不带探测 / 避让的优先级端口：系统覆盖 > 数据集显式 > 派生。

    取值走 ``system_sources.browser_port`` 既有入口，保留其 monkeypatch 缝（既有用例钉住）。
    """
    explicit = int(cfg.browser_port or 0)
    configured = explicit if explicit and explicit != config.DEFAULT_BROWSER_PORT else 0
    return system_sources.browser_port(configured or config.apply_browser_port())


def construction_port(cfg: ApplyConfigIn) -> int:
    """构造管理器单例用的端口：自动分支优先沿用上次避让持久化的端口（重启稳定）。

    不碰网络：持久文件缺失 / 越界 / 显式分支都退回 :func:`priority_port`。
    """
    _, _, explicit = _priority(cfg)
    if explicit:
        return priority_port(cfg)
    persisted = _read_persisted_port()
    return persisted if persisted is not None else priority_port(cfg)


def _priority(cfg: ApplyConfigIn) -> tuple[int, SourceKind, bool]:
    """不带探测的优先级端口：系统覆盖 > 数据集显式 > 派生。返回 (端口, 来源, 是否显式)。"""
    system_stored = system_sources.overrides().get(system_sources.ITEM_BROWSER_PORT)
    if system_stored:
        return int(system_stored), "system", True
    explicit = int(cfg.browser_port or 0)
    if explicit and explicit != config.DEFAULT_BROWSER_PORT:
        return explicit, "dataset", True
    return config.apply_browser_port(), "auto", False


def resolve_browser_port(
    db: Any,
    *,
    inspect=inspect_port,
    persist: bool = True,
) -> BrowserPortResolution:
    """解析当前生效端口。

    ``inspect`` 可注入替身（离线测试不碰真实网络）。显式分支只做探测并把结论带回，不在
    这里抛错——状态轮询路径也要读管理器；占用冲突在启动路径上快速失败（见
    ``start_browser``）。自动分支才做避让与持久化；整段占满时抛 :class:`ApplyConflict`。
    """
    from ._config import get_apply_config

    cfg = get_apply_config(db)
    port, source, explicit = _priority(cfg)

    if explicit:
        return BrowserPortResolution(port=port, source=source, explicit=True, probe=inspect(port))

    low, high = config.APPLY_BROWSER_PORT_RANGE
    derived = config.apply_browser_port()
    persisted = _read_persisted_port()
    if persisted is not None and low <= persisted <= high:
        probe = inspect(persisted)
        if probe.state != "occupied":
            if persist:
                _persist_port(persisted)
            return BrowserPortResolution(
                port=persisted,
                source="auto",
                explicit=False,
                probe=probe,
                auto_avoided=persisted != derived,
            )

    found = find_free_or_cdp_port(derived, low=low, high=high, inspect=inspect)
    if found is None:
        raise ApplyConflict(all_occupied_message())
    chosen, probe = found
    if persist:
        _persist_port(chosen)
    return BrowserPortResolution(
        port=chosen,
        source="auto",
        explicit=False,
        probe=probe,
        auto_avoided=chosen != derived,
    )


def occupied_message(port: int, probe: PortProbeResult) -> str:
    """显式端口被占用时的 409 文案：含端口、占用程序名（取不到不猜）与改法。"""
    name = probe.process_name
    name_part = f"（{name}）" if name else ""
    return (
        f"调试端口 {port} 已被另一个程序占用{name_part}。"
        "请关闭占用它的程序后重试，或在投递设置里换一个可用端口。"
    )


def all_occupied_message() -> str:
    return "9000–9299 端口段均被占用，没有可用的调试端口；请关闭占用这些端口的程序后重试。"


def existing_profile_message() -> str:
    return "同一个浏览器配置目录下已有窗口在运行；请先关闭那个窗口，再点启动浏览器。"


__all__ = [
    "BrowserPortResolution",
    "PERSIST_FILE_NAME",
    "all_occupied_message",
    "construction_port",
    "existing_profile_message",
    "occupied_message",
    "priority_port",
    "resolve_browser_port",
]
