# SPDX-License-Identifier: Apache-2.0
"""Q-10 #28：语音转写（``AI_TASK_KIND_TRANSCRIBE``）的任务 handler。

为什么任务化：一次转写是"上传音频 → 等外部 ASR → 拿文本"，短则两三秒、长则几十秒。
上一版是纯 POST + abort：用户切页 / 关掉弹窗，请求一断，这一段的转写就白等了（而且
上游可能已经计费）。任务化之后它活在自己的线程里，结果经 ``result_ref`` 交回界面。

**音频怎么进 payload**：任务表只存 JSON，所以前端把 WAV 编成 base64 放进
``payload["audio_base64"]``。分段是 VAD 切出来的短段（16kHz 单声道 16bit 每秒 32KB），
几秒一段 → 几百 KB，落在 SQLite 的 TEXT 里完全够用；上限仍按协议判（见下），超了直接
以可读原因失败，不会把大文件塞进任务表。

**取消**：``transcribe_audio`` 是 httpx 客户端，经 ``ctx.drive`` 取消会立刻中断本地请求。
但要如实说明：**上游可能已经收到音频并计费**，取消只保证"服务端不再等它"。前端文案按
这一点写（与 OCR 的 ``stopNote`` 同一口径），不谎称"已终止、不退费"。
"""

from __future__ import annotations

import base64
import binascii
import logging
import re
from typing import Any

from ..models.ai_task import AI_TASK_KIND_TRANSCRIBE
from ..schemas.asr import MAX_AUDIO_BYTES, MAX_AUDIO_SECONDS
from ..services.asr_client import AsrError, transcribe_audio
from ..services.asr_deepseek import PROTOCOL as DEEPSEEK_PROTOCOL
from ..services.asr_deepseek import audio_limits_for
from ..services.asr_settings import get_asr_runtime_settings, is_asr_configured, provider_host
from ..services.usage_counters import KIND_ASR, record_external_usage
from .ai_task_registry import AiTaskHandlerError, handler_payload_field, register_ai_task_handler

logger = logging.getLogger(__name__)

_NOT_CONFIGURED_DETAIL = "未配置语音服务，请到 设置 → 语音转写 填写地址与 Key"
_EMPTY_AUDIO_DETAIL = "没有读到音频数据，请重新录音"
_BAD_LANGUAGE_DETAIL = "语言代码不合法，请使用 zh / en 这类 ISO 语言码"
_BAD_DURATION_DETAIL = "录音时长不合法，请重新录音"
_BAD_AUDIO_DETAIL = "音频数据无法解析，请重新录音"

#: 语言码只接受 ISO 形式（与接口层同一条规则）：它会被原样放进上游客体的表单字段。
_LANGUAGE_PATTERN = re.compile(r"^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{2,8})?$")


def _text(value: Any) -> str:
    return str(value or "").strip()


def _int_field(payload: dict[str, Any], key: str) -> int | None:
    raw = handler_payload_field(payload, key)
    if raw is None or raw == "":
        return None
    try:
        return int(raw)
    except (TypeError, ValueError):
        raise AiTaskHandlerError(_BAD_DURATION_DETAIL) from None


def _limits(protocol: str) -> tuple[int, int]:
    """这一档真正生效的 ``(max_seconds, max_bytes)``（与接口层同一条判据）。"""
    if protocol == DEEPSEEK_PROTOCOL:
        limits = audio_limits_for(protocol)
        return limits.seconds, limits.bytes
    return MAX_AUDIO_SECONDS, MAX_AUDIO_BYTES


def _too_large(protocol: str, max_bytes: int) -> str:
    if protocol == DEEPSEEK_PROTOCOL:
        return f"音频超过 {max_bytes // (1024 * 1024)} MB，无法转写"
    return "音频超过 10 MB，无法转写"


def _too_long(protocol: str, max_seconds: int) -> str:
    if protocol == DEEPSEEK_PROTOCOL:
        return f"单段录音最长 {max_seconds} 秒，请缩短后重试"
    return f"单段录音最长 {max_seconds // 60} 分钟，请缩短后重试"


def _decode_audio(audio_base64: str, max_bytes: int, protocol: str) -> bytes:
    """base64 → bytes，并挡掉空数据与超上限（去空白以容错换行）。"""
    if not audio_base64:
        raise AiTaskHandlerError(_EMPTY_AUDIO_DETAIL)
    try:
        raw = base64.b64decode("".join(audio_base64.split()), validate=True)
    except (binascii.Error, ValueError):
        raise AiTaskHandlerError(_BAD_AUDIO_DETAIL) from None
    if not raw:
        raise AiTaskHandlerError(_EMPTY_AUDIO_DETAIL)
    if len(raw) > max_bytes:
        raise AiTaskHandlerError(_too_large(protocol, max_bytes))
    return raw


def _record_usage(db: Any, seconds: float, *, host: str) -> None:
    """计量（T16）：只记音频秒数，不折算金额；计量是旁路，失败不影响已成功的转写。"""
    try:
        record_external_usage(KIND_ASR, seconds, source=f"transcribe:{host}", db=db)
    except Exception:  # noqa: BLE001 - 旁路
        logger.warning("ASR 用量记录失败 host=%s", host, exc_info=True)


def handle_transcribe(ctx: Any) -> None:
    """把一段音频转成文字。

    payload: ``{"audio_base64": str, "content_type": str, "language": str,
    "duration_ms": int | None}``。
    结果：``{"text": str, "provider_host": str}``（与 ``TranscribeResult`` 同形）。
    """
    payload = ctx.payload
    audio_base64 = _text(handler_payload_field(payload, "audio_base64"))
    language = _text(handler_payload_field(payload, "language")) or "zh"
    content_type = _text(handler_payload_field(payload, "content_type")) or "audio/webm"
    duration_ms = _int_field(payload, "duration_ms")

    if not _LANGUAGE_PATTERN.fullmatch(language):
        raise AiTaskHandlerError(_BAD_LANGUAGE_DETAIL)

    ctx.set_progress(5, "正在读取语音服务配置")
    runtime = get_asr_runtime_settings(ctx.session)
    if not is_asr_configured(runtime):
        raise AiTaskHandlerError(_NOT_CONFIGURED_DETAIL)

    max_seconds, max_bytes = _limits(runtime.protocol)
    if duration_ms is not None:
        if duration_ms < 0:
            raise AiTaskHandlerError(_BAD_DURATION_DETAIL)
        if duration_ms > max_seconds * 1000:
            raise AiTaskHandlerError(_too_long(runtime.protocol, max_seconds))

    raw = _decode_audio(audio_base64, max_bytes, runtime.protocol)
    host = provider_host(runtime.base_url)
    ctx.check_canceled()

    ctx.set_progress(30, "正在上传音频转写")
    box: dict[str, Any] = {}

    async def run() -> None:
        box["text"] = await transcribe_audio(
            base_url=runtime.base_url,
            api_key=runtime.api_key,
            model=runtime.model,
            content=raw,
            content_type=content_type,
            language=language,
            protocol=runtime.protocol,
        )

    try:
        ctx.drive(run())
    except AsrError as exc:
        # 上游的错因已经是可读中文；只记状态/字节/主机，音频内容与 Key 一律不落日志。
        logger.warning("asr status=error kind=%s bytes=%d host=%s", exc.kind, len(raw), host)
        raise AiTaskHandlerError(str(exc)) from exc

    ctx.check_canceled()
    ctx.set_progress(90, "正在记录用量")
    if duration_ms:
        _record_usage(ctx.session, duration_ms / 1000, host=host)

    text = _text(box.get("text"))
    ctx.set_progress(100, "转写完成")
    ctx.set_result({"text": text, "provider_host": host})


register_ai_task_handler(AI_TASK_KIND_TRANSCRIBE, handle_transcribe)

__all__ = ["handle_transcribe"]
