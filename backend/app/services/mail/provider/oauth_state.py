# SPDX-License-Identifier: Apache-2.0
"""OAuth 授权流程的一次性 state / PKCE 暂存（进程内存，TTL 10 分钟）。

state 只是"这次授权回调对应哪次发起"，不是凭据：不落库、不过期后复用。
进程重启会丢掉未完成的授权（用户重新点一次即可），这比把半截 PKCE 写进磁盘
更安全，也不需要为它设计清理任务。
"""

from __future__ import annotations

import secrets
import threading
import time

TTL_SECONDS = 600
_STATES: dict[str, dict] = {}
_LOCK = threading.Lock()


def _purge_expired(now: float) -> None:
    expired = [key for key, value in _STATES.items() if now - value["created_at"] > TTL_SECONDS]
    for key in expired:
        _STATES.pop(key, None)


def issue_state(
    *,
    provider: str,
    code_verifier: str,
    redirect_uri: str,
    account_id: int | None = None,
    email_address: str = "",
) -> str:
    """登记一次授权发起，返回不可猜测的 state。"""
    state = secrets.token_urlsafe(32)
    with _LOCK:
        _purge_expired(time.monotonic())
        _STATES[state] = {
            "provider": provider,
            "code_verifier": code_verifier,
            "redirect_uri": redirect_uri,
            "account_id": account_id,
            "email_address": email_address,
            "created_at": time.monotonic(),
        }
    return state


def consume_state(state: str) -> dict | None:
    """取出并作废 state；不存在、已用或过期返回 None（一次性）。"""
    with _LOCK:
        now = time.monotonic()
        _purge_expired(now)
        value = _STATES.pop((state or "").strip(), None)
    if value is None:
        return None
    if now - value["created_at"] > TTL_SECONDS:
        return None
    return value


def clear() -> None:
    """清空全部暂存（测试用；生产不需要）。"""
    with _LOCK:
        _STATES.clear()


__all__ = ["TTL_SECONDS", "clear", "consume_state", "issue_state"]
