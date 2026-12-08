# SPDX-License-Identifier: Apache-2.0
"""Provider 预设 / IMAP 响应解析 / OAuth（全部离线，HTTP 用假客户端）。"""

from __future__ import annotations

import base64
import json
from datetime import UTC, datetime, timedelta

import pytest
from app.models.mail_account import MailAccount
from app.services.mail.provider import build_provider
from app.services.mail.provider.base import MailCredentialSecret, MailProviderError
from app.services.mail.provider.imap_parse import (
    decode_imap_utf7,
    format_search_date,
    parse_fetch_metadata,
    parse_list_line,
    parse_status_response,
    parse_uid_search,
    quote_mailbox,
    split_fetch_response,
)
from app.services.mail.provider.oauth import (
    OAUTH_PROVIDERS,
    MailOAuthError,
    build_authorize_url,
    email_from_id_token,
    exchange_code,
    pkce_pair,
    refresh_access_token,
    start_authorization,
)
from app.services.mail.provider.presets import (
    folder_role_from_name,
    get_preset,
    provider_catalog,
    resolve_connection_settings,
)


class _FakeResponse:
    def __init__(self, payload: dict, status_code: int = 200):
        self._payload = payload
        self.status_code = status_code

    def json(self):
        return self._payload


class _FakeHttpClient:
    def __init__(self, payload: dict, status_code: int = 200):
        self.payload = payload
        self.status_code = status_code
        self.calls: list[dict] = []

    def post(self, url, data=None, headers=None):
        self.calls.append({"url": url, "data": dict(data or {}), "headers": dict(headers or {})})
        return _FakeResponse(self.payload, self.status_code)


def _id_token(email: str) -> str:
    payload = base64.urlsafe_b64encode(json.dumps({"email": email}).encode()).decode().rstrip("=")
    return f"header.{payload}.signature"


def test_presets_have_correct_qq_and_163_hosts():
    qq = get_preset("qq")
    assert (qq.imap_host, qq.imap_port) == ("imap.qq.com", 993)
    assert (qq.smtp_host, qq.smtp_port) == ("smtp.qq.com", 465)
    mail163 = get_preset("163")
    assert (mail163.imap_host, mail163.imap_port) == ("imap.163.com", 993)
    assert (mail163.smtp_host, mail163.smtp_port) == ("smtp.163.com", 465)
    assert get_preset("gmail").supports_oauth
    assert get_preset("outlook").smtp_security == "starttls"


def test_provider_catalog_has_all_five_and_no_secrets():
    catalog = provider_catalog()
    assert {item["provider"] for item in catalog} == {"qq", "163", "imap", "gmail", "outlook"}
    assert "secret" not in json.dumps(catalog).casefold()


def test_resolve_connection_settings_merges_user_override():
    settings = resolve_connection_settings(
        "imap",
        {
            "imap_host": "mail.example.test",
            "imap_port": 1143,
            "imap_security": "starttls",
            "smtp_host": "smtp.example.test",
            "smtp_port": 1587,
            "smtp_security": "none",
        },
    )
    assert settings["imap_host"] == "mail.example.test"
    assert settings["imap_port"] == 1143
    assert settings["imap_security"] == "starttls"
    assert settings["smtp_security"] == "none"


def test_folder_role_detection():
    assert folder_role_from_name("INBOX") == "inbox"
    assert folder_role_from_name("[Gmail]/Sent Mail") == "sent"
    assert folder_role_from_name("已发送") == "sent"
    assert folder_role_from_name("Drafts") == "drafts"
    assert folder_role_from_name("Archive") == "archive"
    assert folder_role_from_name("Junk Email") == "spam"
    assert folder_role_from_name("已删除邮件") == "trash"
    assert folder_role_from_name("[Gmail]/All Mail") == "custom"
    assert folder_role_from_name("自定义文件夹") == "custom"


def test_imap_parse_response_helpers():
    flags, delimiter, name = parse_list_line(rb'(\HasNoChildren) "/" "INBOX"')
    assert flags == (r"\HasNoChildren",)
    assert delimiter == "/"
    assert name == "INBOX"
    assert parse_list_line(rb"(\HasNoChildren) NIL {5}") is None
    assert decode_imap_utf7("&XfJT0ZAB-") == "已发送"
    assert decode_imap_utf7("INBOX") == "INBOX"
    counts = parse_status_response(b'"INBOX" (MESSAGES 9 UNSEEN 2 UIDNEXT 30 UIDVALIDITY 1234)')
    assert counts["MESSAGES"] == 9
    assert counts["UIDVALIDITY"] == 1234
    metadata = parse_fetch_metadata(
        rb'1 (UID 42 FLAGS (\Seen \Flagged) INTERNALDATE "10-Jan-2024 12:00:00 +0800" RFC822.SIZE 1024)'
    )
    assert metadata["uid"] == 42
    assert metadata["size"] == 1024
    assert r"\Seen" in metadata["flags"]
    assert metadata["internal_date"] == datetime(2024, 1, 10, 4, 0, 0)
    assert format_search_date(datetime(2024, 1, 9)) == "09-Jan-2024"
    assert parse_uid_search([b"3 1 2 2"]) == [1, 2, 3]
    assert split_fetch_response([(b"1 (UID 1", b"body"), b")"]) == [(b"1 (UID 1", b"body")]
    assert quote_mailbox('a"b') == '"a\\"b"'


def test_pkce_pair_and_authorize_url(monkeypatch):
    monkeypatch.setenv("MAIL_GMAIL_CLIENT_ID", "client-id")
    monkeypatch.setenv("MAIL_GMAIL_CLIENT_SECRET", "client-secret")
    verifier, challenge = pkce_pair()
    assert len(verifier) >= 43 and challenge and "=" not in challenge
    url = build_authorize_url(
        "gmail", state="state-1", code_challenge=challenge, redirect_uri="http://127.0.0.1/cb"
    )
    assert url.startswith(OAUTH_PROVIDERS["gmail"]["authorize"])
    assert "code_challenge_method=S256" in url
    assert "access_type=offline" in url
    assert "client_secret" not in url


def test_start_authorization_requires_configured_client(monkeypatch):
    monkeypatch.delenv("MAIL_OUTLOOK_CLIENT_ID", raising=False)
    monkeypatch.delenv("MAIL_OUTLOOK_CLIENT_SECRET", raising=False)
    from app import config

    monkeypatch.setattr(config.get_settings(), "mail_outlook_client_id", "", raising=False)
    monkeypatch.setattr(config.get_settings(), "mail_outlook_client_secret", "", raising=False)
    with pytest.raises(MailOAuthError) as info:
        start_authorization("outlook", redirect_uri="http://127.0.0.1/cb")
    assert info.value.code == "oauth_not_configured"


def test_exchange_code_and_refresh_use_injected_http_client(monkeypatch):
    monkeypatch.setenv("MAIL_GMAIL_CLIENT_ID", "client-id")
    monkeypatch.setenv("MAIL_GMAIL_CLIENT_SECRET", "client-secret")
    client = _FakeHttpClient(
        {
            "access_token": "access-1",
            "refresh_token": "refresh-1",
            "expires_in": 3600,
            "id_token": _id_token("user@example.test"),
        }
    )
    tokens = exchange_code(
        "gmail",
        code="code-1",
        code_verifier="verifier",
        redirect_uri="http://127.0.0.1/cb",
        http_client=client,
    )
    assert tokens.access_token == "access-1"
    assert tokens.refresh_token == "refresh-1"
    assert tokens.email_address == "user@example.test"
    assert tokens.expires_at is not None
    sent = client.calls[0]["data"]
    assert sent["grant_type"] == "authorization_code"
    assert sent["code_verifier"] == "verifier"
    refreshed = refresh_access_token(
        "gmail",
        refresh_token="refresh-1",
        http_client=_FakeHttpClient({"access_token": "access-2"}),
    )
    assert refreshed.access_token == "access-2"
    assert refreshed.refresh_token == "refresh-1"


def test_oauth_error_does_not_leak_tokens(monkeypatch):
    monkeypatch.setenv("MAIL_GMAIL_CLIENT_ID", "client-id")
    monkeypatch.setenv("MAIL_GMAIL_CLIENT_SECRET", "client-secret")
    client = _FakeHttpClient({"error": "invalid_grant"}, status_code=400)
    with pytest.raises(MailOAuthError) as info:
        exchange_code(
            "gmail",
            code="secret-code",
            code_verifier="v",
            redirect_uri="http://127.0.0.1/cb",
            http_client=client,
        )
    assert info.value.code == "invalid_grant"
    assert "secret-code" not in str(info.value)


def test_email_from_id_token_safe_parse():
    assert email_from_id_token(_id_token("a@b.example")) == "a@b.example"
    assert email_from_id_token("not-a-jwt") == ""
    assert email_from_id_token("a.%%%%.c") == ""


def test_build_provider_imap_and_oauth_refresh(monkeypatch):
    account = MailAccount(
        provider="imap",
        email_address="me@example.test",
        settings={},
        auth_type="password",
    )
    provider = build_provider(account, MailCredentialSecret(password="code"))
    assert provider.provider_name == "imap"
    assert provider.server.imap_host == ""

    oauth_account = MailAccount(
        provider="gmail",
        email_address="me@gmail.example.test",
        settings={},
        auth_type="oauth2",
    )
    monkeypatch.setenv("MAIL_GMAIL_CLIENT_ID", "client-id")
    monkeypatch.setenv("MAIL_GMAIL_CLIENT_SECRET", "client-secret")
    expired = datetime.now(UTC) - timedelta(minutes=5)
    client = _FakeHttpClient({"access_token": "fresh", "expires_in": 3600})
    provider = build_provider(
        oauth_account,
        MailCredentialSecret(
            auth_type="oauth2",
            refresh_token="refresh-1",
            access_token="old",
            expires_at=expired,
            oauth_provider="gmail",
        ),
        http_client=client,
    )
    assert provider.credential.access_token == "fresh"
    assert provider.updated_credential is not None
    assert provider.updated_credential.access_token == "fresh"

    with pytest.raises(MailProviderError):
        build_provider(
            oauth_account,
            MailCredentialSecret(auth_type="oauth2", oauth_provider="gmail"),
            http_client=client,
        )


def test_plain_tcp_security_none_supported_for_local_test_servers():
    """本地 IMAP/SMTP 测试服务是明文 TCP：security=none 必须原样传到适配器。"""
    settings = resolve_connection_settings(
        "imap",
        {
            "imap_host": "127.0.0.1",
            "imap_port": 14300,
            "imap_security": "none",
            "smtp_host": "127.0.0.1",
            "smtp_port": 14600,
            "smtp_security": "none",
        },
    )
    assert settings["imap_security"] == "none"
    assert settings["smtp_security"] == "none"
    account = MailAccount(
        provider="imap",
        email_address="me@example.test",
        settings=settings,
        auth_type="password",
    )
    provider = build_provider(account, MailCredentialSecret(password="code"))
    assert provider.server.imap_security == "none"
    assert provider.server.smtp_security == "none"
    # 非法安全类型回落到预设的 ssl，而不是把用户输入原样塞给 imaplib
    fallback = resolve_connection_settings(
        "imap", {"imap_security": "ssl3", "smtp_security": "tls"}
    )
    assert fallback["imap_security"] == "ssl"
    assert fallback["smtp_security"] == "ssl"
