# SPDX-License-Identifier: Apache-2.0
"""Anthropic Messages 协议的用量口径：``prompt_tokens`` 必须计入 prompt cache 的读写。

``anthropic.py`` 原来把 ``usage.input_tokens`` 直接当 ``prompt_tokens``——这是错的：
开了 prompt cache（``cache_control``）之后，被缓存的前缀**不再**重复出现在
``input_tokens`` 里，而是分别落在：

- ``cache_read_input_tokens``：命中缓存、按折扣计费的那部分；
- ``cache_creation_input_tokens``：本次新写入缓存的那部分（按 1.25x 计费）。

所以真实的输入规模是三者之和。只取 ``input_tokens`` 会让面板/账本把一次 5 万 token
的请求显示成 2 千，``cache_miss``（miss = prompt - hit）还会算成负数被夹成 0。

这个模块是纯函数、不碰网络，非流式与流式共用同一份口径；``anthropic.py`` 只做调用。
**只算 token，不碰定价**：``cache_hit_tokens`` 仍是 ``cache_read_input_tokens``，
miss 由 ``prompt - hit`` 自然得出，账本/定价/面板的既有代码一行不改。
"""

from __future__ import annotations

from typing import Any


def _as_int(value: Any) -> int | None:
    """只认真正的 int（``bool`` 是 ``int`` 的子类，要排掉）。认不出就返回 None。"""
    if isinstance(value, int) and not isinstance(value, bool):
        return value
    return None


def usage_int(usage: dict[str, Any] | None, key: str) -> int | None:
    """从一份 usage 里取一个整数字段；缺失或类型不对返回 None（不臆造）。"""
    if not isinstance(usage, dict):
        return None
    return _as_int(usage.get(key))


def prompt_tokens_from_usage(usage: dict[str, Any] | None) -> int | None:
    """真实输入 token = ``input_tokens`` + 缓存读 + 缓存写。

    ``input_tokens`` 缺失时返回 None：不知道总量就不编一个数出来。两个缓存字段是
    **可选**的（老版本/第三方网关可能不给），缺失按 0 处理——它们本就只代表"额外"
    的缓存部分，缺了不影响已经给出的 ``input_tokens``。
    """
    input_tokens = usage_int(usage, "input_tokens")
    if input_tokens is None:
        return None
    cache_read = usage_int(usage, "cache_read_input_tokens") or 0
    cache_creation = usage_int(usage, "cache_creation_input_tokens") or 0
    return input_tokens + cache_read + cache_creation


def cache_hit_tokens_from_usage(usage: dict[str, Any] | None) -> int | None:
    """缓存命中数 = ``cache_read_input_tokens``；没报告就是 None（不是 0）。"""
    return usage_int(usage, "cache_read_input_tokens")


def merge_usage(base: dict[str, Any] | None, extra: dict[str, Any] | None) -> dict[str, Any]:
    """合并两份 usage（流式 ``message_start`` 与 ``message_delta`` 各带一部分）。

    后到的非 None 值覆盖先到的；``None`` 不覆盖（缺字段不等于"清零"）。未知字段也
    原样保留——本函数只负责合并，解读交给 :func:`prompt_tokens_from_usage`。
    """
    merged: dict[str, Any] = dict(base) if isinstance(base, dict) else {}
    if isinstance(extra, dict):
        for key, value in extra.items():
            if value is None:
                continue
            merged[key] = value
    return merged


__all__ = [
    "cache_hit_tokens_from_usage",
    "merge_usage",
    "prompt_tokens_from_usage",
    "usage_int",
]
