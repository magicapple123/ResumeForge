# SPDX-License-Identifier: Apache-2.0
"""Perplexity 直连集成标识头（X-Pplx-Integration）的边界守卫。

只对官方主机 ``api.perplexity.ai`` 发送；自定义代理、第三方兼容网关、相似域名一律不发，
避免把产品标识带给非官方端点。Chat Completions 与 Responses 两条传输层同口径。
"""

import httpx
import pytest
from app.schemas.setting import LLMConfig
from app.services.llm.openai_compat import OpenAICompatProvider
from app.services.llm.responses import ResponsesProvider

_HEADER = "X-Pplx-Integration"


def _chat(base_url: str) -> OpenAICompatProvider:
    return OpenAICompatProvider(LLMConfig(base_url=base_url, api_key="k", model="m"))


def _responses(base_url: str) -> ResponsesProvider:
    return ResponsesProvider(
        LLMConfig(api_style="responses", base_url=base_url, api_key="k", model="m")
    )


@pytest.fixture(params=["chat", "responses"])
def provider_factory(request):
    return _chat if request.param == "chat" else _responses


@pytest.mark.parametrize(
    "base_url",
    [
        "https://api.perplexity.ai",
        "https://api.perplexity.ai/chat/completions",
        "https://API.PERPLEXITY.AI/v1",
        "https://api.perplexity.ai:443/v1",
    ],
)
def test_official_perplexity_host_gets_integration_header(provider_factory, base_url):
    assert provider_factory(base_url)._headers().get(_HEADER) == "resumeforge"


@pytest.mark.parametrize(
    "base_url",
    [
        "https://api.example.com/v1",
        "https://api.perplexity.ai.example.com/v1",
        "https://proxy.perplexity.ai/v1",
        "https://perplexity.ai/v1",
        "http://localhost:11434/v1",
        "http://[::1",
    ],
)
def test_other_hosts_do_not_get_integration_header(provider_factory, base_url):
    assert _HEADER not in provider_factory(base_url)._headers()


async def test_chat_request_carries_header_to_official_host():
    captured = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured.update(dict(request.headers))
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": "ok"}, "finish_reason": "stop"}]},
        )

    provider = OpenAICompatProvider(
        LLMConfig(base_url="https://api.perplexity.ai", api_key="k", model="m"),
        transport=httpx.MockTransport(handler),
    )

    await provider.chat([{"role": "user", "content": "hi"}])

    assert captured.get("x-pplx-integration") == "resumeforge"
