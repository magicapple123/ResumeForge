# SPDX-License-Identifier: Apache-2.0
"""Gmail / Outlook 的 OAuth2（授权码 + PKCE）。

两者都**只用来拿 IMAP/SMTP 的访问令牌**：不引入 HTTP 邮件 API，邮件同步仍走
标准库 IMAP。HTTP 调用通过注入的 `http_client` 完成（默认 httpx.Client），
测试用假客户端即可离线覆盖授权 URL、code→token、refresh 三条路径。

三个入口：

- `start_authorization`：生成一次性 state + PKCE，返回 `OAuthState`（10 分钟有效）；
- `build_authorize_url_for_state`：把 state 拼成服务商授权页 URL；
- `finish_authorization`：校验 state → code 换 token → 保存凭据 → 创建/重新授权账户。

客户端凭据从 `config.get_settings()` 的 `mail_gmail_client_id/secret`、
`mail_outlook_client_id/secret` 读取（环境变量同名可覆盖配置）；未配置时抛
`MailOAuthError(code="oauth_not_configured")`。错误信息只带错误码，不回显
token / code / 邮箱地址，也不写日志。
"""

from __future__ import annotations

import base64
import contextlib
import hashlib
import json
import os
import secrets
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from urllib.parse import urlencode

from .oauth_state import consume_state, issue_state
from .presets import OAUTH_CAPABLE_PROVIDERS

#: 固定 OAuth 端点与 scope。Gmail 的 IMAP/SMTP 需要 `https://mail.google.com/`；
#: Outlook 需要 IMAP.AccessAsUser.All + SMTP.Send（均走 office.com 资源、非 Graph）。
#: 测试可以 monkeypatch 本字典里的 token 端点指向本地模拟 OAuth 服务。
OAUTH_PROVIDERS: dict[str, dict[str, str]] = {
    "gmail": {
        "authorize": "https://accounts.google.com/o/oauth2/v2/auth",
        "token": "https://oauth2.googleapis.com/token",
        "scope": "openid email profile https://mail.google.com/",
        "imap_host": "imap.gmail.com",
        "smtp_host": "smtp.gmail.com",
    },
    "outlook": {
        "authorize": "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
        "token": "https://login.microsoftonline.com/common/oauth2/v2.0/token",
        "scope": (
            "openid email profile offline_access "
            "https://outlook.office.com/IMAP.AccessAsUser.All "
            "https://outlook.office.com/SMTP.Send"
        ),
        "imap_host": "outlook.office365.com",
        "smtp_host": "smtp.office365.com",
    },
}

#: 每个 OAuth 应用的 client_id / client_secret：配置对象字段名（环境变量同名覆盖）。
_CLIENT_ENV: dict[str, tuple[str, str]] = {
    "gmail": ("mail_gmail_client_id", "mail_gmail_client_secret"),
    "outlook": ("mail_outlook_client_id", "mail_outlook_client_secret"),
}

DEFAULT_REDIRECT_PATH = "/api/mail/oauth/{provider}/callback"
_DEFAULT_HTTP_TIMEOUT = 30.0


class MailOAuthError(Exception):
    """OAuth 流程失败。`code` 取值见各端点；message 是可直接展示的中文。"""

    def __init__(self, message: str, *, code: str = "oauth_failed"):
        super().__init__(message)
        self.message = message
        self.code = code


@dataclass(frozen=True)
class OAuthTokens:
    email_address: str
    refresh_token: str
    access_token: str
    expires_at: datetime | None = None


@dataclass(frozen=True)
class OAuthState:
    """一次授权发起的上下文（只存内存，state 10 分钟一次性）。"""

    state: str
    provider: str
    code_verifier: str
    code_challenge: str
    redirect_uri: str
    account_id: int | None = None
    email_address: str = ""


def pkce_pair() -> tuple[str, str]:
    """生成 PKCE（S256）的 code_verifier 与 code_challenge。"""
    verifier = secrets.token_urlsafe(64)
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")
    return verifier, challenge


def _provider_config(provider: str) -> dict[str, str]:
    config = OAUTH_PROVIDERS.get(provider)
    if config is None or provider not in OAUTH_CAPABLE_PROVIDERS:
        raise MailOAuthError("不支持的 OAuth 邮箱类型", code="unsupported_provider")
    return config


def oauth_credentials(provider: str) -> tuple[str, str]:
    """读取 OAuth 应用的 client_id / client_secret；未配置抛结构化错误。"""
    _provider_config(provider)
    id_field, secret_field = _CLIENT_ENV[provider]
    client_id = ""
    client_secret = ""
    try:
        from ....config import get_settings

        settings = get_settings()
        client_id = str(getattr(settings, id_field, "") or "").strip()
        client_secret = str(getattr(settings, secret_field, "") or "").strip()
    except Exception:  # noqa: BLE001 - 配置读取失败按未配置处理
        client_id = ""
        client_secret = ""
    if not client_id:
        client_id = (os.environ.get(id_field.upper()) or os.environ.get(id_field) or "").strip()
    if not client_secret:
        client_secret = (
            os.environ.get(secret_field.upper()) or os.environ.get(secret_field) or ""
        ).strip()
    if not client_id or not client_secret:
        raise MailOAuthError(
            "尚未配置该邮箱类型的 OAuth 应用，请先在服务端配置客户端 ID 与密钥",
            code="oauth_not_configured",
        )
    return client_id, client_secret


def build_authorize_url(
    provider: str, *, state: str, code_challenge: str, redirect_uri: str
) -> str:
    """构造授权页 URL（含 PKCE 与一次性 state）。"""
    config = _provider_config(provider)
    client_id, _client_secret = oauth_credentials(provider)
    params = {
        "client_id": client_id,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": config["scope"],
        "state": state,
        "code_challenge": code_challenge,
        "code_challenge_method": "S256",
    }
    if provider == "gmail":
        # Google 要求显式 offline + consent 才会在首次授权返回 refresh_token。
        params["access_type"] = "offline"
        params["prompt"] = "consent"
    return f"{config['authorize']}?{urlencode(params)}"


def start_authorization(
    provider: str, *, account_id: int | None = None, redirect_uri: str
) -> OAuthState:
    """发起授权：校验客户端已配置，生成 PKCE 与一次性 state。"""
    _provider_config(provider)
    oauth_credentials(provider)
    verifier, challenge = pkce_pair()
    state = issue_state(
        provider=provider,
        code_verifier=verifier,
        redirect_uri=redirect_uri,
        account_id=account_id,
    )
    return OAuthState(
        state=state,
        provider=provider,
        code_verifier=verifier,
        code_challenge=challenge,
        redirect_uri=redirect_uri,
        account_id=account_id,
    )


def build_authorize_url_for_state(state: OAuthState) -> str:
    """把 `start_authorization` 的结果拼成授权页 URL。"""
    return build_authorize_url(
        state.provider,
        state=state.state,
        code_challenge=state.code_challenge,
        redirect_uri=state.redirect_uri,
    )


def _base64url_decode(value: str) -> bytes:
    padded = value + "=" * (-len(value) % 4)
    return base64.urlsafe_b64decode(padded.encode("ascii"))


def email_from_id_token(id_token: str) -> str:
    """从 id_token（JWT）载荷取邮箱；不验签（token 由 TLS 直连的 token 端点返回）。"""
    parts = (id_token or "").split(".")
    if len(parts) < 2:
        return ""
    try:
        payload = json.loads(_base64url_decode(parts[1]).decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        return ""
    if not isinstance(payload, dict):
        return ""
    for key in ("email", "preferred_username", "upn"):
        value = str(payload.get(key) or "").strip().lower()
        if "@" in value:
            return value[:320]
    return ""


def _tokens_from_payload(payload: dict, *, previous_refresh: str = "") -> OAuthTokens:
    access_token = str(payload.get("access_token") or "")
    if not access_token:
        raise MailOAuthError("OAuth 授权失败，请重试", code="oauth_failed")
    refresh_token = str(payload.get("refresh_token") or previous_refresh or "")
    expires_at = None
    expires_in = payload.get("expires_in")
    if isinstance(expires_in, (int, float, str)) and str(expires_in).strip():
        try:
            expires_at = datetime.now(UTC) + timedelta(seconds=int(expires_in))
        except (TypeError, ValueError):
            expires_at = None
    email_address = email_from_id_token(str(payload.get("id_token") or ""))
    return OAuthTokens(
        email_address=email_address,
        refresh_token=refresh_token,
        access_token=access_token,
        expires_at=expires_at,
    )


def _post_token(config: dict[str, str], data: dict[str, str], http_client) -> dict:
    """POST token 端点；错误只转成结构化错误码，不回显服务端原文。"""
    owns_client = http_client is None
    client = http_client
    if client is None:
        import httpx

        client = httpx.Client(timeout=_DEFAULT_HTTP_TIMEOUT)
    try:
        try:
            response = client.post(
                config["token"], data=data, headers={"Accept": "application/json"}
            )
        except Exception as exc:  # noqa: BLE001 - 网络层异常统一转 OAuth 错误
            raise MailOAuthError("连接 OAuth 服务失败，请检查网络后重试", code="network") from exc
    finally:
        if owns_client:
            with contextlib.suppress(Exception):
                client.close()
    try:
        payload = response.json()
    except ValueError:
        payload = {}
    if not isinstance(payload, dict):
        payload = {}
    status = getattr(response, "status_code", 200)
    if status >= 400 or payload.get("error"):
        code = str(payload.get("error") or "oauth_failed")
        if code == "invalid_grant":
            raise MailOAuthError("授权已失效，请重新授权该邮箱", code="invalid_grant")
        raise MailOAuthError("OAuth 授权失败，请重试", code="oauth_failed")
    return payload


def exchange_code(
    provider: str,
    *,
    code: str,
    code_verifier: str,
    redirect_uri: str,
    http_client=None,
) -> OAuthTokens:
    """授权码换 token。"""
    config = _provider_config(provider)
    client_id, client_secret = oauth_credentials(provider)
    data = {
        "grant_type": "authorization_code",
        "code": code,
        "redirect_uri": redirect_uri,
        "client_id": client_id,
        "client_secret": client_secret,
        "code_verifier": code_verifier,
    }
    return _tokens_from_payload(_post_token(config, data, http_client))


def refresh_access_token(provider: str, *, refresh_token: str, http_client=None) -> OAuthTokens:
    """用刷新令牌换新的访问令牌；服务端未返回新 refresh_token 时沿用旧值。"""
    config = _provider_config(provider)
    client_id, client_secret = oauth_credentials(provider)
    data = {
        "grant_type": "refresh_token",
        "refresh_token": refresh_token,
        "client_id": client_id,
        "client_secret": client_secret,
        "scope": config["scope"],
    }
    return _tokens_from_payload(
        _post_token(config, data, http_client), previous_refresh=refresh_token
    )


def finish_authorization(db, provider: str, *, code: str, state: str, http_client=None):
    """回调收尾：校验 state → 换 token → 保存凭据 → 新建/重新授权账户并返回。"""
    payload = consume_state(state)
    if payload is None:
        raise MailOAuthError("授权请求已过期或已使用，请重新发起", code="state")
    if str(payload.get("provider") or "") != provider:
        raise MailOAuthError("授权请求与当前邮箱类型不匹配，请重新发起", code="state")
    tokens = exchange_code(
        provider,
        code=code,
        code_verifier=str(payload.get("code_verifier") or ""),
        redirect_uri=str(payload.get("redirect_uri") or ""),
        http_client=http_client,
    )
    email_address = (
        (tokens.email_address or str(payload.get("email_address") or "")).strip().lower()
    )
    if not email_address:
        raise MailOAuthError("未能确认授权的邮箱地址，请重新授权", code="email_missing")
    from ....models.mail_account import (
        MAIL_ACCOUNT_REAUTH_REQUIRED,
        MAIL_AUTH_OAUTH2,
        MailAccount,
    )
    from ...mail.common import dataset_key
    from ...mail.provider.presets import resolve_connection_settings
    from .. import accounts as account_service

    account = None
    account_id = payload.get("account_id")
    if account_id is not None:
        account = db.get(MailAccount, int(account_id))
        if account is None or account.dataset_key != dataset_key():
            account = None
    if account is None:
        account = (
            db.query(MailAccount)
            .filter(
                MailAccount.dataset_key == dataset_key(),
                MailAccount.email_address == email_address,
            )
            .first()
        )
    if account is not None and account.provider != provider:
        raise MailOAuthError("该邮箱已绑定为其他邮箱类型，请先解绑后再授权", code="conflict")
    if account is None:
        account = MailAccount(
            dataset_key=dataset_key(),
            provider=provider,
            email_address=email_address,
            auth_type=MAIL_AUTH_OAUTH2,
            status=MAIL_ACCOUNT_REAUTH_REQUIRED,
            status_reason="请完成 OAuth 授权",
            settings=resolve_connection_settings(provider, {}),
            capabilities={"imap": True, "smtp": True, "append": True, "oauth": True},
            sync_options={},
        )
        db.add(account)
        db.flush()
    return account_service.save_oauth_tokens(
        db,
        account,
        refresh_token=tokens.refresh_token,
        access_token=tokens.access_token,
        expires_at=tokens.expires_at,
    )


__all__ = [
    "DEFAULT_REDIRECT_PATH",
    "OAUTH_PROVIDERS",
    "MailOAuthError",
    "OAuthState",
    "OAuthTokens",
    "build_authorize_url",
    "build_authorize_url_for_state",
    "email_from_id_token",
    "exchange_code",
    "finish_authorization",
    "oauth_credentials",
    "pkce_pair",
    "refresh_access_token",
    "start_authorization",
]
