# SPDX-License-Identifier: Apache-2.0
"""邮箱账户生命周期：连接测试 / 绑定 / 改名 / 重新授权 / 解绑 / Provider 构建。

安全边界：

- 授权码与 OAuth 令牌**只经过 `secrets`** 落库（DPAPI / Keychain / Secret Service），
  本模块的请求对象与返回值都不回显秘密；
- 平台没有安全存储时，`remember=False` 才允许"仅本次会话"，否则抛
  `MailAccountError(code="secure_storage_unavailable")`，绝不静默写明文；
- 解绑时先清理系统安全存储条目，再靠数据库外键级联删文件夹/邮件/凭据行。
"""

from __future__ import annotations

import logging
from typing import cast

from sqlalchemy.orm import Session

from ...models.mail_account import (
    MAIL_ACCOUNT_ACTIVE,
    MAIL_ACCOUNT_DISABLED,
    MAIL_ACCOUNT_REAUTH_REQUIRED,
    MAIL_AUTH_OAUTH2,
    MAIL_AUTH_PASSWORD,
    MailAccount,
    MailCredential,
)
from ...models.profile import utcnow
from ...schemas.mail import (
    MailAccountCreate,
    MailAccountSettingsIn,
    MailAccountTestIn,
    MailAccountUpdate,
)
from ...schemas.mail import MailProvider as MailProviderLiteral
from . import secrets as secret_service
from .common import dataset_key
from .provider import build_provider
from .provider.base import MailCredentialSecret, MailProvider, MailProviderError, ProviderProbe
from .provider.presets import OAUTH_CAPABLE_PROVIDERS, resolve_connection_settings

logger = logging.getLogger(__name__)

_PROBE_CODE_MAP = {"auth_failed": "auth", "config": "config"}


class MailAccountError(Exception):
    """账户操作失败：`code` ∈ config/auth/duplicate/secure_storage_unavailable。"""

    def __init__(self, message: str, *, code: str = "config"):
        super().__init__(message)
        self.message = message
        self.code = code


def _is_oauth(payload_provider: str, auth_type: str) -> bool:
    return payload_provider in OAUTH_CAPABLE_PROVIDERS or auth_type == MAIL_AUTH_OAUTH2


def _settings_of(payload) -> dict:
    try:
        return resolve_connection_settings(payload.provider, payload.settings.model_dump())
    except AttributeError:
        return resolve_connection_settings(
            payload.provider, dict(getattr(payload, "settings", {}) or {})
        )


def _transient_account(
    provider: str, email_address: str, auth_type: str, settings: dict
) -> MailAccount:
    """未入库的账户对象（只用于连接测试/构建 Provider）。"""
    return MailAccount(
        provider=provider,
        email_address=email_address,
        auth_type=auth_type,
        settings=settings,
        status=MAIL_ACCOUNT_ACTIVE,
    )


def test_connection(payload: MailAccountTestIn) -> ProviderProbe:
    """绑定前测试连接（不落库、不写日志）。"""
    if _is_oauth(payload.provider, payload.auth_type):
        return ProviderProbe(
            ok=False,
            code="config",
            error="OAuth 邮箱请先完成授权，授权成功后再测试发信",
        )
    account = _transient_account(
        payload.provider, payload.email_address, payload.auth_type, _settings_of(payload)
    )
    credential = MailCredentialSecret(auth_type=MAIL_AUTH_PASSWORD, password=payload.password)
    try:
        provider = build_provider(account, credential)
    except MailProviderError as exc:
        return ProviderProbe(ok=False, code=exc.code, error=exc.message)
    try:
        return provider.test_connection()
    finally:
        provider.close()


def create_account(db: Session, payload: MailAccountCreate) -> MailAccount:
    """测试连接 → 安全保存凭据 → 建账户（OAuth 账户先建行、等回调补令牌）。"""
    existing = (
        db.query(MailAccount)
        .filter(
            MailAccount.dataset_key == dataset_key(),
            MailAccount.email_address == payload.email_address,
        )
        .first()
    )
    if existing is not None:
        raise MailAccountError("该邮箱已绑定，请直接编辑或重新授权", code="duplicate")
    oauth = _is_oauth(payload.provider, payload.auth_type)
    settings = _settings_of(payload)
    probe: ProviderProbe | None = None
    if not oauth:
        probe = test_connection(
            MailAccountTestIn(
                provider=payload.provider,
                email_address=payload.email_address,
                password=payload.password,
                settings=payload.settings,
                auth_type=MAIL_AUTH_PASSWORD,
            )
        )
        if not probe.ok:
            raise MailAccountError(
                probe.error or "连接邮箱失败，请检查授权码与 IMAP/SMTP 设置",
                code=_PROBE_CODE_MAP.get(probe.code, "config"),
            )
    account = MailAccount(
        dataset_key=dataset_key(),
        provider=payload.provider,
        email_address=payload.email_address,
        display_name=payload.display_name or "",
        label=payload.label or "",
        auth_type=MAIL_AUTH_OAUTH2 if oauth else MAIL_AUTH_PASSWORD,
        status=MAIL_ACCOUNT_REAUTH_REQUIRED if oauth else MAIL_ACCOUNT_ACTIVE,
        status_reason="请完成 OAuth 授权" if oauth else "",
        settings=settings,
        capabilities=dict(probe.capabilities) if probe is not None else {},
        sync_options={"first_sync_days": int(payload.first_sync_days)},
    )
    db.add(account)
    db.flush()
    if oauth:
        db.commit()
        db.refresh(account)
        return account
    try:
        storage, ref, ciphertext = secret_service.save_secret(
            dataset_key(), account.id, payload.password, remember=payload.remember
        )
    except (secret_service.MailSecretUnavailable, secret_service.MailSecretError) as exc:
        db.rollback()
        raise MailAccountError(exc.message, code=exc.code) from exc
    db.add(
        MailCredential(
            dataset_key=dataset_key(),
            account_id=account.id,
            auth_type=MAIL_AUTH_PASSWORD,
            secret_ref=ref,
            secret_ciphertext=ciphertext,
            storage=storage,
        )
    )
    db.commit()
    db.refresh(account)
    logger.info("已绑定邮箱账户 id=%s provider=%s", account.id, account.provider)
    return account


def update_account(db: Session, account: MailAccount, payload: MailAccountUpdate) -> MailAccount:
    if payload.label is not None:
        account.label = payload.label.strip()[:120]
    if payload.display_name is not None:
        account.display_name = payload.display_name.strip()[:120]
    if payload.first_sync_days is not None:
        options = dict(account.sync_options or {})
        options["first_sync_days"] = int(payload.first_sync_days)
        account.sync_options = options
    if payload.status is not None:
        # 只允许在 active / disabled 间切换；reauth_required 由授权失败/重新授权写入。
        account.status = (
            MAIL_ACCOUNT_ACTIVE if payload.status == MAIL_ACCOUNT_ACTIVE else MAIL_ACCOUNT_DISABLED
        )
        if account.status == MAIL_ACCOUNT_ACTIVE:
            account.status_reason = ""
    account.updated_at = utcnow()
    db.commit()
    db.refresh(account)
    return account


def reauth_account(
    db: Session, account: MailAccount, *, password: str, remember: bool | None
) -> MailAccount:
    """用新的授权码重新授权（先测试连接，成功才落库）。"""
    if not password:
        raise MailAccountError("请输入新的授权码", code="auth")
    probe = test_connection(
        MailAccountTestIn(
            # 列里是 str，取值域由绑定入口的校验保证；测试连接需要一个 Literal。
            provider=cast(MailProviderLiteral, account.provider),
            email_address=account.email_address,
            password=password,
            settings=MailAccountSettingsIn.model_validate(account.settings or {}),
            auth_type=MAIL_AUTH_PASSWORD,
        )
    )
    if not probe.ok:
        raise MailAccountError(
            probe.error or "新授权码无法登录，请检查后重试",
            code=_PROBE_CODE_MAP.get(probe.code, "auth"),
        )
    credential = _credential_row(db, account)
    try:
        if remember is False:
            secret_service.save_credential_secret(credential, password, remember=False)
        else:
            secret_service.save_credential_secret(credential, password, remember=True)
    except (secret_service.MailSecretUnavailable, secret_service.MailSecretError) as exc:
        raise MailAccountError(exc.message, code=exc.code) from exc
    account.status = MAIL_ACCOUNT_ACTIVE
    account.status_reason = ""
    account.last_sync_error = ""
    account.auth_type = MAIL_AUTH_PASSWORD
    if probe.capabilities:
        account.capabilities = dict(probe.capabilities)
    account.updated_at = utcnow()
    db.commit()
    db.refresh(account)
    return account


def save_oauth_tokens(
    db: Session,
    account: MailAccount,
    *,
    refresh_token: str,
    access_token: str = "",
    expires_at=None,
    remember: bool = True,
) -> MailAccount:
    """OAuth 回调成功后保存 refresh/access token 并激活账户（API 调用）。"""
    credential = _credential_row(db, account)
    try:
        secret_service.save_credential_secret(credential, refresh_token, remember=remember)
        secret_service.save_credential_access_token(credential, access_token)
    except (secret_service.MailSecretUnavailable, secret_service.MailSecretError) as exc:
        db.rollback()
        raise MailAccountError(exc.message, code=exc.code) from exc
    credential.auth_type = MAIL_AUTH_OAUTH2
    credential.access_expires_at = expires_at
    credential.last_refresh_at = utcnow() if access_token else credential.last_refresh_at
    credential.refresh_error = ""
    account.auth_type = MAIL_AUTH_OAUTH2
    account.status = MAIL_ACCOUNT_ACTIVE
    account.status_reason = ""
    account.last_sync_error = ""
    account.updated_at = utcnow()
    if not account.capabilities:
        account.capabilities = {"imap": True, "smtp": True, "append": True, "oauth": True}
    db.commit()
    db.refresh(account)
    return account


def delete_account(db: Session, account_id: int) -> bool:
    """解绑账户：先清系统安全存储条目，再级联删数据库行（不级联删简历/投递记录）。"""
    account = db.get(MailAccount, int(account_id))
    if account is None or account.dataset_key != dataset_key():
        return False
    credential = (
        db.query(MailCredential).filter(MailCredential.account_id == account.id).one_or_none()
    )
    if credential is not None:
        secret_service.delete_secret(credential)
        db.delete(credential)
        db.flush()
    db.delete(account)
    db.commit()
    logger.info("已解绑邮箱账户 id=%s", account_id)
    return True


def secure_storage_info() -> dict:
    """当前平台的安全存储能力（前端据此决定是否给"仅本次会话"选项）。"""
    return secret_service.detect()


def account_secret_available(db: Session, account: MailAccount) -> bool:
    """账户是否还有可读取的凭据（会话版未过期 / 安全存储可解密）。"""
    credential = (
        db.query(MailCredential).filter(MailCredential.account_id == account.id).one_or_none()
    )
    if credential is None:
        return False
    try:
        if account.auth_type == MAIL_AUTH_OAUTH2:
            return bool(
                secret_service.load_credential_secret(credential)
                or secret_service.load_credential_access_token(credential)
            )
        return bool(secret_service.load_credential_secret(credential))
    except secret_service.MailSecretUnavailable:
        return False


def _credential_row(db: Session, account: MailAccount) -> MailCredential:
    credential = (
        db.query(MailCredential).filter(MailCredential.account_id == account.id).one_or_none()
    )
    if credential is None:
        credential = MailCredential(
            dataset_key=dataset_key(),
            account_id=account.id,
            auth_type=account.auth_type,
            storage=secret_service.detect().get("storage", "session_only"),
        )
        db.add(credential)
        db.flush()
    return credential


def build_provider_for_account(
    db: Session, account: MailAccount, *, provider_factory=None
) -> MailProvider:
    """构建 Provider；OAuth 访问令牌过期时自动刷新并安全落库。"""
    if provider_factory is not None:
        return provider_factory(account)
    credential = (
        db.query(MailCredential).filter(MailCredential.account_id == account.id).one_or_none()
    )
    secret = MailCredentialSecret(auth_type=account.auth_type, oauth_provider=account.provider)
    try:
        if account.auth_type == MAIL_AUTH_OAUTH2:
            if credential is None:
                raise MailProviderError(
                    "请先完成该邮箱的 OAuth 授权", retryable=False, code="auth_failed"
                )
            secret.refresh_token = secret_service.load_credential_secret(credential) or ""
            secret.access_token = secret_service.load_credential_access_token(credential) or ""
            secret.expires_at = credential.access_expires_at
        else:
            secret.password = (
                secret_service.load_credential_secret(credential) if credential is not None else ""
            )
            if not secret.password:
                raise MailProviderError(
                    "邮箱授权码缺失，请重新填写", retryable=False, code="auth_failed"
                )
    except secret_service.MailSecretUnavailable as exc:
        raise MailProviderError(exc.message, retryable=False, code="auth_failed") from exc
    provider = build_provider(account, secret)
    updated = provider.updated_credential
    if updated is not None and credential is not None and updated is not secret:
        try:
            if updated.refresh_token:
                secret_service.save_credential_secret(credential, updated.refresh_token)
            if updated.access_token:
                secret_service.save_credential_access_token(credential, updated.access_token)
            credential.access_expires_at = updated.expires_at
            credential.last_refresh_at = utcnow()
            credential.refresh_error = ""
            db.commit()
        except (secret_service.MailSecretUnavailable, secret_service.MailSecretError):
            db.rollback()
            logger.warning("OAuth 访问令牌刷新成功但落库失败 account_id=%s", account.id)
    return provider


__all__ = [
    "MailAccountError",
    "account_secret_available",
    "build_provider_for_account",
    "create_account",
    "delete_account",
    "reauth_account",
    "save_oauth_tokens",
    "secure_storage_info",
    "test_connection",
    "update_account",
]
