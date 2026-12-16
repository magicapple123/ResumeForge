# SPDX-License-Identifier: Apache-2.0
"""邮件会话、邮件与附件（求职邮件中心）。

三张表的关系：

- `mail_thread` 是"一封求职邮件往来"的聚合。跨文件夹（收件箱 + 已发送）的同一会话
  在这里合流；外部客户端回复的邮件通过 `In-Reply-To` / `References` 并入原会话，
  读侧因此只需要按会话展示时间线。
- `mail_message` 是服务器上的一封邮件（本地发出的副本也落在这里，`origin=local`）。
  外部删除用 `remote_deleted_at` 墓碑标记而不删行：已确认的求职进度、提醒和投递记录
  可能仍引用它，界面要能标注「原邮件已删除」。墓碑只能由**完整可信快照**设置或清除。
- `mail_attachment` 同时承载三类附件：远端邮件附件（按需缓存）、内部简历导出、
  外部简历原件。设备文件复用 `user_file`，因此这一行只存引用，不复制字节。

识别结果分两层：`mail_message.recognition` 记单封邮件的证据（强关系 / 规则 / AI），
`mail_thread` 上的字段是聚合视图（分类、是否进求职视图、手动关联岗位/进度）。
手动纠正写 `job_view` / `link_source`，后续自动判断不得覆盖 `manual` 来源。
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from ..database import Base
from .profile import utcnow

#: 消息来源：remote = 从邮件服务器同步；local = 本地发出 / 本地保存的副本。
MAIL_ORIGIN_REMOTE = "remote"
MAIL_ORIGIN_LOCAL = "local"
MAIL_MESSAGE_ORIGINS: tuple[str, ...] = (MAIL_ORIGIN_REMOTE, MAIL_ORIGIN_LOCAL)

#: 会话方向（最近一封是收到还是发出）。
MAIL_DIRECTION_INBOUND = "inbound"
MAIL_DIRECTION_OUTBOUND = "outbound"
MAIL_DIRECTIONS: tuple[str, ...] = (MAIL_DIRECTION_INBOUND, MAIL_DIRECTION_OUTBOUND)

#: 求职邮件分类（开放标签：识别器新增一个类型就多一个键，读侧不枚举）。
MAIL_CATEGORY_INTERVIEW = "interview"
MAIL_CATEGORY_ASSESSMENT = "assessment"
MAIL_CATEGORY_OFFER = "offer"
MAIL_CATEGORY_REJECTION = "rejection"
MAIL_CATEGORY_APPLICATION_RECEIPT = "application_receipt"
MAIL_CATEGORY_HR_REPLY = "hr_reply"
MAIL_CATEGORY_JOB_RELATED = "job_related"
MAIL_CATEGORY_OTHER = "other"
MAIL_CATEGORIES: tuple[str, ...] = (
    MAIL_CATEGORY_INTERVIEW,
    MAIL_CATEGORY_ASSESSMENT,
    MAIL_CATEGORY_OFFER,
    MAIL_CATEGORY_REJECTION,
    MAIL_CATEGORY_APPLICATION_RECEIPT,
    MAIL_CATEGORY_HR_REPLY,
    MAIL_CATEGORY_JOB_RELATED,
    MAIL_CATEGORY_OTHER,
)

#: 求职视图归属：auto = 识别器决定；include / exclude = 用户手动纠正（优先）。
MAIL_JOB_VIEW_AUTO = "auto"
MAIL_JOB_VIEW_INCLUDE = "include"
MAIL_JOB_VIEW_EXCLUDE = "exclude"
MAIL_JOB_VIEWS: tuple[str, ...] = (MAIL_JOB_VIEW_AUTO, MAIL_JOB_VIEW_INCLUDE, MAIL_JOB_VIEW_EXCLUDE)

#: 识别来源：strong = 强关系（手动关联 / 投递回执 / 已发送求职邮件 / 已知公司域），
#: rule = 本地规则，ai = 用户允许后的模型判断，manual = 用户手动加入。
MAIL_SOURCE_NONE = "none"
MAIL_SOURCE_STRONG = "strong"
MAIL_SOURCE_RULE = "rule"
MAIL_SOURCE_AI = "ai"
MAIL_SOURCE_MANUAL = "manual"
MAIL_RECOGNITION_SOURCES: tuple[str, ...] = (
    MAIL_SOURCE_NONE,
    MAIL_SOURCE_STRONG,
    MAIL_SOURCE_RULE,
    MAIL_SOURCE_AI,
    MAIL_SOURCE_MANUAL,
)

#: 附件来源：remote = 服务器附件；internal_resume = 内部简历导出；
#: external_resume = 外部简历原件；device = 用户设备文件（引用 user_file）。
MAIL_ATTACHMENT_REMOTE = "remote"
MAIL_ATTACHMENT_INTERNAL_RESUME = "internal_resume"
MAIL_ATTACHMENT_EXTERNAL_RESUME = "external_resume"
MAIL_ATTACHMENT_DEVICE = "device"
MAIL_ATTACHMENT_SOURCES: tuple[str, ...] = (
    MAIL_ATTACHMENT_REMOTE,
    MAIL_ATTACHMENT_INTERNAL_RESUME,
    MAIL_ATTACHMENT_EXTERNAL_RESUME,
    MAIL_ATTACHMENT_DEVICE,
)

#: 远端附件缓存状态：pending = 尚未下载；cached = 已缓存到运行时目录；
#: missing = 服务器上已取不到（内容仍在服务器，按需恢复）。
MAIL_ATTACHMENT_STATUS_PENDING = "pending"
MAIL_ATTACHMENT_STATUS_CACHED = "cached"
MAIL_ATTACHMENT_STATUS_MISSING = "missing"
MAIL_ATTACHMENT_STATUSES: tuple[str, ...] = (
    MAIL_ATTACHMENT_STATUS_PENDING,
    MAIL_ATTACHMENT_STATUS_CACHED,
    MAIL_ATTACHMENT_STATUS_MISSING,
)


class MailThread(Base):
    """一封求职邮件往来（跨文件夹聚合）。"""

    __tablename__ = "mail_thread"

    id: Mapped[int] = mapped_column(primary_key=True)
    dataset_key: Mapped[str] = mapped_column(String(32), default="main", nullable=False, index=True)
    account_id: Mapped[int] = mapped_column(
        ForeignKey("mail_account.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # 归并键：去掉 Re/Fwd 前缀后的主题（小写）。Message-ID 关系优先，主题只兜底。
    subject_key: Mapped[str] = mapped_column(String(500), default="", index=True)
    subject: Mapped[str] = mapped_column(String(500), default="")
    participants: Mapped[list] = mapped_column(JSON, default=list)
    first_message_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_message_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, index=True)
    message_count: Mapped[int] = mapped_column(default=0)
    unread_count: Mapped[int] = mapped_column(default=0)
    has_attachment: Mapped[bool] = mapped_column(default=False)
    has_outbound: Mapped[bool] = mapped_column(default=False)
    last_direction: Mapped[str] = mapped_column(String(8), default=MAIL_DIRECTION_INBOUND)
    last_inbound_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_outbound_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # 最近一次收信晚于最近一次发信 = 需要回复（外部已回复的会话为 False）。
    needs_reply: Mapped[bool] = mapped_column(default=False, index=True)
    starred: Mapped[bool] = mapped_column(default=False, index=True)
    category: Mapped[str] = mapped_column(String(24), default=MAIL_CATEGORY_OTHER, index=True)
    # 求职视图：自动识别 or 用户手动加入/移出；job_related 是过滤用的物化结果。
    job_related: Mapped[bool] = mapped_column(default=False, index=True)
    job_view: Mapped[str] = mapped_column(String(16), default=MAIL_JOB_VIEW_AUTO)
    job_related_source: Mapped[str] = mapped_column(String(16), default=MAIL_SOURCE_NONE)
    # 可解释的识别结果：{reasons:[{code,label}], evidence, suggested_status, ...}
    classification: Mapped[dict] = mapped_column(JSON, default=dict)
    suggested_status: Mapped[str] = mapped_column(String(32), default="")
    suggested_track_id: Mapped[int | None] = mapped_column(nullable=True)
    suggested_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    recognition_confirmed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # 手动/强关系关联的岗位与进度；link_source=manual 时自动识别不得覆盖。
    linked_job_id: Mapped[int | None] = mapped_column(
        ForeignKey("job.id", ondelete="SET NULL"), nullable=True, index=True
    )
    linked_track_id: Mapped[int | None] = mapped_column(
        ForeignKey("application_track.id", ondelete="SET NULL"), nullable=True, index=True
    )
    link_source: Mapped[str] = mapped_column(String(16), default=MAIL_SOURCE_NONE)
    linked_resume_id: Mapped[int | None] = mapped_column(
        ForeignKey("resume_record.id", ondelete="SET NULL"), nullable=True
    )
    linked_external_resume_id: Mapped[int | None] = mapped_column(
        ForeignKey("external_resume.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class MailMessage(Base):
    """服务器上的一封邮件（或本地发出的副本）。"""

    __tablename__ = "mail_message"

    id: Mapped[int] = mapped_column(primary_key=True)
    dataset_key: Mapped[str] = mapped_column(String(32), default="main", nullable=False, index=True)
    account_id: Mapped[int] = mapped_column(
        ForeignKey("mail_account.id", ondelete="CASCADE"), nullable=False, index=True
    )
    folder_id: Mapped[int] = mapped_column(
        ForeignKey("mail_folder.id", ondelete="CASCADE"), nullable=False, index=True
    )
    thread_id: Mapped[int | None] = mapped_column(
        ForeignKey("mail_thread.id", ondelete="SET NULL"), nullable=True, index=True
    )
    # 远端 UID 与当时文件夹的 UIDVALIDITY（本地副本为空）。
    remote_uid: Mapped[int | None] = mapped_column(nullable=True)
    remote_uidvalidity: Mapped[int | None] = mapped_column(nullable=True)
    # 规范化 Message-ID；本地副本也写（发送时生成），用于与已发送文件夹对账去重。
    message_id: Mapped[str] = mapped_column(String(500), default="", index=True)
    in_reply_to: Mapped[str] = mapped_column(String(500), default="")
    references: Mapped[list] = mapped_column(JSON, default=list)
    subject: Mapped[str] = mapped_column(String(500), default="")
    from_name: Mapped[str] = mapped_column(String(200), default="")
    from_address: Mapped[str] = mapped_column(String(320), default="")
    to_list: Mapped[list] = mapped_column(JSON, default=list)
    cc_list: Mapped[list] = mapped_column(JSON, default=list)
    bcc_list: Mapped[list] = mapped_column(JSON, default=list)
    reply_to_list: Mapped[list] = mapped_column(JSON, default=list)
    # Date 头可能畸形；收到时间（INTERNALDATE）是可靠兜底。
    sent_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    received_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    snippet: Mapped[str] = mapped_column(String(500), default="")
    body_text: Mapped[str] = mapped_column(Text, default="")
    # 已经过服务端 HTML 清洗（移除脚本/事件属性/远程图片），入库即安全文本。
    body_html: Mapped[str] = mapped_column(Text, default="")
    # 正文清洗/渲染版本（#4）：落后当前版本时打开详情会按需重拉重洗并升版本。
    body_render_version: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    has_attachment: Mapped[bool] = mapped_column(default=False)
    is_read: Mapped[bool] = mapped_column(default=False, index=True)
    is_starred: Mapped[bool] = mapped_column(default=False, index=True)
    is_draft: Mapped[bool] = mapped_column(default=False)
    is_sent: Mapped[bool] = mapped_column(default=False, index=True)
    size_bytes: Mapped[int] = mapped_column(default=0)
    origin: Mapped[str] = mapped_column(String(16), default=MAIL_ORIGIN_REMOTE)
    # 服务器上已不存在（墓碑）。只有完整可信快照能设置/清除它。
    remote_deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # 最近一次在服务器快照里看到它的同步批次；旧增量响应不得复活墓碑。
    last_seen_run_id: Mapped[int | None] = mapped_column(nullable=True)
    recognition: Mapped[dict] = mapped_column(JSON, default=dict)
    job_related: Mapped[bool] = mapped_column(default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    __table_args__ = (
        UniqueConstraint("folder_id", "remote_uid", name="uq_mail_message_folder_uid"),
        Index("ix_mail_message_thread_received", "thread_id", "received_at"),
        Index("ix_mail_message_account_received", "account_id", "received_at"),
    )


class MailAttachment(Base):
    """邮件或发送草稿的附件引用。"""

    __tablename__ = "mail_attachment"

    id: Mapped[int] = mapped_column(primary_key=True)
    dataset_key: Mapped[str] = mapped_column(String(32), default="main", nullable=False, index=True)
    message_id: Mapped[int] = mapped_column(
        ForeignKey("mail_message.id", ondelete="CASCADE"), nullable=False, index=True
    )
    filename: Mapped[str] = mapped_column(String(255), default="")
    content_type: Mapped[str] = mapped_column(String(128), default="application/octet-stream")
    size_bytes: Mapped[int] = mapped_column(default=0)
    content_id: Mapped[str] = mapped_column(String(255), default="")
    is_inline: Mapped[bool] = mapped_column(default=False)
    source: Mapped[str] = mapped_column(String(20), default=MAIL_ATTACHMENT_REMOTE)
    # 来源对象引用：内部简历 = resume_record.id；外部简历 = external_resume.id；
    # 设备文件 = user_file.id。远端附件的字节按需缓存到运行时目录。
    source_ref: Mapped[str] = mapped_column(String(500), default="")
    user_file_id: Mapped[int | None] = mapped_column(
        ForeignKey("user_file.id", ondelete="SET NULL"), nullable=True
    )
    resume_id: Mapped[int | None] = mapped_column(
        ForeignKey("resume_record.id", ondelete="SET NULL"), nullable=True
    )
    external_resume_id: Mapped[int | None] = mapped_column(
        ForeignKey("external_resume.id", ondelete="SET NULL"), nullable=True
    )
    cache_rel_path: Mapped[str] = mapped_column(String(500), default="")
    status: Mapped[str] = mapped_column(String(16), default=MAIL_ATTACHMENT_STATUS_PENDING)
    checksum: Mapped[str] = mapped_column(String(64), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


__all__ = [
    "MAIL_ATTACHMENT_DEVICE",
    "MAIL_ATTACHMENT_EXTERNAL_RESUME",
    "MAIL_ATTACHMENT_INTERNAL_RESUME",
    "MAIL_ATTACHMENT_REMOTE",
    "MAIL_ATTACHMENT_SOURCES",
    "MAIL_ATTACHMENT_STATUSES",
    "MAIL_ATTACHMENT_STATUS_CACHED",
    "MAIL_ATTACHMENT_STATUS_MISSING",
    "MAIL_ATTACHMENT_STATUS_PENDING",
    "MAIL_CATEGORIES",
    "MAIL_CATEGORY_APPLICATION_RECEIPT",
    "MAIL_CATEGORY_ASSESSMENT",
    "MAIL_CATEGORY_HR_REPLY",
    "MAIL_CATEGORY_INTERVIEW",
    "MAIL_CATEGORY_JOB_RELATED",
    "MAIL_CATEGORY_OFFER",
    "MAIL_CATEGORY_OTHER",
    "MAIL_CATEGORY_REJECTION",
    "MAIL_DIRECTION_INBOUND",
    "MAIL_DIRECTION_OUTBOUND",
    "MAIL_DIRECTIONS",
    "MAIL_JOB_VIEW_AUTO",
    "MAIL_JOB_VIEW_EXCLUDE",
    "MAIL_JOB_VIEW_INCLUDE",
    "MAIL_JOB_VIEWS",
    "MAIL_MESSAGE_ORIGINS",
    "MAIL_ORIGIN_LOCAL",
    "MAIL_ORIGIN_REMOTE",
    "MAIL_RECOGNITION_SOURCES",
    "MAIL_SOURCE_AI",
    "MAIL_SOURCE_MANUAL",
    "MAIL_SOURCE_NONE",
    "MAIL_SOURCE_RULE",
    "MAIL_SOURCE_STRONG",
    "MailAttachment",
    "MailMessage",
    "MailThread",
]
