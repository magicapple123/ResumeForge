# SPDX-License-Identifier: Apache-2.0
"""标准库实现：IMAP 收信 + SMTP 发信（QQ / 163 / 通用 IMAP / Gmail / Outlook）。

本模块只是**门面**：连接/认证/取信在 `imap_client.ImapClientMixin`，发信在
`smtp_client.SmtpClientMixin`，解析在 `imap_parse` / `imap_message`。这样每个
文件都留在项目 500 行预算内，也便于对单独一层写离线用例。

设计要点（契约第 2 节）：不新增依赖（imaplib/smtplib）、同步阻塞由调用方放线程池、
超时显式、读取一律 BODY.PEEK、异常统一 `MailProviderError`。
"""

from __future__ import annotations

from .base import (
    MAIL_FLAG_DRAFT,
    MAIL_FLAG_FLAGGED,
    MAIL_FLAG_SEEN,
    MailCredentialSecret,
    MailProvider,
    ProviderProbe,
)
from .imap_client import ImapClientMixin
from .presets import ServerSettings
from .smtp_client import SmtpClientMixin


class ImapSmtpProvider(ImapClientMixin, SmtpClientMixin, MailProvider):
    """一个账户的连接会话对象（**非线程安全**：每个同步批次单独构建、用完关闭）。"""

    def __init__(
        self,
        server: ServerSettings,
        credential: MailCredentialSecret,
        *,
        provider_name: str = "",
        timeout: float = 30.0,
    ) -> None:
        self.server = server
        self.credential = credential
        self.provider_name = provider_name or "imap"
        self.timeout = max(1.0, float(timeout))
        self.updated_credential: MailCredentialSecret | None = None
        self._imap = None
        self._smtp = None

    def test_connection(self) -> ProviderProbe:
        try:
            folders = self.list_folders()
        except Exception as exc:  # noqa: BLE001 - 探测不能抛协议异常给 API
            from .base import MailProviderError

            if isinstance(exc, MailProviderError):
                return ProviderProbe(ok=False, error=exc.message, code=exc.code)
            return ProviderProbe(ok=False, error="连接邮箱失败，请检查网络", code="network")
        capabilities = {
            "imap": True,
            "append": True,
            "oauth": self.credential.auth_type == "oauth2",
            "provider": self.provider_name,
        }
        smtp_ok, smtp_error, smtp_code = self._probe_smtp()
        capabilities["smtp"] = smtp_ok
        if not smtp_ok:
            return ProviderProbe(
                ok=False,
                error=smtp_error,
                code=smtp_code,
                folders=folders,
                capabilities=capabilities,
            )
        return ProviderProbe(ok=True, folders=folders, capabilities=capabilities)

    def close(self) -> None:
        self._close_smtp()
        conn, self._imap = self._imap, None
        self._close_imap_connection(conn)


__all__ = [
    "MAIL_FLAG_DRAFT",
    "MAIL_FLAG_FLAGGED",
    "MAIL_FLAG_SEEN",
    "ImapSmtpProvider",
]
