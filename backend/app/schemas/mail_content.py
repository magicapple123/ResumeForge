# SPDX-License-Identifier: Apache-2.0
"""求职邮件中心：邮件列表/详情/会话、求职上下文、回复草稿、附件与发送的结构。

读侧结构只包含界面需要的字段：正文、附件元数据、识别依据与求职上下文。发送结构
只携带附件**引用**（内部简历 / 外部简历 / 设备文件 id），字节在服务端解析，避免把
文件内容塞进 JSON 请求体。
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from .mail import (
    MAX_BODY_LENGTH,
    MAX_SUBJECT_LENGTH,
    MailAttachmentPickIn,
    MailFolderRole,
    MailProvider,
)

MailCategory = Literal[
    "interview",
    "assessment",
    "offer",
    "rejection",
    "application_receipt",
    "hr_reply",
    "job_related",
    "other",
]
MailRecognitionSource = Literal["none", "strong", "rule", "ai", "manual"]
MailJobView = Literal["auto", "include", "exclude"]
MailAttachmentSource = Literal["remote", "internal_resume", "external_resume", "device"]
MailAttachmentStatus = Literal["pending", "cached", "missing"]
MailDraftKind = Literal["reply", "reply_all", "forward", "compose"]
MailDraftStatus = Literal["local", "sending", "sent", "failed"]
MailView = Literal["all", "job", "starred", "unread", "sent", "drafts", "spam"]
MailMessageOrigin = Literal["remote", "local"]


class MailAddressOut(BaseModel):
    name: str = ""
    address: str = ""


class MailAccountBriefOut(BaseModel):
    id: int
    provider: MailProvider
    email_address: str
    display_name: str
    label: str


class MailAttachmentOut(BaseModel):
    id: int
    filename: str
    content_type: str
    size_bytes: int
    source: MailAttachmentSource
    status: MailAttachmentStatus
    is_inline: bool = False
    content_id: str = ""
    resume_id: int | None = None
    external_resume_id: int | None = None
    user_file_id: int | None = None
    can_download: bool


class MailRecognitionReasonOut(BaseModel):
    code: str
    label: str
    evidence: str = ""


class MailRecognitionOut(BaseModel):
    category: MailCategory = "other"
    source: MailRecognitionSource = "none"
    # 识别依据逐条可读；AI 参与时 ai_used=True，界面据此说明"仅不确定候选才请求模型"。
    reasons: list[MailRecognitionReasonOut] = Field(default_factory=list)
    evidence: str = ""
    suggested_status: str = ""
    suggested_status_label: str = ""
    track_id: int | None = None
    ai_used: bool = False
    manual_override: bool = False
    confirmed_at: datetime | None = None


class MailThreadBriefOut(BaseModel):
    id: int
    subject: str = ""
    message_count: int = 0
    unread_count: int = 0
    last_message_at: datetime | None = None
    needs_reply: bool = False
    starred: bool = False
    category: MailCategory = "other"
    job_related: bool = False


class MailMessageListItemOut(BaseModel):
    id: int
    thread_id: int | None = None
    account: MailAccountBriefOut
    folder_role: MailFolderRole
    subject: str = ""
    snippet: str = ""
    from_name: str = ""
    from_address: str = ""
    received_at: datetime
    is_read: bool = False
    is_starred: bool = False
    is_sent: bool = False
    is_draft: bool = False
    has_attachment: bool = False
    job_related: bool = False
    needs_reply: bool = False
    category: MailCategory = "other"
    remote_deleted: bool = False


class MailMessageListOut(BaseModel):
    items: list[MailMessageListItemOut]
    total: int
    next_cursor: str | None = None
    view: MailView = "all"


class MailJobRefOut(BaseModel):
    id: int
    title: str = ""
    company: str = ""


class MailTrackRefOut(BaseModel):
    id: int
    company: str = ""
    title: str = ""
    status: str = ""
    status_label: str = ""
    stage_note: str = ""
    updated_at: datetime | None = None
    # 来源邮件已被外部删除时必须标注，业务记录本身保留。
    source_mail_deleted: bool = False


class MailResumeRefOut(BaseModel):
    kind: Literal["internal", "external"]
    id: int
    title: str = ""


class MailDeliveryRefOut(BaseModel):
    id: int
    source: str
    created_at: datetime
    job_title: str = ""
    company: str = ""
    filename: str = ""
    source_mail_deleted: bool = False


class MailReminderRefOut(BaseModel):
    id: int
    title: str = ""
    remind_at: datetime | None = None
    kind: str = ""
    status: str = ""
    source_mail_deleted: bool = False


class MailTimelineItemOut(BaseModel):
    at: datetime
    kind: str
    title: str
    detail: str = ""


class MailContextOut(BaseModel):
    job: MailJobRefOut | None = None
    track: MailTrackRefOut | None = None
    resume: MailResumeRefOut | None = None
    delivery: MailDeliveryRefOut | None = None
    reminders: list[MailReminderRefOut] = Field(default_factory=list)
    timeline: list[MailTimelineItemOut] = Field(default_factory=list)
    # 会话来源邮件是否已被服务器删除（业务记录保留，界面标注「原邮件已删除」）。
    source_mail_deleted: bool = False


class MailMessageDetailOut(MailMessageListItemOut):
    to: list[MailAddressOut] = Field(default_factory=list)
    cc: list[MailAddressOut] = Field(default_factory=list)
    bcc: list[MailAddressOut] = Field(default_factory=list)
    reply_to: list[MailAddressOut] = Field(default_factory=list)
    sent_at: datetime | None = None
    body_text: str = ""
    body_html: str = ""
    attachments: list[MailAttachmentOut] = Field(default_factory=list)
    recognition: MailRecognitionOut = Field(default_factory=MailRecognitionOut)
    thread: MailThreadBriefOut | None = None
    context: MailContextOut = Field(default_factory=MailContextOut)
    # 当前账户是否唯一收件人且无抄送：为 True 时界面隐藏「回复全部」。
    can_reply_all: bool = False
    reply_to_recipients: list[str] = Field(default_factory=list)
    cc_recipients: list[str] = Field(default_factory=list)
    origin: MailMessageOrigin = "remote"


class MailThreadMessagesOut(BaseModel):
    thread: MailThreadBriefOut
    messages: list[MailMessageListItemOut]
    context: MailContextOut = Field(default_factory=MailContextOut)
    recognition: MailRecognitionOut = Field(default_factory=MailRecognitionOut)
    job_view: MailJobView = "auto"
    linked_job_id: int | None = None
    linked_track_id: int | None = None
    link_source: MailRecognitionSource = "none"


class MailFlagsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    is_read: bool | None = None
    is_starred: bool | None = None


class MailFlagsOut(BaseModel):
    message_id: int
    is_read: bool
    is_starred: bool


class MailJobViewIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: Literal["include", "exclude", "reset"]
    job_id: int | None = None
    track_id: int | None = None
    # 没有合适岗位时，允许按邮件内容生成一条岗位草稿（复用岗位识别，不自动推进度）。
    create_job: bool = False


class MailJobViewOut(BaseModel):
    message_id: int
    job_related: bool
    job_view: MailJobView
    source: MailRecognitionSource
    linked_job_id: int | None = None
    linked_track_id: int | None = None
    job: MailJobRefOut | None = None
    created_job_id: int | None = None
    message: str = ""


class MailReminderDraftIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(default="", max_length=200)
    remind_at: datetime | None = None
    kind: str = Field(default="other", max_length=32)
    note: str = Field(default="", max_length=4000)


class MailRecognitionConfirmIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # 两个勾选彼此独立：只勾进度就只写进度；都不勾 = 仅记录已确认（不改业务数据）。
    apply_track: bool = False
    create_reminder: bool = False
    track_id: int | None = None
    job_id: int | None = None
    note: str = Field(default="", max_length=4000)
    reminder: MailReminderDraftIn | None = None


class MailRecognitionConfirmOut(BaseModel):
    applied: list[str] = Field(default_factory=list)
    track: MailTrackRefOut | None = None
    reminder: MailReminderRefOut | None = None
    message: str = ""


class MailReplyDraftOut(BaseModel):
    account_id: int
    in_reply_to_message_id: int
    thread_id: int | None = None
    to: list[str] = Field(default_factory=list)
    cc: list[str] = Field(default_factory=list)
    subject: str = ""
    # Q-15：回复草稿的正文只含用户要写的话（这里恒为空），原文引用单独返回；
    # 前端把它只读展示在「引用原文」折叠区，并在发送那一刻拼回 `body_text` 一次。
    body_text: str = ""
    quoted_text: str = ""
    # 当前账户是唯一收件人且没有抄送时为 False（界面不显示「回复全部」）。
    can_reply_all: bool = False
    can_reply: bool = True
    reply_all_reason: str = ""


class MailSendIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    account_id: int
    kind: MailDraftKind = "compose"
    in_reply_to_message_id: int | None = None
    thread_id: int | None = None
    to: list[str] = Field(default_factory=list, max_length=100)
    cc: list[str] = Field(default_factory=list, max_length=100)
    bcc: list[str] = Field(default_factory=list, max_length=100)
    subject: str = Field(default="", max_length=MAX_SUBJECT_LENGTH)
    body_text: str = Field(default="", max_length=MAX_BODY_LENGTH)
    body_html: str = Field(default="", max_length=MAX_BODY_LENGTH)
    attachments: list[MailAttachmentPickIn] = Field(default_factory=list, max_length=10)
    # 关联岗位：带内部/外部简历附件时用于投递账本；不自动推进求职状态。
    job_id: int | None = None
    # 从本地草稿发送时带上草稿 id，成功后标记 sent。
    draft_id: int | None = None

    @field_validator("to", "cc", "bcc")
    @classmethod
    def _clean_addresses(cls, value: list[str]) -> list[str]:
        cleaned: list[str] = []
        for item in value:
            address = (item or "").strip().lower()
            if address and address not in cleaned:
                cleaned.append(address)
        return cleaned

    @field_validator("subject")
    @classmethod
    def _strip_subject(cls, value: str) -> str:
        return (value or "").strip()


class MailSendOut(BaseModel):
    ok: bool
    message_id: str
    thread_id: int | None = None
    sent_at: datetime
    local_message_id: int | None = None
    delivery_record_id: int | None = None
    remote_saved: bool = False
    warning: str = ""


class MailDraftSaveIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    account_id: int | None = None
    kind: MailDraftKind = "compose"
    thread_id: int | None = None
    in_reply_to_message_id: int | None = None
    payload: dict = Field(default_factory=dict)
    ai_context: dict = Field(default_factory=dict)


class MailDraftOut(BaseModel):
    id: int
    account_id: int | None = None
    kind: MailDraftKind
    status: MailDraftStatus
    thread_id: int | None = None
    in_reply_to_message_id: int | None = None
    payload: dict = Field(default_factory=dict)
    ai_context: dict = Field(default_factory=dict)
    error: str = ""
    created_at: datetime
    updated_at: datetime


class MailInternalResumeOptionOut(BaseModel):
    resume_id: int
    title: str = ""
    updated_at: datetime | None = None
    version_count: int = 0


class MailExternalResumeOptionOut(BaseModel):
    external_resume_id: int
    name: str = ""
    mime: str = ""
    size_bytes: int = 0
    updated_at: datetime | None = None


class MailDeviceFileOptionOut(BaseModel):
    user_file_id: int
    filename: str = ""
    mime: str = ""
    size_bytes: int = 0
    created_at: datetime | None = None


class MailAttachmentSourcesOut(BaseModel):
    internal_resumes: list[MailInternalResumeOptionOut] = Field(default_factory=list)
    external_resumes: list[MailExternalResumeOptionOut] = Field(default_factory=list)
    device_files: list[MailDeviceFileOptionOut] = Field(default_factory=list)


class MailDeviceUploadOut(BaseModel):
    user_file_id: int
    filename: str
    mime: str
    size_bytes: int
    pick: MailAttachmentPickIn
