# SPDX-License-Identifier: Apache-2.0
"""简历正文提示词的字符预算：建议与修订两条链路共用唯一来源。

预算按当前模型上下文窗口推导，再卡到保底 / 封顶区间：窗口很小时也按保底口径留
简历正文，窗口很大时也不让简历独占上下文——其余位置要留给系统提示、JD、个人资料
与模型输出。历史上两条链路各自写死 ``12_000``，这里收口成一份，避免改一边漏一边。
"""

from __future__ import annotations

#: 保底字符数：窗口再小，简历提示词也按这个口径计算（旧的固定 12_000 降级为保底）。
RESUME_PROMPT_CHARS_FLOOR = 12_000
#: 封顶字符数：窗口再大，简历正文提示词也不超过这个值。
RESUME_PROMPT_CHARS_CEILING = 60_000
#: 简历正文最多占上下文窗口的四分之一，其余预留给系统提示 / JD / 资料 / 模型输出。
_WINDOW_TO_CHARS_DIVISOR = 4


def derive_resume_prompt_chars(window_tokens: int) -> int:
    """按模型上下文窗口推导简历正文提示词字符上限，再卡进 ``[保底, 封顶]`` 区间。"""
    tokens = int(window_tokens or 0)
    return min(
        RESUME_PROMPT_CHARS_CEILING,
        max(RESUME_PROMPT_CHARS_FLOOR, tokens // _WINDOW_TO_CHARS_DIVISOR),
    )


__all__ = [
    "RESUME_PROMPT_CHARS_CEILING",
    "RESUME_PROMPT_CHARS_FLOOR",
    "derive_resume_prompt_chars",
]
