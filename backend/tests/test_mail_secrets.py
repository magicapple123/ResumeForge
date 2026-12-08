# SPDX-License-Identifier: Apache-2.0
"""跨平台安全存储：DPAPI/Keychain/Secret Service/session_only 与"绝不落明文"边界。"""

from __future__ import annotations

import sys
from types import SimpleNamespace

import pytest
from app.services.mail import secrets as secret_service
from app.services.mail.secrets import SecretStore


class _Runner:
    """记录命令并按需返回值的假 CLI。"""

    def __init__(self) -> None:
        self.calls: list[tuple[list[str], str | None]] = []
        self.store: dict[tuple[str, str], str] = {}
        self.fail = False

    def __call__(self, argv, stdin):
        self.calls.append((list(argv), stdin))
        if self.fail:
            raise secret_service.MailSecretError("命令失败")
        command = list(argv)
        if command[0] == "security":
            action = command[1]
            account = command[command.index("-a") + 1]
            if action == "add-generic-password":
                self.store[("security", account)] = command[command.index("-w") + 1]
                return ""
            if action == "find-generic-password":
                return self.store.get(("security", account), "")
            if action == "delete-generic-password":
                self.store.pop(("security", account), None)
                return ""
        if command[0] == "secret-tool":
            action = command[1]
            account = command[command.index("account") + 1]
            if action == "store":
                self.store[("secret-tool", account)] = stdin or ""
                return ""
            if action == "lookup":
                return self.store.get(("secret-tool", account), "")
            if action == "clear":
                self.store.pop(("secret-tool", account), None)
                return ""
        return ""


def _credential(**overrides) -> SimpleNamespace:
    data = {
        "dataset_key": "main",
        "account_id": 7,
        "storage": "session_only",
        "secret_ref": "",
        "secret_ciphertext": "",
        "access_token_ref": "",
        "access_token_ciphertext": "",
    }
    data.update(overrides)
    return SimpleNamespace(**data)


def test_detect_windows_uses_dpapi():
    store = SecretStore(platform="win32")
    info = store.detect()
    assert info["available"] is True
    assert info["storage"] == "dpapi"


def test_detect_macos_and_linux_require_cli():
    mac = SecretStore(platform="darwin", which=lambda name: "/usr/bin/security")
    assert mac.detect()["storage"] == "keychain"
    linux = SecretStore(platform="linux", which=lambda name: "/usr/bin/secret-tool")
    assert linux.detect()["storage"] == "secret_service"
    without = SecretStore(platform="linux", which=lambda name: None)
    info = without.detect()
    assert info["available"] is False
    assert "secret-tool" in info["reason"]


@pytest.mark.skipif(sys.platform != "win32", reason="DPAPI 只在 Windows 上可用")
def test_dpapi_roundtrip_real():
    store = SecretStore(platform="win32")
    storage, ref, ciphertext = store.save("main", 7, "auth-code-secret")
    assert storage == "dpapi"
    assert ciphertext and ciphertext.startswith("dpapi:v1:")
    row = _credential(storage="dpapi", secret_ref=ref, secret_ciphertext=ciphertext)
    assert store.load(7, row) == "auth-code-secret"


def test_keychain_store_load_delete_with_injected_runner():
    runner = _Runner()
    store = SecretStore(platform="darwin", runner=runner, which=lambda name: "/usr/bin/security")
    storage, ref, ciphertext = store.save("main", 7, "secret-value")
    assert (storage, ciphertext) == ("keychain", "")
    assert runner.store[("security", ref)] == "secret-value"
    row = _credential(storage="keychain", secret_ref=ref)
    assert store.load(7, row) == "secret-value"
    store.delete(row)
    assert ("security", ref) not in runner.store


def test_secret_service_store_load_with_injected_runner():
    runner = _Runner()
    store = SecretStore(platform="linux", runner=runner, which=lambda name: "/usr/bin/secret-tool")
    storage, ref, _ciphertext = store.save("main", 9, "oauth-refresh")
    assert storage == "secret_service"
    row = _credential(storage="secret_service", secret_ref=ref, account_id=9)
    assert store.load(9, row) == "oauth-refresh"


def test_session_only_never_persists_plaintext(monkeypatch):
    offline_store = SecretStore(platform="linux", which=lambda name: None)
    monkeypatch.setattr(secret_service, "_default_store", lambda: offline_store)
    with pytest.raises(secret_service.MailSecretUnavailable) as info:
        secret_service.save_secret("main", 3, "plain", remember=True)
    assert info.value.code == "secure_storage_unavailable"
    storage, ref, ciphertext = secret_service.save_secret("main", 3, "plain", remember=False)
    assert (storage, ref, ciphertext) == ("session_only", "", "")
    row = _credential(account_id=3)
    assert secret_service.load_secret(3, row) == "plain"
    secret_service.delete_secret(row)
    assert secret_service.load_secret(3, row) == ""


def test_row_helpers_fill_credential_fields():
    store = SecretStore(platform="linux", runner=_Runner(), which=lambda name: "ok")
    row = _credential()
    secret_service.save_credential_secret(row, "refresh-token", store=store)
    assert row.storage == "secret_service"
    assert row.secret_ref
    assert row.secret_ciphertext == ""
    assert secret_service.load_credential_secret(row, store=store) == "refresh-token"

    secret_service.save_credential_access_token(row, "access-token", store=store)
    assert row.access_token_ref
    assert secret_service.load_credential_access_token(row, store=store) == "access-token"

    secret_service.clear_credential(row, store=store)
    assert row.secret_ref == "" and row.access_token_ref == ""


def test_corrupt_dpapi_ciphertext_raises_unreadable():
    store = SecretStore(platform="win32")
    row = _credential(storage="dpapi", secret_ciphertext="dpapi:v1:!!!broken")
    with pytest.raises(secret_service.MailSecretUnavailable):
        store.load(7, row)
