# SPDX-License-Identifier: Apache-2.0
"""邮箱账户、凭据与远端文件夹（求职邮件中心）。

三张表的分工：

- `mail_account` 只保存"连哪个邮箱、用什么协议、当前授权是否可用"的元数据。
  真正的授权码 / OAuth 刷新令牌**不在这张表里**：`mail_credential` 只存系统安全
  存储返回的引用或经系统密钥保护的密文（DPAPI / Keychain / Secret Service），
  平台没有安全存储时状态为 `session_only`，进程退出即丢弃。
- `mail_folder` 是每个远端文件夹的同步游标（UIDVALIDITY / UIDNEXT / 已见最大 UID）。
  UIDVALIDITY 变化等于服务器重建了 UID 空间，同步服务必须整夹重扫，不能拿旧 UID 续传。
- 全部表带 `dataset_key`：写入取 `runtime.dataset_scope.current_dataset_id()`，
  读取核对；备份导入或数据集切换带来的别的数据集的行不得串台。

访问令牌是**短期缓存**（`mail_credential.access_token` + `expires_at`），刷新失败
才把账户标成 `reauth_required`。不设置周期性强制重新登录：只有服务商撤销授权、
授权码失效或安全策略要求时才要求用户重新授权，并写清 `status_reason`。
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from ..database import Base
from .profile import utcnow

#: 支持的邮箱服务类型。接口与界面共用这些稳定键；显示名在前端语言包里。
MAIL_PROVIDER_QQ = "qq"
MAIL_PROVIDER_163 = "163"
MAIL_PROVIDER_IMAP = "imap"
MAIL_PROVIDER_GMAIL = "gmail"
MAIL_PROVIDER_OUTLOOK = "outlook"
MAIL_PROVIDERS: tuple[str, ...] = (
    MAIL_PROVIDER_QQ,
    MAIL_PROVIDER_163,
    MAIL_PROVIDER_IMAP,
    MAIL_PROVIDER_GMAIL,
    MAIL_PROVIDER_OUTLOOK,
)

#: 授权方式：授权码/密码（IMAP/SMTP 登录）或 OAuth2（Gmail / Outlook）。
MAIL_AUTH_PASSWORD = "password"
MAIL_AUTH_OAUTH2 = "oauth2"
MAIL_AUTH_TYPES: tuple[str, ...] = (MAIL_AUTH_PASSWORD, MAIL_AUTH_OAUTH2)

#: 账户状态。`active` 才参与同步与发送；`reauth_required` / `disabled` 保留
#: 账户与历史邮件（不级联删数据），只在界面上提示原因并给重新授权入口。
MAIL_ACCOUNT_ACTIVE = "active"
MAIL_ACCOUNT_REAUTH_REQUIRED = "reauth_required"
MAIL_ACCOUNT_DISABLED = "disabled"
MAIL_ACCOUNT_STATUSES: tuple[str, ...] = (
    MAIL_ACCOUNT_ACTIVE,
    MAIL_ACCOUNT_REAUTH_REQUIRED,
    MAIL_ACCOUNT_DISABLED,
)

#: 凭据保存方式。前三种是系统安全存储；`session_only` 表示当前平台没有安全存储，
#: 用户选择"只在本次会话使用"，重启后必须重新授权（绝不静默落明文）。
MAIL_STORAGE_DPAPI = "dpapi"
MAIL_STORAGE_KEYCHAIN = "keychain"
MAIL_STORAGE_SECRET_SERVICE = "secret_service"
MAIL_STORAGE_SESSION = "session_only"
MAIL_CREDENTIAL_STORAGES: tuple[str, ...] = (
    MAIL_STORAGE_DPAPI,
    MAIL_STORAGE_KEYCHAIN,
    MAIL_STORAGE_SECRET_SERVICE,
    MAIL_STORAGE_SESSION,
)

#: 文件夹角色。同步范围由角色决定；自定义文件夹只登记名称、不参与首次 90 天同步。
MAIL_FOLDER_INBOX = "inbox"
MAIL_FOLDER_SENT = "sent"
MAIL_FOLDER_DRAFTS = "drafts"
MAIL_FOLDER_ARCHIVE = "archive"
MAIL_FOLDER_SPAM = "spam"
MAIL_FOLDER_TRASH = "trash"
MAIL_FOLDER_CUSTOM = "custom"
MAIL_FOLDER_ROLES: tuple[str, ...] = (
    MAIL_FOLDER_INBOX,
    MAIL_FOLDER_SENT,
    MAIL_FOLDER_DRAFTS,
    MAIL_FOLDER_ARCHIVE,
    MAIL_FOLDER_SPAM,
    MAIL_FOLDER_TRASH,
    MAIL_FOLDER_CUSTOM,
)

#: 参与同步的文件夹角色（首次 90 天 + 增量）。垃圾箱只登记不拉正文；
#: 垃圾邮件夹照常同步头信息并参与求职识别，误判的求职邮件需要能被看到、移回收件箱。
MAIL_SYNCED_FOLDER_ROLES: tuple[str, ...] = (
    MAIL_FOLDER_INBOX,
    MAIL_FOLDER_SENT,
    MAIL_FOLDER_DRAFTS,
    MAIL_FOLDER_ARCHIVE,
    MAIL_FOLDER_SPAM,
)


class MailAccount(Base):
    """一个已绑定的邮箱账户。"""

    __tablename__ = "mail_account"

    id: Mapped[int] = mapped_column(primary_key=True)
    dataset_key: Mapped[str] = mapped_column(String(32), default="main", nullable=False, index=True)
    provider: Mapped[str] = mapped_column(String(16), default=MAIL_PROVIDER_IMAP)
    email_address: Mapped[str] = mapped_column(String(320), default="")
    display_name: Mapped[str] = mapped_column(String(120), default="")
    # 用户在账户列表里看到的别名；空串时显示 email_address。
    label: Mapped[str] = mapped_column(String(120), default="")
    auth_type: Mapped[str] = mapped_column(String(16), default=MAIL_AUTH_PASSWORD)
    status: Mapped[str] = mapped_column(String(24), default=MAIL_ACCOUNT_ACTIVE, index=True)
    # 面向用户的原因（服务商撤销授权 / 授权码失效 / 安全策略要求），不含令牌。
    status_reason: Mapped[str] = mapped_column(String(500), default="")
    # 连接参数（主机、端口、加密方式、OAuth 端点等）。OAuth 端点来自内置预设，
    # 用户不可改；普通 IMAP/SMTP 允许用户填。绝不含密码/令牌。
    settings: Mapped[dict] = mapped_column(JSON, default=dict)
    # 账户能力（由 Provider 探测得到，界面据此禁用不支持的操作）。
    capabilities: Mapped[dict] = mapped_column(JSON, default=dict)
    # 同步偏好：首次同步天数（默认 90）等；空对象表示用默认值。
    sync_options: Mapped[dict] = mapped_column(JSON, default=dict)
    last_sync_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_sync_error: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    __table_args__ = (
        UniqueConstraint("dataset_key", "email_address", name="uq_mail_account_dataset_address"),
    )


class MailCredential(Base):
    """账户授权凭据（系统安全存储引用或系统密钥保护的密文）。"""

    __tablename__ = "mail_credential"

    id: Mapped[int] = mapped_column(primary_key=True)
    dataset_key: Mapped[str] = mapped_column(String(32), default="main", nullable=False, index=True)
    account_id: Mapped[int] = mapped_column(
        ForeignKey("mail_account.id", ondelete="CASCADE"), nullable=False, unique=True
    )
    auth_type: Mapped[str] = mapped_column(String(16), default=MAIL_AUTH_PASSWORD)
    # 长期秘密：授权码 / 密码 / OAuth 刷新令牌。
    secret_ref: Mapped[str] = mapped_column(String(500), default="")
    secret_ciphertext: Mapped[str] = mapped_column(Text, default="")
    storage: Mapped[str] = mapped_column(String(24), default=MAIL_STORAGE_DPAPI)
    # OAuth 访问令牌的短期缓存（同样受系统密钥保护），过期即刷新。
    access_token_ref: Mapped[str] = mapped_column(String(500), default="")
    access_token_ciphertext: Mapped[str] = mapped_column(Text, default="")
    access_expires_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_refresh_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    refresh_error: Mapped[str] = mapped_column(String(500), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class MailFolder(Base):
    """远端文件夹与同步游标。"""

    __tablename__ = "mail_folder"

    id: Mapped[int] = mapped_column(primary_key=True)
    dataset_key: Mapped[str] = mapped_column(String(32), default="main", nullable=False, index=True)
    account_id: Mapped[int] = mapped_column(
        ForeignKey("mail_account.id", ondelete="CASCADE"), nullable=False, index=True
    )
    remote_name: Mapped[str] = mapped_column(String(255), default="")
    display_name: Mapped[str] = mapped_column(String(255), default="")
    role: Mapped[str] = mapped_column(String(16), default=MAIL_FOLDER_CUSTOM, index=True)
    uidvalidity: Mapped[int] = mapped_column(default=0)
    uidnext: Mapped[int] = mapped_column(default=0)
    # 已成功落到本地的最大 UID（增量游标）。
    last_uid: Mapped[int] = mapped_column(default=0)
    # 最后一次**完整可信**快照的游标：只有它才能驱动删除对账。
    last_complete_uid: Mapped[int] = mapped_column(default=0)
    message_count: Mapped[int] = mapped_column(default=0)
    unread_count: Mapped[int] = mapped_column(default=0)
    last_sync_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_error: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    __table_args__ = (
        UniqueConstraint("account_id", "remote_name", name="uq_mail_folder_account_name"),
    )


__all__ = [
    "MAIL_ACCOUNT_ACTIVE",
    "MAIL_ACCOUNT_DISABLED",
    "MAIL_ACCOUNT_REAUTH_REQUIRED",
    "MAIL_ACCOUNT_STATUSES",
    "MAIL_AUTH_OAUTH2",
    "MAIL_AUTH_PASSWORD",
    "MAIL_AUTH_TYPES",
    "MAIL_CREDENTIAL_STORAGES",
    "MAIL_FOLDER_ARCHIVE",
    "MAIL_FOLDER_CUSTOM",
    "MAIL_FOLDER_DRAFTS",
    "MAIL_FOLDER_INBOX",
    "MAIL_FOLDER_ROLES",
    "MAIL_FOLDER_SENT",
    "MAIL_FOLDER_SPAM",
    "MAIL_FOLDER_TRASH",
    "MAIL_PROVIDER_163",
    "MAIL_PROVIDER_GMAIL",
    "MAIL_PROVIDER_IMAP",
    "MAIL_PROVIDER_OUTLOOK",
    "MAIL_PROVIDER_QQ",
    "MAIL_PROVIDERS",
    "MAIL_STORAGE_DPAPI",
    "MAIL_STORAGE_KEYCHAIN",
    "MAIL_STORAGE_SECRET_SERVICE",
    "MAIL_STORAGE_SESSION",
    "MAIL_SYNCED_FOLDER_ROLES",
    "MailAccount",
    "MailCredential",
    "MailFolder",
]
