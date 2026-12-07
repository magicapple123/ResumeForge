# SPDX-License-Identifier: Apache-2.0
"""专用浏览器的窗口位置参数：后台保活 vs 用户手动打开。

Q10 的两种启动意图必须分开：

- **后台保活**（``background=True``）：把窗口移出屏幕并最小化，**不抢焦点**。不用
  ``--headless``——BOSS 对无头内核更敏感，真实登录态场景优先保留可见浏览器内核。
- **用户手动打开**（``background=False``）：显式给一个屏幕内位置。profile 会记住上一次
  的窗口位置，后台那次留在 ``-32000,-32000``，不覆盖的话用户点「打开 BOSS 登录」后
  窗口会出现在看不见的地方。

单独成模块而不是塞进 ``browser_manager.py``：那个文件贴着 500 行预算，参数表在这里
也更容易逐个断言（含"绝不出现 ``--headless``"）。
"""

from __future__ import annotations

#: 屏外坐标：Chrome 允许负坐标，窗口仍存在、仍在任务栏，但不会挡住当前工作。
BACKGROUND_POSITION = "-32000,-32000"
#: 用户手动打开时的屏幕内落点（左上角留出标题栏与任务栏）。
FOREGROUND_POSITION = "120,120"
BACKGROUND_SIZE = "1280,900"


def window_position_args(background: bool) -> list[str]:
    """返回追加到 Chrome 参数表里的窗口位置参数（**永远不含 ``--headless``**）。"""
    if background:
        return [
            f"--window-position={BACKGROUND_POSITION}",
            f"--window-size={BACKGROUND_SIZE}",
            "--start-minimized",
        ]
    return [f"--window-position={FOREGROUND_POSITION}"]


__all__ = [
    "BACKGROUND_POSITION",
    "BACKGROUND_SIZE",
    "FOREGROUND_POSITION",
    "window_position_args",
]
