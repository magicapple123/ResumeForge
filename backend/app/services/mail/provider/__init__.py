# SPDX-License-Identifier: Apache-2.0
"""邮件 Provider 构建入口。

`build_provider` 是 API/同步层唯一该调用的工厂：它负责把账户设置 + 凭据
（授权码或 OAuth 令牌）解析成具体 Provider，并在 OAuth 访问令牌过期时用刷新
令牌换新——刷新结果挂在 `provider.updated_credential` 上，由调用方决定何时
安全落库（本函数不碰数据库）。
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from ....models.mail_account import MAIL_AUTH_OAUTH2
from .base import (
    FetchPage,
    MailCredentialSecret,
    MailProvider,
    MailProviderError,
    OutgoingAttachment,
    OutgoingMessage,
    ProviderProbe,
    RemoteAddress,
    RemoteFolder,
    RemoteMessageSummary,
    SendReceipt,
)
from .imap_smtp import ImapSmtpProvider
from .oauth import MailOAuthError, refresh_access_token
from .presets import (
    OAUTH_CAPABLE_PROVIDERS,
    ProviderPreset,
    ServerSettings,
    connection_timeout,
    folder_role_from_name,
    get_preset,
    provider_catalog,
    resolve_connection_settings,
)

__all__ = [
    "OAUTH_CAPABLE_PROVIDERS",
    "FetchPage",
    "ImapSmtpProvider",
    "MailCredentialSecret",
    "MailProvider",
    "MailProviderError",
    "OutgoingAttachment",
    "OutgoingMessage",
    "ProviderPreset",
    "ProviderProbe",
    "RemoteAddress",
    "RemoteFolder",
    "RemoteMessageSummary",
    "SendReceipt",
    "ServerSettings",
    "build_provider",
    "connection_timeout",
    "folder_role_from_name",
    "get_preset",
    "provider_catalog",
    "resolve_connection_settings",
]


def _token_expired(expires_at: datetime | None) -> bool:
    """访问令牌是否已过期（提前 60 秒视为过期，避免"刚连上就 401"）。"""
    if expires_at is None:
        return False
    value = expires_at if expires_at.tzinfo is not None else expires_at.replace(tzinfo=UTC)
    return value - timedelta(seconds=60) <= datetime.now(UTC)


def _refresh_oauth(credential: MailCredentialSecret, *, http_client=None) -> MailCredentialSecret:
    if not credential.refresh_token:
        raise MailProviderError("OAuth 授权已失效，请重新授权", retryable=False, code="auth_failed")
    provider = credential.oauth_provider
    try:
        tokens = refresh_access_token(
            provider, refresh_token=credential.refresh_token, http_client=http_client
        )
    except MailOAuthError as exc:
        raise MailProviderError(str(exc), retryable=False, code="auth_failed") from exc
    return MailCredentialSecret(
        auth_type=MAIL_AUTH_OAUTH2,
        refresh_token=tokens.refresh_token or credential.refresh_token,
        access_token=tokens.access_token,
        expires_at=tokens.expires_at,
        oauth_provider=provider,
    )


def build_provider(
    account,
    credential: MailCredentialSecret,
    *,
    http_client=None,
    timeout: float | None = None,
) -> MailProvider:
    """按账户与凭据构建 Provider。

    OAuth 账户：访问令牌缺失/过期且有刷新令牌时，先用注入的 HTTP 客户端换新，
    把新令牌挂在返回对象的 `updated_credential` 上（调用方负责安全落库）。
    刷新失败统一抛 `MailProviderError(code="auth_failed")`，由账户层标
    `reauth_required`，不在这里写任何数据库。
    """
    preset = get_preset(account.provider)
    settings = resolve_connection_settings(account.provider, account.settings)
    effective = credential
    if account.provider in OAUTH_CAPABLE_PROVIDERS or credential.auth_type == MAIL_AUTH_OAUTH2:
        oauth_provider = credential.oauth_provider or account.provider
        effective = MailCredentialSecret(
            auth_type=MAIL_AUTH_OAUTH2,
            refresh_token=credential.refresh_token,
            access_token=credential.access_token,
            expires_at=credential.expires_at,
            oauth_provider=oauth_provider,
        )
        if not effective.access_token or _token_expired(effective.expires_at):
            effective = _refresh_oauth(effective, http_client=http_client)
    provider = ImapSmtpProvider(
        server=ServerSettings(
            email_address=account.email_address,
            imap_host=settings["imap_host"],
            imap_port=settings["imap_port"],
            imap_security=settings["imap_security"],
            smtp_host=settings["smtp_host"],
            smtp_port=settings["smtp_port"],
            smtp_security=settings["smtp_security"],
        ),
        credential=effective,
        provider_name=account.provider,
        timeout=timeout if timeout is not None else connection_timeout(),
    )
    if effective is not credential and effective.access_token != credential.access_token:
        provider.updated_credential = effective
    _ = preset
    return provider
