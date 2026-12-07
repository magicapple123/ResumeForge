# SPDX-License-Identifier: Apache-2.0
"""SMTP 发送能力（作为 `ImapSmtpProvider` 的 mixin）。

与 IMAP 共用同一份凭据：授权码走 `smtp.login`，OAuth2 走 `AUTH XOAUTH2`。
发件正文/附件由 `services/mail/outgoing.build_raw` 构造——与 APPEND 的字节同源。
"""

from __future__ import annotations

import logging
import smtplib
import ssl
from email import message_from_bytes

from ....models.mail_account import MAIL_AUTH_OAUTH2
from .base import MailCredentialSecret, MailProviderError, OutgoingMessage, SendReceipt
from .imap_errors import map_imap_error
from .presets import ServerSettings

logger = logging.getLogger(__name__)


class SmtpClientMixin:
    """SMTP 能力集合（由 ImapSmtpProvider 继承）。"""

    # 由宿主 `ImapSmtpProvider.__init__` 赋值。这里只声明类型、不写空实现：
    # 空实现会遮蔽宿主的真实值（静默返回 None 比 AttributeError 难查）。
    server: ServerSettings
    credential: MailCredentialSecret
    timeout: float = 30.0
    _smtp: smtplib.SMTP | None = None

    def _ensure_smtp(self) -> smtplib.SMTP:
        if self._smtp is not None:
            return self._smtp
        smtp: smtplib.SMTP | None = None
        try:
            if self.server.smtp_security == "ssl":
                smtp = smtplib.SMTP_SSL(
                    self.server.smtp_host,
                    self.server.smtp_port,
                    timeout=self.timeout,
                    context=ssl.create_default_context(),
                )
            else:
                smtp = smtplib.SMTP(
                    self.server.smtp_host, self.server.smtp_port, timeout=self.timeout
                )
                if self.server.smtp_security == "starttls":
                    smtp.starttls(context=ssl.create_default_context())
            smtp.ehlo()
            if self.credential.auth_type == MAIL_AUTH_OAUTH2:
                token = self.credential.access_token
                if not token:
                    raise MailProviderError(
                        "OAuth 访问令牌缺失，请重新授权该邮箱", retryable=False, code="config"
                    )
                auth_string = f"user={self.server.email_address}\x01auth=Bearer {token}\x01\x01"
                try:
                    smtp.auth("XOAUTH2", lambda _challenge=None: auth_string)
                except smtplib.SMTPAuthenticationError as exc:
                    raise MailProviderError(
                        "发件认证失败，请重新授权该邮箱", retryable=False, code="auth_failed"
                    ) from exc
            else:
                if not self.credential.password:
                    raise MailProviderError(
                        "缺少邮箱授权码，无法发信", retryable=False, code="config"
                    )
                smtp.login(self.server.email_address, self.credential.password)
            self._smtp = smtp
            return smtp
        except MailProviderError:
            self._smtp = None
            self._close_smtp_connection(smtp)
            raise
        except (smtplib.SMTPException, OSError) as exc:
            self._smtp = None
            self._close_smtp_connection(smtp)
            raise map_imap_error(exc, "smtp_connect") from exc

    def _probe_smtp(self) -> tuple[bool, str, str]:
        try:
            self._ensure_smtp()
        except MailProviderError as exc:
            return False, exc.message, exc.code
        finally:
            self._close_smtp()
        return True, "", ""

    def send(self, message: OutgoingMessage) -> SendReceipt:
        # 延迟导入：outgoing 模块反向依赖 provider.base，顶层导入会形成包级循环。
        from ..outgoing import build_raw

        raw, message_id = build_raw(message)
        recipients = [
            item.address
            for item in (*message.to, *message.cc, *message.bcc)
            if item and item.address
        ]
        if not recipients:
            raise MailProviderError("缺少收件人地址", retryable=False, code="config")
        smtp = self._ensure_smtp()
        try:
            email_message = message_from_bytes(raw)
            refused = smtp.send_message(
                email_message, from_addr=message.from_address, to_addrs=recipients
            )
        except smtplib.SMTPRecipientsRefused as exc:
            raise MailProviderError(
                "收件人地址被服务器拒绝，请检查后重试", retryable=False, code="recipients_refused"
            ) from exc
        except (smtplib.SMTPException, OSError) as exc:
            raise map_imap_error(exc, "smtp_send") from exc
        finally:
            self._close_smtp()
        refused_map = refused or {}
        refused_addresses = tuple(sorted(str(key) for key in refused_map))
        accepted = tuple(address for address in recipients if address not in refused_map)
        return SendReceipt(
            message_id=message_id,
            accepted=accepted,
            refused=refused_addresses,
            detail="" if not refused_addresses else "部分收件人被服务器拒绝",
        )

    def _close_smtp(self) -> None:
        smtp, self._smtp = self._smtp, None
        self._close_smtp_connection(smtp)

    @staticmethod
    def _close_smtp_connection(smtp: smtplib.SMTP | None) -> None:
        if smtp is None:
            return
        try:
            try:
                smtp.quit()
            except (smtplib.SMTPException, OSError):
                smtp.close()
        except Exception:  # noqa: BLE001 - 关闭失败不影响结果
            pass


__all__ = ["SmtpClientMixin"]
