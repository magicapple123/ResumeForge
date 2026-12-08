# SPDX-License-Identifier: Apache-2.0
"""同步批次与本地草稿。

`mail_sync_run` 是同步的可观测单元：一次启动 / 手动 / 定时同步各一条。它同时承担
**可信快照**的判定依据——只有 `trusted=True`（文件夹完整遍历、无分页缺失、无网络/
认证错误）的批次才允许驱动删除对账与墓碑设置。失败批次保留全部记录，只把状态与错误
写清楚，界面据此显示"上次同步失败，本地邮件保持原样"。

`mail_draft` 保存本地草稿（回复 / 回复全部 / 转发 / 写信）。远端草稿夹也会同步，
但服务器不保证保留 IMAP APPEND 的客户端标记，所以"保存草稿"先落本地；发送成功后再
把本地草稿标记为 sent。草稿正文属于用户内容，不进日志。
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from ..database import Base
from .profile import utcnow

#: 同步触发来源。
MAIL_SYNC_TRIGGER_STARTUP = "startup"
MAIL_SYNC_TRIGGER_MANUAL = "manual"
MAIL_SYNC_TRIGGER_SCHEDULED = "scheduled"
MAIL_SYNC_TRIGGERS: tuple[str, ...] = (
    MAIL_SYNC_TRIGGER_STARTUP,
    MAIL_SYNC_TRIGGER_MANUAL,
    MAIL_SYNC_TRIGGER_SCHEDULED,
)

#: 同步模式：full = 按首次 90 天/整夹快照；incremental = 从游标往后。
MAIL_SYNC_MODE_FULL = "full"
MAIL_SYNC_MODE_INCREMENTAL = "incremental"
MAIL_SYNC_MODES: tuple[str, ...] = (MAIL_SYNC_MODE_FULL, MAIL_SYNC_MODE_INCREMENTAL)

MAIL_SYNC_STATUS_RUNNING = "running"
MAIL_SYNC_STATUS_SUCCEEDED = "succeeded"
MAIL_SYNC_STATUS_PARTIAL = "partial"
MAIL_SYNC_STATUS_FAILED = "failed"
MAIL_SYNC_STATUSES: tuple[str, ...] = (
    MAIL_SYNC_STATUS_RUNNING,
    MAIL_SYNC_STATUS_SUCCEEDED,
    MAIL_SYNC_STATUS_PARTIAL,
    MAIL_SYNC_STATUS_FAILED,
)

#: 草稿类型；`forward` 与 `compose` 都没有"回复关系"。
MAIL_DRAFT_REPLY = "reply"
MAIL_DRAFT_REPLY_ALL = "reply_all"
MAIL_DRAFT_FORWARD = "forward"
MAIL_DRAFT_COMPOSE = "compose"
MAIL_DRAFT_KINDS: tuple[str, ...] = (
    MAIL_DRAFT_REPLY,
    MAIL_DRAFT_REPLY_ALL,
    MAIL_DRAFT_FORWARD,
    MAIL_DRAFT_COMPOSE,
)

MAIL_DRAFT_STATUS_LOCAL = "local"
MAIL_DRAFT_STATUS_SENDING = "sending"
MAIL_DRAFT_STATUS_SENT = "sent"
MAIL_DRAFT_STATUS_FAILED = "failed"
MAIL_DRAFT_STATUSES: tuple[str, ...] = (
    MAIL_DRAFT_STATUS_LOCAL,
    MAIL_DRAFT_STATUS_SENDING,
    MAIL_DRAFT_STATUS_SENT,
    MAIL_DRAFT_STATUS_FAILED,
)


class MailSyncRun(Base):
    """一次同步批次（可观测、可判定是否可信）。"""

    __tablename__ = "mail_sync_run"

    id: Mapped[int] = mapped_column(primary_key=True)
    dataset_key: Mapped[str] = mapped_column(String(32), default="main", nullable=False, index=True)
    account_id: Mapped[int] = mapped_column(
        ForeignKey("mail_account.id", ondelete="CASCADE"), nullable=False, index=True
    )
    trigger: Mapped[str] = mapped_column(String(16), default=MAIL_SYNC_TRIGGER_MANUAL)
    mode: Mapped[str] = mapped_column(String(16), default=MAIL_SYNC_MODE_INCREMENTAL)
    status: Mapped[str] = mapped_column(String(16), default=MAIL_SYNC_STATUS_RUNNING, index=True)
    # True = 本批次对每个目标文件都完成了完整遍历，允许删除对账。
    trusted: Mapped[bool] = mapped_column(default=False)
    started_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    fetched_count: Mapped[int] = mapped_column(default=0)
    updated_count: Mapped[int] = mapped_column(default=0)
    deleted_count: Mapped[int] = mapped_column(default=0)
    # 每个文件夹的结果：{folder_id, role, phase, last_uid, uidvalidity, trusted, error}
    folder_results: Mapped[list] = mapped_column(JSON, default=list)
    error: Mapped[str] = mapped_column(Text, default="")


class MailDraft(Base):
    """本地草稿（回复 / 回复全部 / 转发 / 写信）。"""

    __tablename__ = "mail_draft"

    id: Mapped[int] = mapped_column(primary_key=True)
    dataset_key: Mapped[str] = mapped_column(String(32), default="main", nullable=False, index=True)
    account_id: Mapped[int | None] = mapped_column(
        ForeignKey("mail_account.id", ondelete="SET NULL"), nullable=True, index=True
    )
    kind: Mapped[str] = mapped_column(String(16), default=MAIL_DRAFT_COMPOSE)
    status: Mapped[str] = mapped_column(String(16), default=MAIL_DRAFT_STATUS_LOCAL, index=True)
    thread_id: Mapped[int | None] = mapped_column(nullable=True, index=True)
    in_reply_to_message_id: Mapped[int | None] = mapped_column(nullable=True)
    # 收件人 / 主题 / 正文 / 附件描述。附件只存引用与展示元数据，不重复存字节。
    payload: Mapped[dict] = mapped_column(JSON, default=dict)
    # 最近一次 AI 起草使用的上下文（目标、语言、语气等），便于"本次要求优先"复现。
    ai_context: Mapped[dict] = mapped_column(JSON, default=dict)
    error: Mapped[str] = mapped_column(Text, default="")
    remote_uid: Mapped[int | None] = mapped_column(nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


__all__ = [
    "MAIL_DRAFT_COMPOSE",
    "MAIL_DRAFT_FORWARD",
    "MAIL_DRAFT_KINDS",
    "MAIL_DRAFT_REPLY",
    "MAIL_DRAFT_REPLY_ALL",
    "MAIL_DRAFT_STATUSES",
    "MAIL_DRAFT_STATUS_FAILED",
    "MAIL_DRAFT_STATUS_LOCAL",
    "MAIL_DRAFT_STATUS_SENDING",
    "MAIL_DRAFT_STATUS_SENT",
    "MAIL_SYNC_MODE_FULL",
    "MAIL_SYNC_MODE_INCREMENTAL",
    "MAIL_SYNC_MODES",
    "MAIL_SYNC_STATUSES",
    "MAIL_SYNC_STATUS_FAILED",
    "MAIL_SYNC_STATUS_PARTIAL",
    "MAIL_SYNC_STATUS_RUNNING",
    "MAIL_SYNC_STATUS_SUCCEEDED",
    "MAIL_SYNC_TRIGGER_MANUAL",
    "MAIL_SYNC_TRIGGER_SCHEDULED",
    "MAIL_SYNC_TRIGGER_STARTUP",
    "MAIL_SYNC_TRIGGERS",
    "MailDraft",
    "MailSyncRun",
]
