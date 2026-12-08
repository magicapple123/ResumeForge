# SPDX-License-Identifier: Apache-2.0
"""专用浏览器的窗口位置参数：后台保活 vs 用户手动打开 vs 贴靠简历通主窗口。

Q10 的两种启动意图必须分开：

- **后台保活**（``background=True``）：把窗口移出屏幕并最小化，**不抢焦点**。不用
  ``--headless``——BOSS 对无头内核更敏感，真实登录态场景优先保留可见浏览器内核。
- **用户手动打开**（``background=False``）：显式给一个屏幕内位置。profile 会记住上一次
  的窗口位置，后台那次留在 ``-32000,-32000``，不覆盖的话用户点「打开 BOSS 登录」后
  窗口会出现在看不见的地方。
- **贴靠**（#22，``dock_enabled=True`` 且拿到主窗口 bounds）：浏览器窗口贴到简历通
  主窗口右侧，宽度取设置值、高度与主窗口一致；右侧放不下翻到左侧，两侧都放不下贴
  工作区右缘（允许与主窗口重叠，由用户自己调宽度）。

**自动跟随明确不做**：主窗口拖动时实时挪 Chrome 需要持续跨进程控制另一个应用的窗口，
可行路子只有 ``koffi`` 之类 FFI（会触发 pnpm 的 ``ERR_PNPM_IGNORED_BUILDS`` 硬失败，
且要三平台各写一套窗口查找）或高频 PowerShell/osascript（每次 200–400ms，拖动时明显
卡顿）。所以用「重新贴靠」按钮替代（见 ``services/browser/window_dock.py``）。

单独成模块而不是塞进 ``browser_manager.py``：那个文件贴着 500 行预算，参数表在这里
也更容易逐个断言（含"绝不出现 ``--headless``"）。
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypedDict

#: 屏外坐标：Chrome 允许负坐标，窗口仍存在、仍在任务栏，但不会挡住当前工作。
BACKGROUND_POSITION = "-32000,-32000"
#: 用户手动打开时的屏幕内落点（左上角留出标题栏与任务栏）。
FOREGROUND_POSITION = "120,120"
BACKGROUND_SIZE = "1280,900"

#: 贴靠窗口与主窗口之间留的缝（两侧共用）：完全贴合会盖住主窗口的阴影与拖拽边。
DOCK_GAP = 8
#: 与 ``BrowserDockSetting.width`` 的合法区间一致（schema 已拒绝越界值，这里再兜一次）。
DOCK_MIN_WIDTH = 480
DOCK_MAX_WIDTH = 1600
#: 前端没带显示器工作区时的兜底（1080p 主屏扣除任务栏）；只影响"是否越界"的判断。
DEFAULT_WORK_AREA: dict[str, int] = {"x": 0, "y": 0, "width": 1920, "height": 1040}


class Rect(TypedDict):
    """主窗口（或 Chrome 窗口）的 DIP 矩形。"""

    x: int
    y: int
    width: int
    height: int


def _read_number(source: Any, key: str, fallback: int | None = None) -> int | None:
    """从 dict/对象里读一个整数；缺失或非数字回 ``fallback``（``None`` 表示必填缺失）。"""
    value = source.get(key) if isinstance(source, Mapping) else getattr(source, key, None)
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return fallback
    return int(round(value))


def _rect(host: Rect | Mapping[str, Any] | Any) -> Rect:
    """归一化主窗口矩形；缺字段抛错而不是猜——猜出来的位置会把窗口放到看不见的地方。"""
    missing = [key for key in ("x", "y", "width", "height") if _read_number(host, key) is None]
    if missing:
        raise ValueError(f"缺少窗口坐标字段：{', '.join(missing)}")
    return Rect(
        x=_read_number(host, "x", 0) or 0,
        y=_read_number(host, "y", 0) or 0,
        width=max(1, _read_number(host, "width", 1) or 1),
        height=max(1, _read_number(host, "height", 1) or 1),
    )


def _work_area(host: Any) -> dict[str, int]:
    """主窗口所在显示器的**工作区**；前端没带时按 1080p 主屏兜底。"""
    area = dict(DEFAULT_WORK_AREA)
    for key in ("work_x", "work_y", "work_width", "work_height"):
        value = _read_number(host, key)
        if value is not None:
            area[key[5:]] = value
    area["width"] = max(1, area["width"])
    area["height"] = max(1, area["height"])
    return area


def _clamp_width(width: int) -> int:
    try:
        value = int(round(width))
    except (TypeError, ValueError):
        value = DOCK_MIN_WIDTH
    return min(DOCK_MAX_WIDTH, max(DOCK_MIN_WIDTH, value))


def dock_geometry(host: Rect | Mapping[str, Any] | Any, width: int) -> Rect:
    """算出贴靠窗口的 ``x/y/width/height``（DIP）。

    策略：先试主窗口右侧（``host.x + host.width + 8``）；右侧放不下翻到左侧
    （``host.x - width - 8``）；两侧都放不下贴工作区右缘。纵向与主窗口对齐，只夹在
    工作区里（主窗口最大化时高度会顶到工作区上下沿，夹取保证标题栏不被推到屏幕外）。
    """
    host_rect = _rect(host)
    area = _work_area(host)
    dock_width = _clamp_width(width)
    dock_height = host_rect["height"]
    right_x = host_rect["x"] + host_rect["width"] + DOCK_GAP
    left_x = host_rect["x"] - dock_width - DOCK_GAP
    area_right = area["x"] + area["width"]
    area_bottom = area["y"] + area["height"]
    if right_x + dock_width <= area_right:
        x = right_x
    elif left_x >= area["x"]:
        x = left_x
    else:
        # 两侧都放不下：贴工作区右缘（可能压住主窗口，由用户自己调宽度）。
        x = max(area["x"], area_right - dock_width)
    y = max(area["y"], min(host_rect["y"], area_bottom - dock_height))
    return Rect(x=x, y=y, width=dock_width, height=dock_height)


def dock_args(host: Rect | Mapping[str, Any] | Any, width: int) -> list[str]:
    """贴靠用的 Chrome 启动参数（**永远不含 ``--headless``**，与前台打开同一口径）。"""
    rect = dock_geometry(host, width)
    return [
        f"--window-position={rect['x']},{rect['y']}",
        f"--window-size={rect['width']},{rect['height']}",
    ]


def window_position_args(
    background: bool,
    *,
    bounds: Rect | Mapping[str, Any] | None = None,
    dock: Mapping[str, Any] | None = None,
) -> list[str]:
    """返回追加到 Chrome 参数表里的窗口位置参数（**永远不含 ``--headless``**）。

    ``dock`` 是 ``BrowserDockSetting`` 形态（``{"enabled", "width"}``）：开关关掉、
    没拿到主窗口 bounds、或后台保活时都不贴靠——后台保活必须留在屏外最小化，
    贴靠会把"不抢焦点"的语义破掉。
    """
    if background:
        return [
            f"--window-position={BACKGROUND_POSITION}",
            f"--window-size={BACKGROUND_SIZE}",
            "--start-minimized",
        ]
    if bounds is not None and dock is not None and dock.get("enabled"):
        return dock_args(bounds, dock.get("width", 720))
    return [f"--window-position={FOREGROUND_POSITION}"]


__all__ = [
    "BACKGROUND_POSITION",
    "BACKGROUND_SIZE",
    "DEFAULT_WORK_AREA",
    "DOCK_GAP",
    "DOCK_MAX_WIDTH",
    "DOCK_MIN_WIDTH",
    "FOREGROUND_POSITION",
    "Rect",
    "dock_args",
    "dock_geometry",
    "window_position_args",
]
