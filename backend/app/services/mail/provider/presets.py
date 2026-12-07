# SPDX-License-Identifier: Apache-2.0
"""内置邮箱预设：主机 / 端口 / 加密方式 / 文件夹角色识别。

QQ 与 163 的 IMAP/SMTP 主机端口按各服务商现行文档写死；Gmail/Outlook 的 OAuth
端点见 `oauth.py`。用户自填的普通 IMAP 只覆盖主机端口，加密方式只接受
ssl/starttls/none 三档。
"""

from __future__ import annotations

import os
from dataclasses import dataclass

from ....models.mail_account import (
    MAIL_AUTH_OAUTH2,
    MAIL_AUTH_PASSWORD,
    MAIL_FOLDER_ARCHIVE,
    MAIL_FOLDER_CUSTOM,
    MAIL_FOLDER_DRAFTS,
    MAIL_FOLDER_INBOX,
    MAIL_FOLDER_SENT,
    MAIL_FOLDER_SPAM,
    MAIL_FOLDER_TRASH,
    MAIL_PROVIDER_163,
    MAIL_PROVIDER_GMAIL,
    MAIL_PROVIDER_IMAP,
    MAIL_PROVIDER_OUTLOOK,
    MAIL_PROVIDER_QQ,
)

#: 支持 OAuth2 的 Provider（仍然走 IMAP/SMTP，不引入 HTTP 邮件 API）。
OAUTH_CAPABLE_PROVIDERS: frozenset[str] = frozenset({MAIL_PROVIDER_GMAIL, MAIL_PROVIDER_OUTLOOK})

#: 普通 IMAP 是用户自填主机，无法内置预设。
IMAP_DEFAULT_SECURITY = "ssl"
DEFAULT_TIMEOUT_SECONDS = 30.0
_MAX_TIMEOUT_SECONDS = 120.0


@dataclass(frozen=True)
class ProviderPreset:
    provider: str
    auth_types: tuple[str, ...]
    imap_host: str
    imap_port: int
    imap_security: str
    smtp_host: str
    smtp_port: int
    smtp_security: str
    supports_oauth: bool = False


@dataclass(frozen=True)
class ServerSettings:
    """解析后的连接参数（Provider 构造用；不含任何凭据）。"""

    email_address: str
    imap_host: str
    imap_port: int
    imap_security: str
    smtp_host: str
    smtp_port: int
    smtp_security: str


_PRESETS: dict[str, ProviderPreset] = {
    MAIL_PROVIDER_QQ: ProviderPreset(
        provider=MAIL_PROVIDER_QQ,
        auth_types=(MAIL_AUTH_PASSWORD,),
        imap_host="imap.qq.com",
        imap_port=993,
        imap_security="ssl",
        smtp_host="smtp.qq.com",
        smtp_port=465,
        smtp_security="ssl",
    ),
    MAIL_PROVIDER_163: ProviderPreset(
        provider=MAIL_PROVIDER_163,
        auth_types=(MAIL_AUTH_PASSWORD,),
        imap_host="imap.163.com",
        imap_port=993,
        imap_security="ssl",
        smtp_host="smtp.163.com",
        smtp_port=465,
        smtp_security="ssl",
    ),
    MAIL_PROVIDER_GMAIL: ProviderPreset(
        provider=MAIL_PROVIDER_GMAIL,
        auth_types=(MAIL_AUTH_OAUTH2,),
        imap_host="imap.gmail.com",
        imap_port=993,
        imap_security="ssl",
        smtp_host="smtp.gmail.com",
        smtp_port=465,
        smtp_security="ssl",
        supports_oauth=True,
    ),
    MAIL_PROVIDER_OUTLOOK: ProviderPreset(
        provider=MAIL_PROVIDER_OUTLOOK,
        auth_types=(MAIL_AUTH_OAUTH2,),
        imap_host="outlook.office365.com",
        imap_port=993,
        imap_security="ssl",
        # Microsoft 已停用 SMTP 基本认证；OAuth 走 587 + STARTTLS。
        smtp_host="smtp.office365.com",
        smtp_port=587,
        smtp_security="starttls",
        supports_oauth=True,
    ),
    MAIL_PROVIDER_IMAP: ProviderPreset(
        provider=MAIL_PROVIDER_IMAP,
        auth_types=(MAIL_AUTH_PASSWORD,),
        imap_host="",
        imap_port=993,
        imap_security="ssl",
        smtp_host="",
        smtp_port=465,
        smtp_security="ssl",
    ),
}

_SECURITY_CHOICES = frozenset({"ssl", "starttls", "none"})


def get_preset(provider: str) -> ProviderPreset:
    """按 Provider 键取内置预设；未知键回落普通 IMAP（用户自填主机）。"""
    return _PRESETS.get(provider, _PRESETS[MAIL_PROVIDER_IMAP])


def provider_catalog() -> list[dict]:
    """Provider 目录（API `GET /providers` 直接返回；不含任何密钥）。"""
    items: list[dict] = []
    for preset in _PRESETS.values():
        items.append(
            {
                "provider": preset.provider,
                "auth_types": list(preset.auth_types),
                "imap_host": preset.imap_host,
                "imap_port": preset.imap_port,
                "imap_security": preset.imap_security,
                "smtp_host": preset.smtp_host,
                "smtp_port": preset.smtp_port,
                "smtp_security": preset.smtp_security,
                "supports_oauth": preset.supports_oauth,
            }
        )
    return items


def connection_timeout() -> float:
    """连接/读超时（秒）：优先 settings.mail_network_timeout_seconds，其次环境变量，默认 30。"""
    try:
        from ....config import get_settings

        configured = float(get_settings().mail_network_timeout_seconds)
        if configured > 0:
            return min(configured, _MAX_TIMEOUT_SECONDS)
    except Exception:  # noqa: BLE001 - 配置不可用时退回环境变量/默认值
        pass
    raw = os.environ.get("MAIL_CONNECT_TIMEOUT_SECONDS", "")
    try:
        value = float(raw)
    except (TypeError, ValueError):
        return DEFAULT_TIMEOUT_SECONDS
    if value <= 0:
        return DEFAULT_TIMEOUT_SECONDS
    return min(value, _MAX_TIMEOUT_SECONDS)


def resolve_connection_settings(provider: str, settings: dict | None) -> dict:
    """合并内置预设与用户填写，返回 imap/smtp 六项配置。

    普通 IMAP 必须有用户主机；QQ/163/Gmail/Outlook 的内置主机可被覆盖（企业
    自建域不常见，但允许用户改端口不影响既有行为）。
    """
    preset = get_preset(provider)
    raw = dict(settings or {})
    imap_host = str(raw.get("imap_host") or preset.imap_host).strip()
    smtp_host = str(raw.get("smtp_host") or preset.smtp_host).strip()
    imap_security = _security(raw.get("imap_security"), preset.imap_security)
    smtp_security = _security(raw.get("smtp_security"), preset.smtp_security)
    return {
        "imap_host": imap_host,
        "imap_port": _port(raw.get("imap_port"), preset.imap_port),
        "imap_security": imap_security,
        "smtp_host": smtp_host,
        "smtp_port": _port(raw.get("smtp_port"), preset.smtp_port),
        "smtp_security": smtp_security,
    }


def _security(value: object, fallback: str) -> str:
    text = str(value or "").strip().lower()
    return text if text in _SECURITY_CHOICES else fallback


def _port(value: object, fallback: int) -> int:
    try:
        port = int(value)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return fallback
    return port if 1 <= port <= 65535 else fallback


# 文件夹角色识别：内置预设的服务器用英文/中文名，用户自建用常见变体。
_ROLE_RULES: tuple[tuple[str, tuple[str, ...]], ...] = (
    (
        MAIL_FOLDER_INBOX,
        ("inbox", "收件箱", "收信"),
    ),
    (
        MAIL_FOLDER_SENT,
        (
            "sent",
            "sent items",
            "sent mail",
            "sent messages",
            "[gmail]/sent mail",
            "已发送",
            "已发送邮件",
            "已发送文件夹",
        ),
    ),
    (
        MAIL_FOLDER_DRAFTS,
        ("drafts", "draft", "[gmail]/drafts", "草稿", "草稿箱"),
    ),
    (
        MAIL_FOLDER_ARCHIVE,
        ("archive", "archives", "[gmail]/archive", "归档", "归档邮件"),
    ),
    (
        MAIL_FOLDER_SPAM,
        ("junk", "junk email", "spam", "[gmail]/spam", "垃圾邮件", "垃圾箱"),
    ),
    (
        MAIL_FOLDER_TRASH,
        (
            "trash",
            "deleted",
            "deleted items",
            "deleted messages",
            "[gmail]/trash",
            "已删除",
            "已删除邮件",
            "回收站",
        ),
    ),
)
#: Gmail 的 "All Mail" 与整个收件箱 + 已发送重复；映射成 archive 会让同一封邮件
#: 在两个文件夹各插一行（统一视图出现重复条目）。刻意保持 custom、不参与同步。
_ROLE_EXCLUDED_NAMES: frozenset[str] = frozenset({"[gmail]/all mail", "all mail", "所有邮件"})


def folder_role_from_name(name: str, *, provider: str = "") -> str:
    """从远端文件夹名推断角色；未知文件夹一律 custom（只登记、不参与同步）。"""
    _ = provider
    raw = (name or "").strip()
    lowered = raw.casefold()
    if lowered in _ROLE_EXCLUDED_NAMES:
        return MAIL_FOLDER_CUSTOM
    # "[Gmail]/Sent Mail" 这类带命名空间的名称按最后一段比对。
    tail = lowered.rsplit("/", 1)[-1].strip()
    for role, aliases in _ROLE_RULES:
        if lowered in aliases or tail in aliases:
            return role
    return MAIL_FOLDER_CUSTOM


__all__ = [
    "IMAP_DEFAULT_SECURITY",
    "OAUTH_CAPABLE_PROVIDERS",
    "ProviderPreset",
    "ServerSettings",
    "connection_timeout",
    "folder_role_from_name",
    "get_preset",
    "provider_catalog",
    "resolve_connection_settings",
]
