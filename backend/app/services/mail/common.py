# SPDX-License-Identifier: Apache-2.0
"""邮件中心服务层的共用纯工具。

只在**这里**实现"当前数据集键"与"Message-ID / 主题归一化"：契约要求服务层
`_dataset_key()` 只此一处，归并键也必须在同步、识别、发送三条路径上口径一致
（否则同一封邮件在收件箱与已发送里会被算成两个会话）。
"""

from __future__ import annotations

import re
from datetime import UTC, datetime

#: 回复/转发前缀：中英文按实际邮件客户端会写出的形态收齐。允许重复叠加
#: （"Re: Fwd: Re: xxx" 很常见），也允许全角冒号。
_PREFIX_RE = re.compile(r"^\s*(?:(?:re|fw|fwd|回复|答复|转发|转|sv)\s*[:：]\s*)+", re.IGNORECASE)
_WHITESPACE_RE = re.compile(r"\s+")
_MESSAGE_ID_TOKEN_RE = re.compile(r"<([^<>\s]+)>")
_ANGLE_RE = re.compile(r"^[<>\s]+|[<>\s]+$")


def dataset_key() -> str:
    """当前数据集键。数据集隔离实际靠"每数据集一个库"，本列是防御性冗余。

    读取当前作用域失败时回落 `main`（与 models 默认值一致），绝不因此让一次
    邮件读取 500：数据已经按库隔离，回落只会多一个防御列取值。
    """
    try:
        from ...runtime.dataset_scope import current_dataset_id

        return current_dataset_id()
    except Exception:  # noqa: BLE001 - 数据集指针损坏不阻断邮件读取
        return "main"


def normalize_message_id(value: str | None) -> str:
    """规范化 Message-ID：去掉尖括号与所有空白，保留大小写。

    比对一律走 :func:`message_id_key`（casefold）。邮件客户端写出
    `<ABC@x>` / `ABC@x` 两种形态都有，不归一化会让同一会话断成两截。
    """
    text = (value or "").strip()
    if not text:
        return ""
    token = _MESSAGE_ID_TOKEN_RE.search(text)
    text = token.group(1) if token is not None else _ANGLE_RE.sub("", text)
    text = _WHITESPACE_RE.sub("", text)
    return text[:500]


def message_id_key(value: str | None) -> str:
    """Message-ID 的比较键（大小写不敏感）。"""
    return normalize_message_id(value).casefold()


def subject_key(subject: str | None) -> str:
    """会话兜底归并键：去 Re/Fwd 前缀、casefold、压缩空白、截断 500。"""
    text = (subject or "").strip()
    # 反复剥前缀：一次只剥一个会漏掉 "Re: Fwd: Re: 主题"。
    for _ in range(8):
        stripped = _PREFIX_RE.sub("", text).strip()
        if stripped == text:
            break
        text = stripped
    text = _WHITESPACE_RE.sub(" ", text).strip().casefold()
    return text[:500]


def to_naive_utc(value: datetime | None) -> datetime | None:
    """把带时区的时间转成 UTC 的 naive datetime（全库统一存 naive UTC）。"""
    if value is None:
        return None
    if value.tzinfo is None:
        return value
    return value.astimezone(UTC).replace(tzinfo=None)


def snippet_from(text: str | None, limit: int = 200) -> str:
    """列表页摘要：压缩空白后截断，绝不进日志。"""
    cleaned = _WHITESPACE_RE.sub(" ", (text or "")).strip()
    return cleaned[:limit]


def safe_int(value: object, default: int = 0) -> int:
    try:
        return int(value)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return default


def clamp_text(value: str | None, limit: int) -> str:
    return (value or "").strip()[:limit]


__all__ = [
    "clamp_text",
    "dataset_key",
    "message_id_key",
    "normalize_message_id",
    "safe_int",
    "snippet_from",
    "subject_key",
    "to_naive_utc",
]
