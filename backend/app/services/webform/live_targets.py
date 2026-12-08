# SPDX-License-Identifier: Apache-2.0
"""网申专用浏览器页面的「点哪个填哪个」开关状态（#26 起缺省值来自全局设置）。

状态仍按 CDP target_id 存，但**缺省值不再硬编码**：新页面、新标签、新站点都跟随同一个
全局默认值——用户在任何一页关掉历历球，等于关掉全局，所有网站都不再自动出现。

真源是 ``AppSetting`` 里的一行（``settings_assistant_turn.get_webform_live_orb_enabled``）。
本模块只保留进程内的按页面缓存，读写通道由 API 层用 :func:`configure` 注入：
模块级 import 设置服务会让"设置 ← 路由 ← webform 包"成环，注入还让单测可以不碰数据库
（未装配时缺省为出厂值「开」，与本条之前的行为一致）。
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from threading import Lock

# 出厂值：与设置注册表 ``webform_live_orb_enabled`` 的默认值一致（默认开）。
FACTORY_DEFAULT = True

logger = logging.getLogger(__name__)

_lock = Lock()
# 按页面的例外值（与全局默认相同的一律不存，见 sync / set_enabled）。
_enabled: dict[str, bool] = {}
_default_loader: Callable[[], bool] | None = None
_default_saver: Callable[[bool], None] | None = None


def configure(
    default_loader: Callable[[], bool] | None = None,
    *,
    saver: Callable[[bool], None] | None = None,
) -> None:
    """注入全局开关的读写通道（API 层装配时调用；可重复调用以替换实现，传 None 拆除）。

    ``default_loader`` 每次读都**现读**持久化值，所以设置页改完不用重启会话；
    ``saver`` 负责把用户在页面上的切换落库。
    """
    global _default_loader, _default_saver
    with _lock:
        _default_loader = default_loader
        _default_saver = saver


def default_enabled() -> bool:
    """全局默认值：用户上次的开关。没装配 / 读不到 ⇒ 出厂值「开」。"""
    with _lock:
        loader = _default_loader
    if loader is None:
        return FACTORY_DEFAULT
    try:
        return bool(loader())
    except Exception:  # noqa: BLE001 - 设置读不到不能把整条填表链路拖死
        logger.debug("网申填表：读取历历球全局开关失败，按出厂值处理", exc_info=True)
        return FACTORY_DEFAULT


def save_default(enabled: bool) -> None:
    """把全局默认值落库。没装配写通道（单测 / 未接线）时只影响本进程。"""
    with _lock:
        saver = _default_saver
    if saver is None:
        return
    try:
        saver(bool(enabled))
    except Exception:  # noqa: BLE001 - 写库失败不该让页面上的切换报错
        logger.warning("网申填表：保存历历球全局开关失败", exc_info=True)


def _prune_locked(target_ids: set[str], default: bool) -> None:
    """丢掉失效的按页面值：已消失的页面，以及与全局默认相同的（跟全局走即可）。"""
    for target_id in list(_enabled):
        if target_id not in target_ids or _enabled[target_id] == default:
            _enabled.pop(target_id, None)


def is_enabled(target_id: str) -> bool:
    key = str(target_id or "").strip()
    with _lock:
        if key in _enabled:
            return _enabled[key]
    return default_enabled()


def set_enabled(target_id: str, enabled: bool) -> bool:
    """切换某页，**同时写全局**：关一次 = 所有网站都不再自动出现（#26 的关键一步）。"""
    key = str(target_id or "").strip()
    value = bool(enabled)
    if not key:
        return value
    with _lock:
        # 全局默认变了，其它页面此前的按页值一律作废，否则"关了还在别的站出现"。
        _enabled.clear()
        _enabled[key] = value
    save_default(value)
    return value


def sync(target_ids: set[str]) -> None:
    """按当前页面清单对齐缓存：新页面跟随全局默认，消失的页面不再留痕。"""
    default = default_enabled()
    with _lock:
        _prune_locked(target_ids, default)


def snapshot(target_ids: set[str]) -> dict[str, bool]:
    default = default_enabled()
    with _lock:
        _prune_locked(target_ids, default)
        return {target_id: _enabled.get(target_id, default) for target_id in target_ids}


def reset() -> None:
    """清空进程内缓存（不动持久化值）：等价于"重启后重新从库里读"。"""
    with _lock:
        _enabled.clear()


__all__ = [
    "FACTORY_DEFAULT",
    "configure",
    "default_enabled",
    "is_enabled",
    "reset",
    "save_default",
    "set_enabled",
    "snapshot",
    "sync",
]
