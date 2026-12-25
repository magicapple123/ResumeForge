# SPDX-License-Identifier: Apache-2.0
"""W18 QA-3：喂给模型的长文本结果紧凑化（不改 ``data`` 结构）。

``json.dumps(..., ensure_ascii=False)`` 默认带空格且保留大量 ``None`` 字段，会把真正
有用的字段挤出单条工具结果上限。这里只优化 ``text``：按优先级重排顶层键、递归去掉
``None``、用紧凑分隔符；``ActionOutcome.data`` 仍用模型的原始 dump。
"""

from __future__ import annotations

import json
from typing import Any


def _drop_none(value: Any) -> Any:
    if isinstance(value, dict):
        return {key: _drop_none(item) for key, item in value.items() if item is not None}
    if isinstance(value, list):
        return [_drop_none(item) for item in value]
    return value


def compact_model_text(data: dict[str, Any], priority: tuple[str, ...]) -> str:
    """按 ``priority`` 把关键字段前置，返回无 None、无多余空格的紧凑 JSON 文本。"""
    ordered: dict[str, Any] = {key: data[key] for key in priority if key in data}
    ordered.update({key: value for key, value in data.items() if key not in ordered})
    cleaned = {key: _drop_none(value) for key, value in ordered.items() if value is not None}
    return json.dumps(cleaned, ensure_ascii=False, separators=(",", ":"), default=str)


__all__ = ["compact_model_text"]
