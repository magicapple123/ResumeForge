# SPDX-License-Identifier: Apache-2.0
"""求职邮件中心：账户、文件夹、同步、设置与 OAuth 的请求/响应结构。

写侧严格校验（邮箱格式、白名单键、长度上限），读侧如实回显。凭据字段只在
创建/重新授权请求里出现，**任何响应结构都不包含授权码、密码或令牌**。
"""

from __future__ import annotations

import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

MailProvider = Literal["qq", "163", "imap", "gmail", "outlook"]
MailAuthType = Literal["password", "oauth2"]
MailAccountStatus = Literal["active", "reauth_required", "disabled"]
MailFolderRole = Literal["inbox", "sent", "drafts", "archive", "spam", "trash", "custom"]
MailSecurity = Literal["ssl", "starttls", "none"]
MailSyncTrigger = Literal["startup", "manual", "scheduled"]
MailSyncMode = Literal["full", "incremental"]
MailSyncStatus = Literal["running", "succeeded", "partial", "failed"]
MailAssistantScopeMode = Literal["job", "current_thread", "accounts", "all"]

#: 同步间隔只允许用户已确认的四档（分钟；0 = 关闭自动同步）。
MAIL_SYNC_INTERVAL_CHOICES: tuple[int, ...] = (0, 1, 5, 15)
DEFAULT_SYNC_INTERVAL_MINUTES = 5
DEFAULT_FIRST_SYNC_DAYS = 90
MAX_EMAIL_LENGTH = 320
MAX_SUBJECT_LENGTH = 500
MAX_BODY_LENGTH = 200_000

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _validate_email(value: str) -> str:
    cleaned = (value or "").strip()
    if not cleaned or len(cleaned) > MAX_EMAIL_LENGTH or not _EMAIL_RE.match(cleaned):
        raise ValueError("请输入有效的邮箱地址")
    return cleaned


def _clean_text(value: str, limit: int) -> str:
    return (value or "").strip()[:limit]


class MailAccountSettingsIn(BaseModel):
    """普通 IMAP/SMTP 的连接参数；QQ/163/Gmail/Outlook 留空走内置预设。"""

    model_config = ConfigDict(extra="forbid")

    imap_host: str = Field(default="", max_length=255)
    imap_port: int = Field(default=0, ge=0, le=65535)
    imap_security: MailSecurity = "ssl"
    smtp_host: str = Field(default="", max_length=255)
    smtp_port: int = Field(default=0, ge=0, le=65535)
    smtp_security: MailSecurity = "ssl"

    @field_validator("imap_host", "smtp_host")
    @classmethod
    def _strip_host(cls, value: str) -> str:
        return (value or "").strip()


class MailAccountCreate(BaseModel):
    """绑定一个新邮箱。provider=gmail/outlook 走 OAuth，不在本请求里带密码。"""

    model_config = ConfigDict(extra="forbid")

    provider: MailProvider
    email_address: str
    display_name: str = Field(default="", max_length=120)
    label: str = Field(default="", max_length=120)
    auth_type: MailAuthType = "password"
    # 授权码 / 应用专用密码（仅 password 认证；日志与响应都不回显）。
    password: str = Field(default="", max_length=512)
    settings: MailAccountSettingsIn = Field(default_factory=MailAccountSettingsIn)
    # 是否在此设备安全保存授权；False = 仅本次会话（平台无安全存储时的唯一选项）。
    remember: bool = True
    first_sync_days: int = Field(default=DEFAULT_FIRST_SYNC_DAYS, ge=1, le=365)

    @field_validator("email_address")
    @classmethod
    def _email(cls, value: str) -> str:
        return _validate_email(value)

    @field_validator("display_name", "label")
    @classmethod
    def _strip(cls, value: str) -> str:
        return (value or "").strip()


class MailAccountUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: str | None = Field(default=None, max_length=120)
    display_name: str | None = Field(default=None, max_length=120)
    first_sync_days: int | None = Field(default=None, ge=1, le=365)
    status: Literal["active", "disabled"] | None = None


class MailAccountTestIn(BaseModel):
    """绑定前的连接测试；不落库、不写日志。"""

    model_config = ConfigDict(extra="forbid")

    provider: MailProvider
    email_address: str
    password: str = Field(default="", max_length=512)
    settings: MailAccountSettingsIn = Field(default_factory=MailAccountSettingsIn)
    auth_type: MailAuthType = "password"

    @field_validator("email_address")
    @classmethod
    def _email(cls, value: str) -> str:
        return _validate_email(value)


class MailAccountTestOut(BaseModel):
    ok: bool
    code: str = ""
    message: str = ""
    folders: list[str] = Field(default_factory=list)
    capabilities: dict = Field(default_factory=dict)


class MailFolderOut(BaseModel):
    id: int
    account_id: int
    remote_name: str
    display_name: str
    role: MailFolderRole
    uidvalidity: int = 0
    last_uid: int = 0
    message_count: int = 0
    unread_count: int = 0
    last_sync_at: datetime | None = None
    last_error: str = ""


class MailAccountOut(BaseModel):
    id: int
    provider: MailProvider
    email_address: str
    display_name: str
    label: str
    auth_type: MailAuthType
    status: MailAccountStatus
    status_reason: str
    settings: dict
    capabilities: dict
    sync_options: dict
    # 凭据保存方式（dpapi/keychain/secret_service/session_only）与是否可用。
    storage: str
    has_secret: bool
    last_sync_at: datetime | None = None
    last_sync_error: str = ""
    unread_count: int = 0
    message_count: int = 0
    created_at: datetime
    folders: list[MailFolderOut] = Field(default_factory=list)


class MailAccountListOut(BaseModel):
    items: list[MailAccountOut]
    total: int


class MailAccountReauthIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    password: str = Field(default="", max_length=512)
    remember: bool | None = None


class MailOAuthStartIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    provider: Literal["gmail", "outlook"]
    email_address: str = ""
    # 已绑定账户的重新授权（空 = 新绑定）。
    account_id: int | None = None

    @field_validator("email_address")
    @classmethod
    def _email_optional(cls, value: str) -> str:
        cleaned = (value or "").strip()
        return _validate_email(cleaned) if cleaned else ""


class MailOAuthStartOut(BaseModel):
    authorize_url: str
    state: str
    provider: str


class MailOAuthCallbackOut(BaseModel):
    ok: bool
    account_id: int | None = None
    email_address: str = ""
    error: str = ""
    error_code: str = ""


class MailSyncStartIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    account_ids: list[int] | None = None
    full: bool = False


class MailSyncStartOut(BaseModel):
    run_ids: list[int]
    started_at: datetime


class MailSyncRunOut(BaseModel):
    id: int
    account_id: int
    trigger: MailSyncTrigger
    mode: MailSyncMode
    status: MailSyncStatus
    trusted: bool
    started_at: datetime
    finished_at: datetime | None = None
    fetched_count: int = 0
    updated_count: int = 0
    deleted_count: int = 0
    folder_results: list[dict] = Field(default_factory=list)
    error: str = ""


class MailPausedAccountOut(BaseModel):
    """授权失效被调度器跳过的账户；只回显标识与原因，不含任何凭据。"""

    id: int
    email_address: str
    reason: str = ""


class MailSyncStatusOut(BaseModel):
    running: bool
    run_ids: list[int] = Field(default_factory=list)
    last_run: MailSyncRunOut | None = None
    interval_minutes: int = DEFAULT_SYNC_INTERVAL_MINUTES
    auto_sync_enabled: bool = True
    last_sync_at: datetime | None = None
    # 存在 reauth_required 账户时自动同步实际处于暂停态；前端据此给出重新授权入口。
    auto_sync_paused: bool = False
    paused_accounts: list[MailPausedAccountOut] = Field(default_factory=list)


class MailDraftPreferencesIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    tone: str = Field(default="", max_length=64)
    length: str = Field(default="", max_length=64)
    language: str = Field(default="", max_length=16)
    instruction: str = Field(default="", max_length=2000)


class MailSettingsOut(BaseModel):
    sync_interval_minutes: int = DEFAULT_SYNC_INTERVAL_MINUTES
    auto_sync_enabled: bool = True
    first_sync_days: int = DEFAULT_FIRST_SYNC_DAYS
    ai_classify_enabled: bool = False
    ai_configured: bool = False
    draft_preferences: MailDraftPreferencesIn = Field(default_factory=MailDraftPreferencesIn)
    updated_at: datetime | None = None


class MailSettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sync_interval_minutes: int | None = None
    auto_sync_enabled: bool | None = None
    first_sync_days: int | None = Field(default=None, ge=1, le=365)
    ai_classify_enabled: bool | None = None
    draft_preferences: MailDraftPreferencesIn | None = None

    @field_validator("sync_interval_minutes")
    @classmethod
    def _interval(cls, value: int | None) -> int | None:
        if value is not None and value not in MAIL_SYNC_INTERVAL_CHOICES:
            raise ValueError("同步间隔只支持 0（关闭）、1、5、15 分钟")
        return value


class MailAssistantScopeOut(BaseModel):
    enabled: bool = False
    scope: MailAssistantScopeMode = "job"
    account_ids: list[int] = Field(default_factory=list)
    thread_id: int | None = None
    updated_at: datetime | None = None


class MailAssistantScopeUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    enabled: bool
    scope: MailAssistantScopeMode = "job"
    account_ids: list[int] = Field(default_factory=list)
    thread_id: int | None = None

    @field_validator("account_ids")
    @classmethod
    def _dedupe(cls, value: list[int]) -> list[int]:
        seen: list[int] = []
        for item in value:
            if item not in seen:
                seen.append(item)
        return seen


class MailProviderPresetOut(BaseModel):
    provider: MailProvider
    auth_types: list[MailAuthType]
    imap_host: str = ""
    imap_port: int = 0
    imap_security: MailSecurity = "ssl"
    smtp_host: str = ""
    smtp_port: int = 0
    smtp_security: MailSecurity = "ssl"
    supports_oauth: bool = False


class MailProviderCatalogOut(BaseModel):
    items: list[MailProviderPresetOut]
    sync_interval_choices: list[int]
    default_sync_interval_minutes: int
    default_first_sync_days: int
    secure_storage: dict


class MailAttachmentPickIn(BaseModel):
    """发送/草稿里的一条附件引用（字节在发送时解析，不在请求里传 base64）。"""

    model_config = ConfigDict(extra="forbid")

    source: Literal["internal_resume", "external_resume", "device"]
    resume_id: int | None = None
    version_id: int | None = None
    export_format: Literal["pdf", "docx"] = "pdf"
    external_resume_id: int | None = None
    user_file_id: int | None = None
    filename: str = Field(default="", max_length=255)
