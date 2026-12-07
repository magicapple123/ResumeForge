# SPDX-License-Identifier: Apache-2.0
"""账户生命周期：连接测试、安全保存、重复校验、重新授权、解绑、Provider 构建。"""

from __future__ import annotations

import pytest
from app.models.mail_account import MailAccount, MailCredential
from app.schemas.mail import MailAccountCreate, MailAccountTestIn
from app.services.mail import accounts
from app.services.mail import secrets as secret_service
from app.services.mail.provider.base import MailCredentialSecret, MailProviderError
from app.services.mail.secrets import SecretStore
from tests.test_mail_fakes import fake_provider


class _Runner:
    def __init__(self) -> None:
        self.store: dict[str, str] = {}

    def __call__(self, argv, stdin):
        command = list(argv)
        if command[0] == "secret-tool":
            action = command[1]
            account = command[command.index("account") + 1]
            if action == "store":
                self.store[account] = stdin or ""
                return ""
            if action == "lookup":
                return self.store.get(account, "")
            if action == "clear":
                self.store.pop(account, None)
                return ""
        return ""


@pytest.fixture()
def offline_store(monkeypatch) -> SecretStore:
    runner = _Runner()
    store = SecretStore(platform="linux", runner=runner, which=lambda name: "/usr/bin/secret-tool")
    monkeypatch.setattr(secret_service, "_default_store", lambda: store)
    return store


def _payload(**overrides) -> MailAccountCreate:
    data = {
        "provider": "imap",
        "email_address": "me@example.test",
        "password": "auth-code",
        "remember": True,
        "settings": {
            "imap_host": "imap.fake.example.test",
            "imap_port": 993,
            "imap_security": "ssl",
            "smtp_host": "smtp.fake.example.test",
            "smtp_port": 465,
            "smtp_security": "ssl",
        },
    }
    data.update(overrides)
    return MailAccountCreate(**data)


def test_test_connection_maps_provider_failure(monkeypatch):
    def _broken(_account, _credential):
        raise MailProviderError("认证失败", code="auth_failed")

    monkeypatch.setattr(accounts, "build_provider", _broken)
    probe = accounts.test_connection(
        MailAccountTestIn(
            provider="imap",
            email_address="me@example.test",
            password="bad",
            settings={"imap_host": "x.example.test", "smtp_host": "x.example.test"},
        )
    )
    assert probe.ok is False
    assert probe.code == "auth_failed"


def test_create_account_saves_secret_and_returns_active(monkeypatch, db_session, offline_store):
    monkeypatch.setattr(accounts, "build_provider", lambda *_args: fake_provider())
    account = accounts.create_account(db_session, _payload())
    assert account.id is not None
    assert account.status == "active"
    credential = db_session.query(MailCredential).filter_by(account_id=account.id).one()
    assert credential.storage == "secret_service"
    assert credential.secret_ref
    assert accounts.account_secret_available(db_session, account) is True
    assert accounts.secure_storage_info()["available"] is True


def test_create_duplicate_account_rejected(monkeypatch, db_session, offline_store):
    monkeypatch.setattr(accounts, "build_provider", lambda *_args: fake_provider())
    accounts.create_account(db_session, _payload())
    with pytest.raises(accounts.MailAccountError) as info:
        accounts.create_account(db_session, _payload())
    assert info.value.code == "duplicate"


def test_create_oauth_account_waits_for_authorization(db_session, offline_store):
    account = accounts.create_account(
        db_session,
        _payload(
            provider="gmail",
            email_address="oauth@example.test",
            auth_type="oauth2",
            password="",
        ),
    )
    assert account.auth_type == "oauth2"
    assert account.status == "reauth_required"
    assert db_session.query(MailCredential).count() == 0


def test_reauth_updates_secret_and_activates(monkeypatch, db_session, offline_store):
    monkeypatch.setattr(accounts, "build_provider", lambda *_args: fake_provider())
    account = accounts.create_account(db_session, _payload())
    account.status = "reauth_required"
    db_session.commit()
    updated = accounts.reauth_account(db_session, account, password="new-auth-code", remember=True)
    assert updated.status == "active"
    assert updated.auth_type == "password"
    credential = db_session.query(MailCredential).filter_by(account_id=account.id).one()
    stored = secret_service.load_credential_secret(credential, store=offline_store)
    assert stored == "new-auth-code"


def test_update_account_fields(db_session):
    account = MailAccount(
        dataset_key="main",
        provider="imap",
        email_address="me@example.test",
        status="active",
    )
    db_session.add(account)
    db_session.commit()
    updated = accounts.update_account(
        db_session,
        account,
        __import__("app.schemas.mail", fromlist=["MailAccountUpdate"]).MailAccountUpdate(
            label="工作邮箱", first_sync_days=30, status="disabled"
        ),
    )
    assert updated.label == "工作邮箱"
    assert updated.sync_options["first_sync_days"] == 30
    assert updated.status == "disabled"


def test_delete_account_clears_secret_and_rows(monkeypatch, db_session, offline_store):
    monkeypatch.setattr(accounts, "build_provider", lambda *_args: fake_provider())
    account = accounts.create_account(db_session, _payload())
    account_id = account.id
    assert accounts.delete_account(db_session, account_id) is True
    assert db_session.get(MailAccount, account_id) is None
    assert db_session.query(MailCredential).count() == 0
    assert not any(key.endswith(str(account_id)) for key in offline_store._runner.store)


def test_build_provider_for_account_loads_password_and_refreshes_oauth(db_session, offline_store):
    captured: list[MailCredentialSecret] = []

    def _fake_build(account, credential, **_kwargs):
        captured.append(credential)
        return fake_provider()

    from app.services.mail import accounts as accounts_module

    account = MailAccount(
        dataset_key="main",
        provider="imap",
        email_address="me@example.test",
        auth_type="password",
        status="active",
        settings={},
    )
    db_session.add(account)
    db_session.commit()
    db_session.refresh(account)
    credential = MailCredential(
        dataset_key="main",
        account_id=account.id,
        auth_type="password",
        storage="session_only",
    )
    secret_service.save_credential_secret(credential, "stored-password")
    db_session.add(credential)
    db_session.commit()

    original = accounts_module.build_provider
    accounts_module.build_provider = _fake_build
    try:
        accounts_module.build_provider_for_account(db_session, account)
    finally:
        accounts_module.build_provider = original
    assert captured and captured[0].password == "stored-password"


def test_save_oauth_tokens_activates_account(db_session, offline_store):
    account = MailAccount(
        dataset_key="main",
        provider="gmail",
        email_address="oauth@example.test",
        auth_type="oauth2",
        status="reauth_required",
        settings={},
    )
    db_session.add(account)
    db_session.commit()
    db_session.refresh(account)
    updated = accounts.save_oauth_tokens(
        db_session,
        account,
        refresh_token="refresh-1",
        access_token="access-1",
        expires_at=None,
    )
    assert updated.status == "active"
    assert updated.auth_type == "oauth2"
    credential = db_session.query(MailCredential).filter_by(account_id=account.id).one()
    assert secret_service.load_credential_secret(credential, store=offline_store) == "refresh-1"
    assert (
        secret_service.load_credential_access_token(credential, store=offline_store) == "access-1"
    )
