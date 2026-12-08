# SPDX-License-Identifier: Apache-2.0
"""邮件 AI 的唯一模型入口：固定 deepseek-flash，密钥只从进程环境读取。

边界（与任务书 2.7 / 契约第 5 节对齐）：

- 模型固定为 deepseek-flash，不读用户在设置页配的模型，也不接受调用方换模型；
- 密钥只读 DEEPSEEK_API_KEY 环境变量。数据库、设置页、全局配置文件都不参与：
  邮件 AI 是"本轮需求明确指定"的独立通道，不能把用户为别的功能保存的 Key 拿来外发；
- 不打印、不回显密钥：本模块的日志只允许出现"已配置/未配置"与模型名，调用方拿到的
  异常文案里也不含 Key；
- 未配置时抛 MailAiNotConfigured；服务层（drafts/classify）把它转成结构化的
  degraded/error 结果，API 因此返回 200 而不是把"没配 Key"变成 500。

测试口径：create_mail_llm(provider_factory=...) 可注入假 Provider；单测不需要真实网络，
也不伪造"真实调用成功"。
"""

from __future__ import annotations

import asyncio
import concurrent.futures
import inspect
import os
from collections.abc import Mapping
from typing import Any

from ...schemas.setting import LLMConfig

#: 本需求唯一允许的模型 id（任务书 2.7：不得擅自换成其他模型）。
MODEL_ID = "deepseek-flash"

#: 密钥唯一来源（进程环境变量）。写入任何响应/日志的只有这个变量名。
API_KEY_ENV = "DEEPSEEK_API_KEY"

#: DeepSeek 官方 OpenAI 兼容端点（模型调用走现有 services/llm 客户端体系）。
BASE_URL = "https://api.deepseek.com"

#: 密钥来源标签（状态接口回显给设置页，说明"从哪读的"）。
KEY_SOURCE = f"env:{API_KEY_ENV}"

#: 单次起草/分类的默认超时（秒）。比通用配置短：用户在前端等着草稿。
DEFAULT_TIMEOUT_SECONDS = 90


class MailAiNotConfigured(RuntimeError):
    """没有可用的 DeepSeek API Key（当前环境未配置 DEEPSEEK_API_KEY）。"""


class MailAiError(RuntimeError):
    """邮件 AI 的调用失败（模型返回空/格式不对等），message 可直接展示给用户。"""


def _environment(environ: Mapping[str, str] | None) -> Mapping[str, str]:
    return os.environ if environ is None else environ


def read_api_key(environ: Mapping[str, str] | None = None) -> str:
    """读取 DEEPSEEK_API_KEY（去首尾空白）；没有就返回空串。不记录、不回显。"""
    return str(_environment(environ).get(API_KEY_ENV) or "").strip()


def is_configured(environ: Mapping[str, str] | None = None) -> bool:
    """当前进程是否配置了邮件 AI 的密钥。"""
    return bool(read_api_key(environ))


def missing_key_reason() -> str:
    """面向用户的"未配置"原因（不含密钥内容）。"""
    return (
        f"未配置 {API_KEY_ENV} 环境变量，邮件 AI 起草/分类暂不可用。"
        "请先在运行环境中设置 DeepSeek API Key 后重启应用。"
    )


def ai_status(*, environ: Mapping[str, str] | None = None) -> dict:
    """AI 状态（设置页与 GET /api/mail/ai/status 共用）。

    返回 {configured, model, reason, key_source}。reason 只在未配置时非空，
    且永远不含密钥内容。
    """
    configured = is_configured(environ)
    return {
        "configured": configured,
        "model": MODEL_ID,
        "reason": "" if configured else missing_key_reason(),
        "key_source": KEY_SOURCE,
    }


def build_llm_config(*, environ: Mapping[str, str] | None = None) -> LLMConfig:
    """按固定模型 + 环境变量密钥构造 LLMConfig；未配置时抛 MailAiNotConfigured。

    thinking_enabled=False：起草/分类要的是稳定输出，不跟设置页的思考模式联动。
    """
    api_key = read_api_key(environ)
    if not api_key:
        raise MailAiNotConfigured(missing_key_reason())
    return LLMConfig(
        provider="deepseek",
        base_url=BASE_URL,
        api_key=api_key,
        model=MODEL_ID,
        temperature=0.3,
        timeout_seconds=DEFAULT_TIMEOUT_SECONDS,
        thinking_enabled=False,
    )


def create_mail_llm(
    *,
    environ: Mapping[str, str] | None = None,
    provider_factory: Any = None,
):
    """创建模型客户端（复用现有 services.llm.create_provider）。

    provider_factory 只为单测注入假 Provider：签名与 create_provider(config) 相同，
    默认不传即走真实客户端。未配置密钥时抛 MailAiNotConfigured。
    """
    config = build_llm_config(environ=environ)
    if provider_factory is None:
        from ..llm import create_provider as provider_factory  # 函数级导入：避免拖慢包加载
    return provider_factory(config)


async def call_chat(llm: Any, messages: list[dict], *, thinking: bool = False) -> str:
    """调用注入的 llm 并取回纯文本（同时兼容同步/异步 chat 实现）。

    空回复按失败处理（MailAiError）：把它当成空草稿返回给用户，用户会以为模型写了
    一封空邮件。
    """
    reply = llm.chat(messages, thinking=thinking)
    if inspect.isawaitable(reply):
        reply = await reply
    text = str(reply or "").strip()
    if not text:
        raise MailAiError("模型没有返回任何内容，请稍后重试")
    return text


def run_coroutine_sync(coroutine):
    """在同步调用点跑一个协程。

    同步路由（FastAPI 的 def 接口）跑在线程池里、没有事件循环，直接 asyncio.run；
    万一调用方在事件循环里（例如异步测试），在独立线程里跑，避免 already running
    直接炸掉。调用方负责把 DB 会话的跨线程使用限制在"同一个请求内"。
    """
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return asyncio.run(coroutine)
    with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
        return pool.submit(asyncio.run, coroutine).result()


__all__ = [
    "API_KEY_ENV",
    "BASE_URL",
    "DEFAULT_TIMEOUT_SECONDS",
    "KEY_SOURCE",
    "MODEL_ID",
    "MailAiError",
    "MailAiNotConfigured",
    "ai_status",
    "build_llm_config",
    "call_chat",
    "create_mail_llm",
    "is_configured",
    "missing_key_reason",
    "read_api_key",
    "run_coroutine_sync",
]
