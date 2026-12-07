# SPDX-License-Identifier: Apache-2.0
"""邮件 AI 起草的编排层：默认偏好、要求合并、调用模型、降级结果。

把三块拆开的理由（每块都能单独读懂、单独测）：
- :mod:`mail_ai.context`：这次到底看哪封邮件/哪些会话/哪个岗位（只用得到必要上下文）；
- :mod:`mail_ai.prompt`：把上下文包成"材料不可信"的 prompt 并生成外发预览；
- 本模块：偏好读写 + 本次要求优先 + 未配置/失败的降级口径。

失败口径：未配置 DEEPSEEK_API_KEY / 模型调用失败 → 返回 degraded=True + error
（API 200），body_text 为空；不把"没配 Key"抛成路由层的 500。
"""

from __future__ import annotations

import json
import logging
from typing import Any

from sqlalchemy.orm import Session

from ...models.profile import utcnow
from ...models.setting import AppSetting
from ...schemas.mail_ai import MailAiDraftIn, MailAiDraftOut
from . import llm as llm_module
from .context import build_context
from .llm import MODEL_ID, MailAiError, MailAiNotConfigured, call_chat, run_coroutine_sync
from .prompt import build_messages, build_preview

logger = logging.getLogger(__name__)

#: 默认偏好的 AppSetting 键（与 A 的 services/mail/settings.py 共用同一份 key/JSON）。
PREFERENCES_KEY = "mail_ai_draft_preferences"
#: 偏好字段（顺序固定，便于 JSON 稳定与测试逐项断言）。
PREFERENCE_FIELDS: tuple[str, ...] = ("tone", "length", "language", "instruction")

_SECRET_BLOCK_MESSAGE = (
    "材料里检测到疑似密码/密钥等敏感信息，已阻止发送给模型。"
    "请先从邮件或本次要求里移除这些内容后再试。"
)
_GENERIC_FAILURE = "模型调用失败，请稍后重试（草稿未生成，也没有发送任何邮件）。"


def _as_mapping(data: object) -> dict:
    if isinstance(data, dict):
        return data
    for attribute in ("model_dump", "dict"):
        method = getattr(data, attribute, None)
        if callable(method):
            try:
                dumped = method()
            except Exception:  # noqa: BLE001 - 坏对象按空偏好处理
                return {}
            if isinstance(dumped, dict):
                return dumped
    return {}


def _clean_value(value: object, limit: int) -> str:
    return str(value or "").strip()[:limit]


def _field_limit(key: str) -> int:
    # 与 A 的 services/mail/settings.py 的 _DRAFT_PREF_LIMITS 逐项一致（同键共享）
    if key == "instruction":
        return 2_000
    return 16 if key == "language" else 64


def _read_preferences_row(db: Session) -> dict:
    row = db.get(AppSetting, PREFERENCES_KEY)
    if row is None or not row.value:
        return {}
    try:
        parsed = json.loads(row.value)
    except (json.JSONDecodeError, TypeError):
        logger.warning("邮件 AI 起草默认偏好数据损坏，已按空偏好处理")
        return {}
    return parsed if isinstance(parsed, dict) else {}


def get_draft_preferences(db: Session) -> dict:
    """读默认起草偏好 {tone,length,language,instruction,updated_at}。"""
    raw = _read_preferences_row(db)
    payload: dict[str, Any] = {
        key: _clean_value(raw.get(key), _field_limit(key)) for key in PREFERENCE_FIELDS
    }
    updated_at = raw.get("updated_at")
    payload["updated_at"] = str(updated_at) if updated_at else None
    return payload


def save_draft_preferences(db: Session, data: object) -> dict:
    """保存默认起草偏好（整份覆盖；data.clear=True 表示清空）。"""
    raw = _as_mapping(data)
    row = db.get(AppSetting, PREFERENCES_KEY)
    if raw.get("clear"):
        if row is not None:
            db.delete(row)
            db.commit()
        return get_draft_preferences(db)
    payload: dict[str, Any] = {
        key: _clean_value(raw.get(key), _field_limit(key)) for key in PREFERENCE_FIELDS
    }
    payload["updated_at"] = utcnow().isoformat(timespec="seconds")
    serialized = json.dumps(payload, ensure_ascii=False)
    if row is None:
        db.add(AppSetting(key=PREFERENCES_KEY, value=serialized))
    else:
        row.value = serialized
    db.commit()
    return payload


def merge_requirements(requirements: object, defaults: dict) -> dict:
    """本次要求优先：字段非空用本次的，空字段回落到默认偏好。"""
    raw = _as_mapping(requirements)
    merged: dict[str, str] = {}
    for key in PREFERENCE_FIELDS:
        value = _clean_value(raw.get(key), _field_limit(key))
        if not value:
            value = _clean_value(defaults.get(key), _field_limit(key))
        merged[key] = value
    return merged


def _coerce_request(request: object) -> MailAiDraftIn:
    if isinstance(request, MailAiDraftIn):
        return request
    return MailAiDraftIn.model_validate(request)


def _clean_body(raw: str) -> str:
    """模型输出收口：去首尾空白；整段被代码围栏包住时剥掉围栏。"""
    text = (raw or "").strip()
    if text.startswith("```") and text.endswith("```") and len(text) > 6:
        lines = text.splitlines()
        if len(lines) >= 2:
            text = "\n".join(lines[1:-1]).strip()
    return text


def _degraded(context, error: str, *, preview: dict | None = None) -> MailAiDraftOut:
    """失败/未配置时的统一结果：正文为空、原因可读、预览（若已构建）如实保留。"""
    return MailAiDraftOut(
        subject=getattr(context, "subject", ""),
        body_text="",
        model=MODEL_ID,
        outbound_preview=dict(preview or {}),
        context_used=list(getattr(context, "context_used", ()) or ()),
        degraded=True,
        error=error,
    )


async def generate_draft_async(
    db: Session,
    request: MailAiDraftIn,
    *,
    llm: Any = None,
    environ: Any = None,
) -> MailAiDraftOut:
    """起草主流程（async 版；同步路由用 :func:`generate_draft`）。

    llm / environ 只为单测注入：默认走 :mod:`mail_ai.llm` 创建的真实客户端与进程环境。
    """
    try:
        draft_request = _coerce_request(request)
    except Exception:  # noqa: BLE001 - 参数是模型给的/前端给的，失败要结构化说明
        return _degraded(None, "起草参数无效，请检查邮件模式、收件人与正文长度后重试。")
    defaults = get_draft_preferences(db)
    requirements = merge_requirements(draft_request.requirements, defaults)
    context = build_context(db, draft_request, requirements)
    if context.error:
        return _degraded(context, context.error)
    messages = build_messages(context, requirements)
    preview = build_preview(messages, context)
    if preview.get("secret_leak_detected"):
        return _degraded(context, _SECRET_BLOCK_MESSAGE, preview=preview)
    if draft_request.save_defaults:
        save_draft_preferences(db, requirements)
    provider = llm
    if provider is None:
        try:
            provider = llm_module.create_mail_llm(environ=environ)
        except MailAiNotConfigured as exc:
            return _degraded(context, str(exc), preview=preview)
        except Exception:  # noqa: BLE001 - 客户端初始化失败同样要结构化降级
            logger.warning("邮件 AI 客户端初始化失败")
            return _degraded(context, "邮件 AI 客户端初始化失败，请稍后重试。", preview=preview)
    try:
        body = await call_chat(provider, messages, thinking=False)
    except MailAiNotConfigured as exc:
        return _degraded(context, str(exc), preview=preview)
    except MailAiError as exc:
        return _degraded(context, str(exc), preview=preview)
    except Exception as exc:  # noqa: BLE001 - 模型/网络错误统一降级，不回显 prompt
        logger.warning("邮件 AI 起草失败 category=%s", type(exc).__name__)
        return _degraded(context, _GENERIC_FAILURE, preview=preview)
    return MailAiDraftOut(
        subject=context.subject,
        body_text=_clean_body(body),
        model=MODEL_ID,
        outbound_preview=preview,
        context_used=list(context.context_used),
        generated_at=utcnow(),
    )


def generate_draft(
    db: Session,
    request: MailAiDraftIn,
    *,
    llm: Any = None,
    environ: Any = None,
) -> MailAiDraftOut:
    """同步入口（API 的 def 路由直接调用）。

    llm / environ 为单测注入点，生产调用只传 db 与 request。
    """
    try:
        return run_coroutine_sync(generate_draft_async(db, request, llm=llm, environ=environ))
    except MailAiNotConfigured as exc:  # 防御性：异步层已转 degraded，不把 Key 问题抛给 500
        return _degraded(None, str(exc))


__all__ = [
    "PREFERENCES_KEY",
    "PREFERENCE_FIELDS",
    "generate_draft",
    "generate_draft_async",
    "get_draft_preferences",
    "merge_requirements",
    "save_draft_preferences",
]
