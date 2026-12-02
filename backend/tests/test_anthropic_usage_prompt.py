# SPDX-License-Identifier: Apache-2.0
"""Anthropic ``prompt_tokens`` 口径：缓存读/写必须计入输入。

回归的现场是：开了 prompt cache 之后，被缓存的前缀**不再**出现在 ``input_tokens`` 里，
只取它会得到 2000 而不是真正的 53000——面板与账本同时少算 96%，``cache_miss``
（= prompt - hit）还会变成负数被夹成 0。

这里钉三件事：
1. 纯函数口径（缺 ``input_tokens`` → None，缓存字段缺失按 0）；
2. 非流式与流式（``message_start`` + ``message_delta`` 合并）拿到**同一个总数**；
3. 账本侧 ``cache_miss == prompt - hit`` 自然成立（账本代码不改）。
"""

from __future__ import annotations

import json

import httpx
import pytest
from app.schemas.setting import LLMConfig
from app.services.llm import usage_ledger
from app.services.llm.anthropic import AnthropicProvider
from app.services.llm.anthropic_usage import (
    cache_hit_tokens_from_usage,
    merge_usage,
    prompt_tokens_from_usage,
)

# 一个开了缓存的典型请求：大部分前缀命中缓存，少量新写，少量真正未命中。
INPUT = 2_000
CACHE_READ = 50_000
CACHE_CREATION = 1_000
EXPECTED_PROMPT = 53_000


def _config(**overrides) -> LLMConfig:
    base = dict(
        api_style="anthropic",
        base_url="https://api.anthropic.com/v1",
        api_key="sk-ant-test",
        model="claude-sonnet-4-5",
        temperature=0.2,
        max_tokens=1024,
    )
    base.update(overrides)
    return LLMConfig(**base)


def _provider(handler) -> AnthropicProvider:
    return AnthropicProvider(_config(), transport=httpx.MockTransport(handler))


def _sse(events: list[dict]) -> bytes:
    return "".join(f"data: {json.dumps(event)}\n\n" for event in events).encode("utf-8")


def _usage(**overrides) -> dict:
    usage = {
        "input_tokens": INPUT,
        "cache_read_input_tokens": CACHE_READ,
        "cache_creation_input_tokens": CACHE_CREATION,
        "output_tokens": 42,
    }
    usage.update(overrides)
    return usage


# ===== 纯函数 =====


def test_prompt_tokens_sum_cache_read_and_creation():
    assert prompt_tokens_from_usage(_usage()) == EXPECTED_PROMPT


def test_cache_fields_missing_count_as_zero():
    # 老网关 / 未开缓存：两个 cache 字段都不给，prompt 就是 input_tokens。
    assert prompt_tokens_from_usage({"input_tokens": 1234}) == 1234
    # cache_read 为 0 是合法值（明确"一次都没命中"），不是缺失。
    assert prompt_tokens_from_usage({"input_tokens": 10, "cache_read_input_tokens": 0}) == 10


def test_prompt_tokens_is_none_when_input_tokens_missing():
    # 不知道总量就不编一个数出来：只有缓存字段也不够。
    assert prompt_tokens_from_usage({"cache_read_input_tokens": 50_000}) is None
    assert prompt_tokens_from_usage(None) is None
    # bool 是 int 的子类，必须排掉。
    assert prompt_tokens_from_usage({"input_tokens": True}) is None


def test_cache_hit_is_cache_read_only():
    assert cache_hit_tokens_from_usage(_usage()) == CACHE_READ
    assert cache_hit_tokens_from_usage({"input_tokens": 10}) is None


def test_merge_usage_ignores_none_and_keeps_later_values():
    merged = merge_usage(
        {"input_tokens": INPUT, "cache_read_input_tokens": CACHE_READ},
        {"output_tokens": 42, "cache_read_input_tokens": None},
    )
    # None 不覆盖（缺字段不等于清零），新字段被并入。
    assert merged["cache_read_input_tokens"] == CACHE_READ
    assert merged["output_tokens"] == 42
    assert prompt_tokens_from_usage(merged) == INPUT + CACHE_READ


# ===== 非流式 =====


@pytest.mark.asyncio
async def test_non_stream_usage_counts_prompt_cache():
    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "content": [{"type": "text", "text": "好的"}],
                "usage": _usage(),
                "stop_reason": "end_turn",
            },
        )

    provider = _provider(handler)
    await provider.chat([{"role": "user", "content": "你好"}])

    assert provider.last_usage is not None
    assert provider.last_usage.prompt_tokens == EXPECTED_PROMPT
    assert provider.last_usage.cache_hit_tokens == CACHE_READ
    assert provider.last_usage.completion_tokens == 42


# ===== 流式（message_start + message_delta 合并）=====


@pytest.mark.asyncio
async def test_stream_usage_counts_prompt_cache():
    events = [
        {"type": "message_start", "message": {"usage": _usage(output_tokens=1)}},
        {
            "type": "content_block_start",
            "index": 0,
            "content_block": {"type": "text"},
        },
        {
            "type": "content_block_delta",
            "index": 0,
            "delta": {"type": "text_delta", "text": "好的"},
        },
        {"type": "content_block_stop", "index": 0},
        # message_delta 只补 output_tokens 与 stop_reason，不该把 prompt 冲掉。
        {
            "type": "message_delta",
            "usage": {"output_tokens": 42},
            "delta": {"stop_reason": "end_turn"},
        },
        {"type": "message_stop"},
    ]

    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=_sse(events))

    provider = _provider(handler)
    texts: list[str] = []
    async for delta in provider.stream_chat_events([{"role": "user", "content": "hi"}]):
        texts.append(delta.text)

    assert "".join(texts) == "好的"
    assert provider.last_usage is not None
    # 流式与非流式拿到同一个总数。
    assert provider.last_usage.prompt_tokens == EXPECTED_PROMPT
    assert provider.last_usage.cache_hit_tokens == CACHE_READ
    assert provider.last_usage.completion_tokens == 42


@pytest.mark.asyncio
async def test_stream_usage_recomputes_when_delta_adds_cache_fields():
    """缓存字段只在 message_delta 里出现时，prompt 也要跟着重算（合并后再算）。"""
    events = [
        {"type": "message_start", "message": {"usage": {"input_tokens": INPUT}}},
        {
            "type": "content_block_start",
            "index": 0,
            "content_block": {"type": "text"},
        },
        {"type": "content_block_stop", "index": 0},
        {
            "type": "message_delta",
            "usage": {
                "output_tokens": 42,
                "cache_read_input_tokens": CACHE_READ,
                "cache_creation_input_tokens": CACHE_CREATION,
            },
            "delta": {"stop_reason": "end_turn"},
        },
        {"type": "message_stop"},
    ]

    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=_sse(events))

    provider = _provider(handler)
    async for _delta in provider.stream_chat_events([{"role": "user", "content": "hi"}]):
        pass

    assert provider.last_usage is not None
    assert provider.last_usage.prompt_tokens == EXPECTED_PROMPT
    assert provider.last_usage.cache_hit_tokens == CACHE_READ


# ===== 账本：miss = prompt - hit 自然成立 =====


@pytest.mark.asyncio
async def test_ledger_cache_miss_is_prompt_minus_hit(db_session):
    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "content": [{"type": "text", "text": "好的"}],
                "usage": _usage(),
                "stop_reason": "end_turn",
            },
        )

    provider = _provider(handler)
    await provider.chat([{"role": "user", "content": "你好"}])

    row = usage_ledger.record_llm_usage(db_session, task="assistant", usage=provider.last_usage)
    assert row.prompt_tokens == EXPECTED_PROMPT
    assert row.cache_hit_tokens == CACHE_READ
    # 53000 - 50000 = 3000：未命中部分正好是 input + cache_creation。
    assert row.cache_miss_tokens == INPUT + CACHE_CREATION
