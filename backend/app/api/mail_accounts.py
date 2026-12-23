# SPDX-License-Identifier: Apache-2.0
"""求职邮件中心 API：账户绑定/重授权/删除、OAuth 回调、Provider 目录、设置与投投范围。

- 凭据只在创建/重授权请求里出现；响应绝不含授权码或令牌。
- OAuth 回调走浏览器重定向回前端 /mail（成功/失败都带查询参数），便于任何浏览器打开。
- 设置与投投范围存 AppSetting（由 services/mail/settings 统一读写）。
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session

from ..database import get_db
from ..runtime import dataset_scope
from ..schemas.mail import (
    MailAccountCreate,
    MailAccountListOut,
    MailAccountOut,
    MailAccountReauthIn,
    MailAccountTestIn,
    MailAccountTestOut,
    MailAccountUpdate,
    MailAssistantScopeOut,
    MailAssistantScopeUpdate,
    MailDraftPreferencesIn,
    MailOAuthStartOut,
    MailProviderCatalogOut,
    MailProviderPresetOut,
    MailSettingsOut,
    MailSettingsUpdate,
)
from .mail_common import account_out, current_dataset_key, get_account

logger = logging.getLogger(__name__)

router = APIRouter(tags=["mail"])


def _accounts_service():
    from ..services.mail import accounts as service

    return service


def _oauth_service():
    from ..services.mail.provider import oauth as service

    return service


def _settings_service():
    from ..services.mail import settings as service

    return service


def _secrets_service():
    from ..services.mail import secrets as service

    return service


@router.get("/accounts", response_model=MailAccountListOut)
def list_accounts(db: Session = Depends(get_db)):
    from ..services.mail import queries as mail_queries

    rows = mail_queries.accounts_for_dataset(db, current_dataset_key())
    items = [account_out(db, account) for account in rows]
    return MailAccountListOut(items=items, total=len(items))


@router.post("/accounts", response_model=MailAccountOut, status_code=201)
def create_account(payload: MailAccountCreate, db: Session = Depends(get_db)):
    service = _accounts_service()
    try:
        account = service.create_account(db, payload)
    except service.MailAccountError as exc:
        raise HTTPException(status_code=_status_for(exc.code), detail=str(exc)) from exc
    return account_out(db, account)


@router.post("/accounts/test", response_model=MailAccountTestOut)
def test_account(payload: MailAccountTestIn):  # noqa: ARG001 - db 不需要
    service = _accounts_service()
    probe = service.test_connection(payload)
    return MailAccountTestOut(
        ok=bool(probe.ok),
        code=str(probe.code),
        message=str(probe.error),
        folders=[folder.display_name or folder.name for folder in probe.folders],
        capabilities=dict(probe.capabilities or {}),
    )


@router.patch("/accounts/{account_id}", response_model=MailAccountOut)
def update_account(account_id: int, payload: MailAccountUpdate, db: Session = Depends(get_db)):
    account = get_account(db, account_id)
    service = _accounts_service()
    try:
        account = service.update_account(db, account, payload)
    except service.MailAccountError as exc:
        raise HTTPException(status_code=_status_for(exc.code), detail=str(exc)) from exc
    return account_out(db, account)


@router.delete("/accounts/{account_id}", status_code=204)
def remove_account(account_id: int, db: Session = Depends(get_db)):
    account = get_account(db, account_id)
    service = _accounts_service()
    if not service.delete_account(db, account.id):
        raise HTTPException(status_code=404, detail="邮箱账户不存在或已解绑")


@router.post("/accounts/{account_id}/reauth", response_model=MailAccountOut)
def reauth_account(account_id: int, payload: MailAccountReauthIn, db: Session = Depends(get_db)):
    account = get_account(db, account_id)
    service = _accounts_service()
    try:
        account = service.reauth_account(
            db, account, password=payload.password, remember=payload.remember
        )
    except service.MailAccountError as exc:
        raise HTTPException(status_code=_status_for(exc.code), detail=str(exc)) from exc
    return account_out(db, account)


def _oauth_redirect_uri(request: Request, provider: str) -> str:
    """回调地址：优先配置项，否则按当前请求 Host 推导（本地默认 127.0.0.1:8000）。"""
    from ..config import get_settings

    base = (get_settings().mail_oauth_redirect_base or "").strip().rstrip("/")
    if not base:
        base = str(request.base_url).rstrip("/")
    return f"{base}/api/mail/oauth/{provider}/callback"


@router.get("/oauth/{provider}/authorize-url", response_model=MailOAuthStartOut)
def oauth_authorize_url(
    provider: str,
    request: Request,
    account_id: int | None = Query(default=None),
    db: Session = Depends(get_db),
):
    service = _oauth_service()
    if provider not in {"gmail", "outlook"}:
        raise HTTPException(status_code=400, detail="仅 Gmail 与 Outlook 支持 OAuth 绑定")
    account = get_account(db, account_id) if account_id is not None else None
    try:
        state = service.start_authorization(
            provider,
            account_id=account.id if account else None,
            redirect_uri=_oauth_redirect_uri(request, provider),
        )
        authorize_url = service.build_authorize_url_for_state(state)
    except service.MailOAuthError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return MailOAuthStartOut(authorize_url=authorize_url, state=state.state, provider=provider)


#: 跳到前端的失败地址。**值是字面量**，不是拼接出来的：`error` 来自外部跳转，
#: 允许的码只有下面这张表里的那些，查不到就统一走 oauth_failed。这样无论回调
#: 传什么，302 的目标都只会是这张表里的常量之一。
_OAUTH_ERROR_URLS: dict[str, str] = {
    code: f"/mail?oauth_error={code}"
    for code in (
        "access_denied",
        "invalid_request",
        "invalid_client",
        "invalid_grant",
        "unauthorized_client",
        "unsupported_response_type",
        "invalid_scope",
        "server_error",
        "temporarily_unavailable",
        # 以下为本服务自己的错误码（见 services/mail/provider/oauth.py）
        "conflict",
        "email_missing",
        "network",
        "oauth_failed",
        "oauth_not_configured",
        "state",
        "unsupported_provider",
    )
}
_OAUTH_DEFAULT_ERROR_URL = _OAUTH_ERROR_URLS["oauth_failed"]


def _oauth_error_url(value: str) -> str:
    return _OAUTH_ERROR_URLS.get((value or "").strip().casefold(), _OAUTH_DEFAULT_ERROR_URL)


@router.get("/oauth/{provider}/callback")
def oauth_callback(
    provider: str,
    code: str = Query(default=""),
    state: str = Query(default=""),
    error: str = Query(default=""),
    db: Session = Depends(get_db),
):
    """OAuth 回调：成功/失败都重定向回前端邮件页，不把令牌放进 URL。"""
    if provider not in {"gmail", "outlook"}:
        raise HTTPException(status_code=400, detail="仅 Gmail 与 Outlook 支持 OAuth 绑定")
    if error:
        return RedirectResponse(url=_oauth_error_url(error), status_code=302)
    service = _oauth_service()
    try:
        account = service.finish_authorization(db, provider, code=code, state=state)
    except service.MailOAuthError as exc:
        logger.warning("邮件 OAuth 回调失败 provider=%s code=%s", provider, exc.code)
        return RedirectResponse(url=_oauth_error_url(exc.code), status_code=302)
    return RedirectResponse(
        url=f"/mail?oauth_success=1&account_id={int(account.id)}", status_code=302
    )


@router.get("/providers", response_model=MailProviderCatalogOut)
def list_providers():
    from ..services.mail.provider.presets import provider_catalog

    items = [MailProviderPresetOut(**item) for item in provider_catalog()]
    secrets = _secrets_service()
    return MailProviderCatalogOut(
        items=items,
        sync_interval_choices=[0, 1, 5, 15],
        default_sync_interval_minutes=5,
        default_first_sync_days=90,
        secure_storage=secrets.detect(),
    )


def _ai_status() -> dict:
    try:
        from ..services.mail_ai.llm import ai_status

        return ai_status()
    except Exception:  # noqa: BLE001 - AI 模块未就绪时设置页不能崩
        return {"configured": False, "model": "deepseek-flash", "reason": ""}


def _mail_settings_out(db: Session) -> MailSettingsOut:
    settings = _settings_service().get_mail_settings(db)
    preferences = _settings_service().get_draft_preferences(db)
    ai = _ai_status()
    return MailSettingsOut(
        sync_interval_minutes=int(settings.get("sync_interval_minutes", 5)),
        auto_sync_enabled=bool(settings.get("auto_sync_enabled", True)),
        first_sync_days=int(settings.get("first_sync_days", 90)),
        ai_classify_enabled=bool(settings.get("ai_classify_enabled", False)),
        ai_configured=bool(ai.get("configured")),
        draft_preferences=MailDraftPreferencesIn(**{**preferences}),
    )


@router.get("/settings", response_model=MailSettingsOut)
def read_settings(db: Session = Depends(get_db)):
    return _mail_settings_out(db)


@router.put("/settings", response_model=MailSettingsOut)
def write_settings(payload: MailSettingsUpdate, db: Session = Depends(get_db)):
    service = _settings_service()
    patch = payload.model_dump(exclude_none=True)
    preferences = patch.pop("draft_preferences", None)
    settings_changed = False
    if patch:
        service.save_mail_settings(db, patch)
        settings_changed = True
    if preferences is not None:
        service.save_draft_preferences(db, preferences)
    if settings_changed:
        # 保存后唤醒后台线程按最新间隔重算等待时机；唤醒失败不影响设置保存。
        try:
            from ..services.mail.scheduler import wake_scheduler

            wake_scheduler()
        except Exception:  # noqa: BLE001
            logger.info("邮件调度唤醒失败（不影响设置保存）", exc_info=True)
    return _mail_settings_out(db)


def _assistant_scope_out(db: Session, data: dict) -> MailAssistantScopeOut:
    return MailAssistantScopeOut(
        enabled=bool(data.get("enabled", False)),
        scope=str(data.get("scope", "job")),  # type: ignore[arg-type]
        account_ids=[int(item) for item in data.get("account_ids", [])],
        thread_id=data.get("thread_id"),
    )


@router.get("/assistant-scope", response_model=MailAssistantScopeOut)
def read_assistant_scope(db: Session = Depends(get_db)):
    return _assistant_scope_out(db, _settings_service().get_assistant_scope(db))


@router.put("/assistant-scope", response_model=MailAssistantScopeOut)
def write_assistant_scope(payload: MailAssistantScopeUpdate, db: Session = Depends(get_db)):
    service = _settings_service()
    if payload.account_ids:
        from ..services.mail import queries as mail_queries

        rows = mail_queries.accounts_by_ids(
            db, dataset_scope.current_dataset_id(), payload.account_ids
        )
        if len(rows) != len(payload.account_ids):
            raise HTTPException(status_code=400, detail="读取范围里有不存在的邮箱账户")
    data = service.save_assistant_scope(db, payload.model_dump())
    return _assistant_scope_out(db, data)


def _status_for(code: str) -> int:
    return {
        "duplicate": 409,
        "auth_failed": 400,
        "config": 400,
        "secure_storage_unavailable": 409,
        "network": 502,
        "timeout": 504,
    }.get(code, 400)
