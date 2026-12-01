# SPDX-License-Identifier: Apache-2.0
"""非流式调用被网关掐断时的 SSE 降级（从 ``openai_compat.py`` 拆出）。

为什么独立成模块：``openai_compat.py`` 贴着 500 行预算，这条降级路径要新增
``chat()`` 的外层包装与一次流式聚合。搬进 mixin 由 provider 继承后，方法名与
调用点不变，``chat()`` 里只留「失败一次 → 换流式再取一次」两行。

语义边界（外部贡献 #77 的实测结论）：

- 只有**传输层断连**（直连口径的 ``connect`` 类错误）才降级——非流式路径没有向
  调用方产出过任何字节，重发安全；
- 超时与取消不降级（结果未知时重放违反安全点规则 §2.4）；
- 代理与证书是配置问题、4xx/5xx 走各自既有路径，都不进入这里；
- 降级的流中途失败不二次重发，错误原样交给调用方。
"""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import AsyncIterator
from typing import TYPE_CHECKING

from ...runtime.operation_budget import OperationCancelled
from . import payload as payload_rules
from .base import LLMDelta, LLMError
from .retry import StatusRetrySignal
from .usage import FINISH_CANCELLED, FINISH_ERROR, FINISH_STOP

logger = logging.getLogger(__name__)


class _TransportDisconnected(LLMError):
    """非流式传输层断连的内部标记：LLMError 的子类，对外语义完全不变。

    ``chat()`` 捕获它并降级到 SSE 流式重取；降级也失败、或有调用方绕过 chat()
    直接触达时，它仍是一条正常的「无法连接模型服务」LLMError（含 net_path）。
    """

    def __init__(self, error: LLMError) -> None:
        super().__init__(str(error), net_path=error.net_path)


class StreamFallbackMixin:
    if TYPE_CHECKING:
        # 实例状态与协作方法由宿主 OpenAICompatProvider（openai_compat.py）持有；
        # 声明在这里是为了 pyright 能解析 self 上的用法。
        _stream_prompt_tokens: int | None
        _stream_completion_tokens: int | None
        _stream_cache_hit_tokens: int | None
        _stream_stop_reason: str | None

        def _stream_deltas(
            self,
            messages: list[dict],
            tools: list[dict] | None,
            *,
            thinking: bool = True,
        ) -> AsyncIterator[LLMDelta]: ...

        def _record_usage(
            self,
            *,
            started: float,
            finish_reason: str,
            prompt_tokens: int | None = None,
            completion_tokens: int | None = None,
            retries: int = 0,
            cache_hit_tokens: int | None = None,
        ) -> None: ...

        def _cancelled_finish_reason(self) -> str: ...

    async def _chat_via_stream(self, messages: list[dict], *, thinking: bool) -> str:
        """同参数走一次 SSE 流并把正文聚合为完整文本（chat 的传输断连降级路径）。

        只消费正文 delta；不传工具、也不走 stream_chat_events 的 400 参数降级——这条
        路径的契约就是「把刚才没拿到的回答原样拿回来」，语义与 chat 保持一致。流中途
        失败（已产出部分正文）不二次重发，错误原样交给调用方。
        """
        started = time.monotonic()
        parts: list[str] = []
        # 与 stream_chat_events 同样的捕获位重置（本路径不经它，得自己来）。
        self._stream_prompt_tokens = None
        self._stream_completion_tokens = None
        self._stream_cache_hit_tokens = None
        self._stream_stop_reason = None
        finish_reason = FINISH_ERROR
        try:
            async for delta in self._stream_deltas(messages, None, thinking=thinking):
                if delta.text:
                    parts.append(delta.text)
            finish_reason = self._stream_stop_reason or FINISH_STOP
            return "".join(parts)
        except StatusRetrySignal as signal:
            # 降级路径没有外层重试循环：状态码直接按既有文案表转 LLMError（429/5xx 的
            # 重试职责已在非流式一侧的 gate 里用尽，这里不再二次排队）。
            raise payload_rules.status_error(signal.status) from signal
        except OperationCancelled:
            finish_reason = self._cancelled_finish_reason()
            raise
        except asyncio.CancelledError:
            finish_reason = FINISH_CANCELLED
            raise
        except Exception:
            finish_reason = FINISH_ERROR
            raise
        finally:
            self._record_usage(
                started=started,
                finish_reason=finish_reason,
                prompt_tokens=self._stream_prompt_tokens,
                completion_tokens=self._stream_completion_tokens,
                retries=0,
                cache_hit_tokens=self._stream_cache_hit_tokens,
            )
