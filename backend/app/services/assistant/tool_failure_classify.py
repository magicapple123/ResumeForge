# SPDX-License-Identifier: Apache-2.0
"""助手工具失败分级与有限退避（Q-41）。

分类本身复用投递侧 ``failure_taxonomy`` 的稳定子码（不另起一套语义）；本模块只做
两件不依赖投递上下文的纯函数工作：

1. 把一条 normalized 工具错误文案判成 ``可重试 / 不可重试``，并带上子码；
2. 给出有限退避时间表：可重试才退避，次数有硬上限，不可重试直接返回并标记。

纪律：
- 不在循环里自动换工具（A 失败改调 B）——那是模型的判断，代码只负责给足信息与止损；
- 退避参数集中在本模块常量，不散落在编排层；
- 分类语义与投递口径一致：改子码含义前先看投递侧用例。
"""

from __future__ import annotations

from typing import Any

from ..apply.failure_taxonomy import (
    REASON_UNKNOWN,
    reason_for_tool_error,
    reason_is_retryable,
)

#: 一条工具调用最多重试几次（不含首次执行）。0 = 不重试（反证闸门：上限设 0 时重试消失）。
TOOL_MAX_RETRIES = 2
#: 每次重试前的退避毫秒数：第 1 次 200ms，第 2 次 600ms；表外不再补退避。
TOOL_RETRY_BACKOFF_MS = (200, 600)


def classify_tool_failure(error_text: str) -> dict[str, Any]:
    """把工具错误文案分成可重试 / 不可重试。

    返回 ``{"retryable": bool, "reason": str}``；文案为空或识别不出时回落
    ``unknown`` 且不可重试——模糊报错不放宽成可重试。
    """
    reason = reason_for_tool_error(error_text or "")
    return {"retryable": reason_is_retryable(reason), "reason": reason or REASON_UNKNOWN}


def backoff_seconds(attempt: int) -> float:
    """第 ``attempt`` 次重试前的退避秒数（0 起编号）；超出次数上限返回 0。"""
    if attempt < 0 or attempt >= len(TOOL_RETRY_BACKOFF_MS):
        return 0.0
    return TOOL_RETRY_BACKOFF_MS[attempt] / 1000.0


def retryable_marker(retryable: bool) -> str:
    """喂给模型的固定标记：不可重试必须明说，避免模型对权限/参数类错误反复重试。"""
    if retryable:
        return "（瞬时故障，已按有限次数重试；仍失败请换路径或告知用户）"
    return "（此错误不可自动重试：请换可行路径，或如实告知用户卡在哪一步）"


__all__ = [
    "TOOL_MAX_RETRIES",
    "TOOL_RETRY_BACKOFF_MS",
    "backoff_seconds",
    "classify_tool_failure",
    "retryable_marker",
]
