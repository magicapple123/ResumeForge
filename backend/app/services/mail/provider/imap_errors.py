# SPDX-License-Identifier: Apache-2.0
"""协议异常 → `MailProviderError` 的统一映射。

码值约定（同步层据此决定是否重试/要求重新授权）：

- auth_failed：授权码/令牌失效（不可重试，账户要标 reauth_required）；
- network / timeout：连接层失败（可重试）；
- protocol / folder_unavailable / message_missing：服务器协议或状态问题（可重试）。

日志只记操作系统异常类型，不记异常原文——SMTP/IMAP 服务端报错可能回显邮箱地址。
"""

from __future__ import annotations

import imaplib
import logging
import smtplib
import socket
import ssl

from .base import MailProviderError

logger = logging.getLogger(__name__)

_AUTH_ERROR_HINTS = (
    "auth",
    "login",
    "credential",
    "password",
    "invalid",
    "unsafe",
    "denied",
    "revoked",
)


def map_imap_error(exc: BaseException, action: str) -> MailProviderError:
    """把一次 IMAP/SMTP 操作失败转成结构化错误。"""
    logger.info("邮件服务器操作失败 action=%s type=%s", action, type(exc).__name__)
    text = str(exc or "")
    lowered = text.casefold()
    if isinstance(exc, (socket.timeout, TimeoutError)):
        return MailProviderError("连接邮件服务器超时，请稍后重试", retryable=True, code="timeout")
    if isinstance(exc, ssl.SSLError):
        return MailProviderError(
            "邮件服务器安全连接失败，请检查端口与加密方式", retryable=True, code="network"
        )
    if isinstance(exc, (imaplib.IMAP4.error, smtplib.SMTPAuthenticationError)):
        if any(hint in lowered for hint in _AUTH_ERROR_HINTS) or isinstance(
            exc, smtplib.SMTPAuthenticationError
        ):
            return MailProviderError(
                "邮箱认证失败：请确认使用授权码（不是登录密码）并已开启 IMAP/SMTP 服务",
                retryable=False,
                code="auth_failed",
            )
        return MailProviderError("邮件服务器返回协议错误", retryable=True, code="protocol")
    if isinstance(exc, (OSError, smtplib.SMTPException)):
        return MailProviderError("连接邮件服务器失败，请检查网络", retryable=True, code="network")
    return MailProviderError("邮件服务器操作失败", retryable=True, code="protocol")


__all__ = ["map_imap_error"]
