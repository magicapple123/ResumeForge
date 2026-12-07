# SPDX-License-Identifier: Apache-2.0
"""邮箱授权凭据的跨平台安全存储。

平台分层：

- **Windows**：复用 `services/api_key_crypto` 的 DPAPI（`dpapi:v1:` 前缀）。
  DPAPI 密文只能被当前用户 + 当前机器解开，落库无可用的明文。
- **macOS**：调用系统 `security` 命令写 Keychain（generic-password），库里只留 ref。
- **Linux**：调用 `secret-tool`（libsecret / Secret Service），库里只留 ref。
- **都没有**：`detect()` 返回不可用。此时**阻止持久化**——除非调用方明确
  `remember=False`（session_only，仅进程内存、重启即失效），否则抛
  `MailSecretUnavailable(code="secure_storage_unavailable")`。绝不把明文写进
  数据库当兜底（那是"看起来保存成功、实际更不安全"）。

CLI 通过可注入的 `runner` 执行，方便非本平台分支离线单测；Windows 分支在
Windows 上真实跑 DPAPI 往返。
"""

from __future__ import annotations

import contextlib
import shutil
import subprocess
import sys
import threading
from collections.abc import Callable, Sequence

from ...models.mail_account import (
    MAIL_STORAGE_DPAPI,
    MAIL_STORAGE_KEYCHAIN,
    MAIL_STORAGE_SECRET_SERVICE,
    MAIL_STORAGE_SESSION,
)
from ..api_key_crypto import ApiKeyEncryptionError, decrypt_key, encrypt_key

SERVICE_NAME = "ResumeForge.mail"
DEFAULT_LABEL = "ResumeForge 邮箱授权"
_CLI_TIMEOUT_SECONDS = 15

#: (argv, stdin) -> stdout。失败可以抛异常，也可以返回空串。
Runner = Callable[[Sequence[str], str | None], str]
Which = Callable[[str], str | None]


class MailSecretUnavailable(Exception):
    """当前平台没有可用的安全存储（或凭据无法解密）。"""

    def __init__(self, message: str, *, code: str = "secure_storage_unavailable"):
        super().__init__(message)
        self.message = message
        self.code = code


class MailSecretError(Exception):
    """安全存储命令执行失败（与"不可用"区分：可用但这次操作失败）。"""

    def __init__(self, message: str, *, code: str = "secure_storage_error"):
        super().__init__(message)
        self.message = message
        self.code = code


def _run_cli(argv: Sequence[str], stdin: str | None) -> str:
    """执行系统安全存储命令；stdin 用于 secret-tool 写值。"""
    try:
        completed = subprocess.run(  # noqa: S603 - argv 是本模块常量 + 安全化 ref
            list(argv),
            input=stdin,
            capture_output=True,
            text=True,
            timeout=_CLI_TIMEOUT_SECONDS,
            check=False,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        raise MailSecretError("系统安全存储命令无法执行") from exc
    if completed.returncode != 0:
        raise MailSecretError("系统安全存储命令执行失败")
    return (completed.stdout or "").strip()


class SecretStore:
    """一个平台/后端的凭据存储实例（平台与 CLI 可注入，便于离线单测）。"""

    def __init__(
        self,
        *,
        platform: str | None = None,
        runner: Runner | None = None,
        which: Which | None = None,
    ) -> None:
        self.platform = platform if platform is not None else sys.platform
        self._runner = runner or _run_cli
        self._which = which or shutil.which
        self._memory: dict[str, str] = {}
        self._lock = threading.Lock()

    # ===== 平台探测 =====

    def detect(self) -> dict:
        """返回 {available, storage, reason}；不写任何东西。"""
        if self.platform == "win32":
            return {"available": True, "storage": MAIL_STORAGE_DPAPI, "reason": ""}
        if self.platform == "darwin":
            if self._which("security"):
                return {"available": True, "storage": MAIL_STORAGE_KEYCHAIN, "reason": ""}
            return {
                "available": False,
                "storage": MAIL_STORAGE_SESSION,
                "reason": "系统钥匙串命令（security）不可用，无法安全保存邮箱授权",
            }
        if self.platform.startswith("linux"):
            if self._which("secret-tool"):
                return {"available": True, "storage": MAIL_STORAGE_SECRET_SERVICE, "reason": ""}
            return {
                "available": False,
                "storage": MAIL_STORAGE_SESSION,
                "reason": "未安装 secret-tool（libsecret），无法安全保存邮箱授权",
            }
        return {
            "available": False,
            "storage": MAIL_STORAGE_SESSION,
            "reason": "当前平台没有可用的系统安全存储，无法安全保存邮箱授权",
        }

    # ===== session_only =====

    @staticmethod
    def memory_key(dataset_key: str, account_id: int, kind: str) -> str:
        return f"{dataset_key}:{int(account_id)}:{kind}"

    def remember_in_session(
        self, dataset_key: str, account_id: int, plaintext: str, *, kind: str = "secret"
    ) -> None:
        with self._lock:
            self._memory[self.memory_key(dataset_key, account_id, kind)] = plaintext

    def forget_session(self, dataset_key: str, account_id: int, *, kind: str = "secret") -> None:
        with self._lock:
            self._memory.pop(self.memory_key(dataset_key, account_id, kind), None)

    # ===== 读写 =====

    def save(
        self,
        dataset_key: str,
        account_id: int,
        plaintext: str,
        *,
        storage: str | None = None,
        kind: str = "secret",
    ) -> tuple[str, str, str]:
        """保存一份秘密，返回 (storage, ref, ciphertext)。

        - dpapi：密文进数据库列（ciphertext），ref 只作标识；
        - keychain / secret_service：引用进数据库列（ref），明文不进库；
        - session_only：只在内存。
        """
        if not plaintext:
            return (MAIL_STORAGE_SESSION, "", "")
        info = self.detect()
        target = storage or info["storage"]
        ref = self._ref(dataset_key, account_id, kind)
        if target == MAIL_STORAGE_SESSION:
            self.remember_in_session(dataset_key, account_id, plaintext, kind=kind)
            return (MAIL_STORAGE_SESSION, ref, "")
        if not info["available"]:
            raise MailSecretUnavailable(info["reason"] or "当前平台没有可用的安全存储")
        if target == MAIL_STORAGE_DPAPI:
            if self.platform != "win32":
                raise MailSecretUnavailable("当前平台不支持 Windows DPAPI")
            try:
                ciphertext = encrypt_key(plaintext)
            except ApiKeyEncryptionError as exc:
                raise MailSecretError(str(exc)) from exc
            return (MAIL_STORAGE_DPAPI, ref, ciphertext)
        if target == MAIL_STORAGE_KEYCHAIN:
            if self.platform != "darwin":
                raise MailSecretUnavailable("当前平台不支持系统钥匙串")
            self._runner(
                [
                    "security",
                    "add-generic-password",
                    "-U",
                    "-s",
                    SERVICE_NAME,
                    "-a",
                    ref,
                    "-w",
                    plaintext,
                ],
                None,
            )
            return (MAIL_STORAGE_KEYCHAIN, ref, "")
        if target == MAIL_STORAGE_SECRET_SERVICE:
            if not self.platform.startswith("linux"):
                raise MailSecretUnavailable("当前平台不支持 Secret Service")
            self._runner(
                [
                    "secret-tool",
                    "store",
                    "--label",
                    DEFAULT_LABEL,
                    "service",
                    SERVICE_NAME,
                    "account",
                    ref,
                ],
                plaintext,
            )
            return (MAIL_STORAGE_SECRET_SERVICE, ref, "")
        raise MailSecretUnavailable("不支持的安全存储类型")

    def load(self, account_id: int, credential_row, *, kind: str = "secret") -> str:
        """按凭据行读取一份秘密。行里没有该秘密时返回空串；存储不可用/解密失败抛错。"""
        storage = getattr(credential_row, "storage", MAIL_STORAGE_SESSION)
        dataset_key = getattr(credential_row, "dataset_key", "main")
        if storage == MAIL_STORAGE_SESSION:
            with self._lock:
                return self._memory.get(self.memory_key(dataset_key, int(account_id), kind), "")
        if storage == MAIL_STORAGE_DPAPI:
            ciphertext = (
                getattr(credential_row, "secret_ciphertext", "")
                if kind == "secret"
                else getattr(credential_row, "access_token_ciphertext", "")
            )
            if not ciphertext:
                return ""
            if self.platform != "win32":
                raise MailSecretUnavailable("当前平台无法解密 Windows DPAPI 保护的邮箱授权")
            value = decrypt_key(ciphertext)
            if not value:
                raise MailSecretUnavailable(
                    "邮箱授权无法解密（可能来自其他机器或用户），请重新授权",
                    code="secret_unreadable",
                )
            return value
        ref = self._row_ref(credential_row, kind)
        if not ref:
            return ""
        if storage == MAIL_STORAGE_KEYCHAIN:
            if self.platform != "darwin":
                raise MailSecretUnavailable("当前平台无法读取系统钥匙串")
            try:
                return self._runner(
                    [
                        "security",
                        "find-generic-password",
                        "-s",
                        SERVICE_NAME,
                        "-a",
                        ref,
                        "-w",
                    ],
                    None,
                )
            except MailSecretError:
                return ""
        if storage == MAIL_STORAGE_SECRET_SERVICE:
            if not self.platform.startswith("linux"):
                raise MailSecretUnavailable("当前平台无法读取 Secret Service")
            try:
                return self._runner(
                    ["secret-tool", "lookup", "service", SERVICE_NAME, "account", ref], None
                )
            except MailSecretError:
                return ""
        raise MailSecretUnavailable("不支持的安全存储类型")

    def delete(self, credential_row) -> None:
        """删除该行的两份秘密（secret 与 access）；失败不抛（清理是 best-effort）。"""
        storage = getattr(credential_row, "storage", MAIL_STORAGE_SESSION)
        dataset_key = getattr(credential_row, "dataset_key", "main")
        account_id = int(getattr(credential_row, "account_id", 0) or 0)
        if storage == MAIL_STORAGE_SESSION:
            for kind in ("secret", "access"):
                self.forget_session(dataset_key, account_id, kind=kind)
            return
        if storage == MAIL_STORAGE_DPAPI:
            return  # 密文随 mail_credential 行删除，无需额外清理
        for kind in ("secret", "access"):
            ref = self._row_ref(credential_row, kind)
            if not ref:
                continue
            with contextlib.suppress(MailSecretError):
                if storage == MAIL_STORAGE_KEYCHAIN:
                    self._runner(
                        ["security", "delete-generic-password", "-s", SERVICE_NAME, "-a", ref],
                        None,
                    )
                elif storage == MAIL_STORAGE_SECRET_SERVICE:
                    self._runner(
                        ["secret-tool", "clear", "service", SERVICE_NAME, "account", ref], None
                    )

    def _ref(self, dataset_key: str, account_id: int, kind: str) -> str:
        suffix = "" if kind == "secret" else f".{kind}"
        return f"{dataset_key}.{int(account_id)}{suffix}"

    def _row_ref(self, credential_row, kind: str) -> str:
        stored = (
            getattr(credential_row, "secret_ref", "")
            if kind == "secret"
            else getattr(credential_row, "access_token_ref", "")
        )
        if stored:
            return stored
        account_id = int(getattr(credential_row, "account_id", 0) or 0)
        if account_id <= 0:
            return ""
        return self._ref(getattr(credential_row, "dataset_key", "main"), account_id, kind)


_DEFAULT_STORE: SecretStore | None = None
_DEFAULT_LOCK = threading.Lock()


def _default_store() -> SecretStore:
    global _DEFAULT_STORE
    with _DEFAULT_LOCK:
        if _DEFAULT_STORE is None:
            _DEFAULT_STORE = SecretStore()
        return _DEFAULT_STORE


def reset_default_store(store: SecretStore | None = None) -> None:
    """替换/清空默认存储实例（测试用；生产只初始化一次）。"""
    global _DEFAULT_STORE
    with _DEFAULT_LOCK:
        _DEFAULT_STORE = store


def detect(store: SecretStore | None = None) -> dict:
    return (store or _default_store()).detect()


def save_secret(
    dataset_key: str,
    account_id: int,
    plaintext: str,
    *,
    storage: str | None = None,
    remember: bool = True,
    kind: str = "secret",
    store: SecretStore | None = None,
) -> tuple[str, str, str]:
    """保存一份秘密：remember=False 时只进本次会话内存（session_only）。"""
    target_store = store or _default_store()
    if not remember:
        target_store.remember_in_session(dataset_key, account_id, plaintext, kind=kind)
        return (MAIL_STORAGE_SESSION, "", "")
    info = target_store.detect()
    if not info["available"]:
        raise MailSecretUnavailable(info["reason"] or "当前平台没有可用的安全存储")
    chosen = storage or info["storage"]
    if chosen == MAIL_STORAGE_SESSION:
        raise MailSecretUnavailable("保存到本机会话需要显式选择「仅本次会话」")
    return target_store.save(dataset_key, account_id, plaintext, storage=chosen, kind=kind)


def load_secret(
    account_id: int,
    credential_row,
    *,
    kind: str = "secret",
    store: SecretStore | None = None,
) -> str:
    return (store or _default_store()).load(account_id, credential_row, kind=kind)


def delete_secret(credential_row, *, store: SecretStore | None = None) -> None:
    with contextlib.suppress(MailSecretUnavailable):
        (store or _default_store()).delete(credential_row)


# ===== 数据库行便捷读写（凭据行字段的落点只有这一处）=====


def save_credential_secret(
    credential_row, plaintext: str, *, remember: bool = True, store: SecretStore | None = None
) -> None:
    """把长期秘密写进凭据行（刷新令牌 / 授权码）；不 commit。"""
    if not plaintext:
        credential_row.storage = MAIL_STORAGE_SESSION
        credential_row.secret_ref = ""
        credential_row.secret_ciphertext = ""
        return
    storage, ref, ciphertext = save_secret(
        credential_row.dataset_key,
        credential_row.account_id,
        plaintext,
        remember=remember,
        kind="secret",
        store=store,
    )
    credential_row.storage = storage
    credential_row.secret_ref = ref
    credential_row.secret_ciphertext = ciphertext
    credential_row.refresh_error = ""


def save_credential_access_token(
    credential_row, token: str, *, store: SecretStore | None = None
) -> None:
    """把 OAuth 短期访问令牌写进凭据行（同一种安全存储，不 commit）。"""
    if not token:
        credential_row.access_token_ref = ""
        credential_row.access_token_ciphertext = ""
        return
    if credential_row.storage == MAIL_STORAGE_SESSION:
        # 本次会话专用的账户：访问令牌也只进内存，重启即失效。
        (store or _default_store()).remember_in_session(
            credential_row.dataset_key, credential_row.account_id, token, kind="access"
        )
        credential_row.access_token_ref = ""
        credential_row.access_token_ciphertext = ""
        return
    _storage, ref, ciphertext = save_secret(
        credential_row.dataset_key,
        credential_row.account_id,
        token,
        storage=credential_row.storage or None,
        kind="access",
        store=store,
    )
    credential_row.access_token_ref = ref
    credential_row.access_token_ciphertext = ciphertext


def load_credential_secret(credential_row, *, store: SecretStore | None = None) -> str:
    if credential_row is None:
        return ""
    return load_secret(credential_row.account_id, credential_row, kind="secret", store=store)


def load_credential_access_token(credential_row, *, store: SecretStore | None = None) -> str:
    if credential_row is None:
        return ""
    return load_secret(credential_row.account_id, credential_row, kind="access", store=store)


def clear_credential(credential_row, *, store: SecretStore | None = None) -> None:
    """删除安全存储条目并清空行内引用（不 commit）。"""
    delete_secret(credential_row, store=store)
    credential_row.secret_ref = ""
    credential_row.secret_ciphertext = ""
    credential_row.access_token_ref = ""
    credential_row.access_token_ciphertext = ""
    credential_row.access_expires_at = None


__all__ = [
    "DEFAULT_LABEL",
    "SERVICE_NAME",
    "MailSecretError",
    "MailSecretUnavailable",
    "SecretStore",
    "clear_credential",
    "delete_secret",
    "detect",
    "load_credential_access_token",
    "load_credential_secret",
    "load_secret",
    "reset_default_store",
    "save_credential_access_token",
    "save_credential_secret",
    "save_secret",
]
