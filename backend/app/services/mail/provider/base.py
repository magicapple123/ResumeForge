# SPDX-License-Identifier: Apache-2.0
"""邮件 Provider 的数据类型与抽象基类（求职邮件中心契约第 2 节）。

所有 Provider 方法都是**同步阻塞**实现：连接/读超时由各适配器显式控制，调用方
（FastAPI 的 def 路由或 `asyncio.to_thread`）负责把它放到工作线程里执行。
协议差异只留在适配器内部；同步/发送/API 只面对这里的形状。
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime

from ....models.mail_account import MAIL_AUTH_PASSWORD

#: IMAP 标志位（带反斜杠，别写成普通字符串——那会被 Python 当转义）。
MAIL_FLAG_SEEN = r"\Seen"
MAIL_FLAG_FLAGGED = r"\Flagged"
MAIL_FLAG_DRAFT = r"\Draft"


@dataclass(frozen=True)
class RemoteAddress:
    """一个邮件地址（展示名 + 规范地址）。"""

    name: str
    address: str


@dataclass(frozen=True)
class RemoteFolder:
    """远端文件夹与其 UID 空间信息。"""

    name: str
    display_name: str
    role: str
    uidvalidity: int
    uidnext: int
    message_count: int = 0
    unread_count: int = 0
    flags: tuple[str, ...] = ()


@dataclass(frozen=True)
class RemoteMessageSummary:
    """同步阶段只取**结构信息**：正文与附件在读取详情/落库阶段再拉。"""

    uid: int
    internal_date: datetime
    flags: tuple[str, ...]
    size: int
    message_id: str
    subject: str
    from_name: str
    from_address: str
    to: tuple[RemoteAddress, ...] = ()
    cc: tuple[RemoteAddress, ...] = ()
    has_attachment: bool = False
    in_reply_to: str = ""
    references: tuple[str, ...] = ()
    snippet: str = ""


@dataclass
class FetchPage:
    """一页增量/快照结果。`complete=True` 表示这已是该范围最后一页。"""

    folder: str
    uidvalidity: int
    uidnext: int
    messages: list[RemoteMessageSummary] = field(default_factory=list)
    highest_uid: int = 0
    complete: bool = False


@dataclass
class ProviderProbe:
    """连接探测结果。`code` 取值：auth_failed/network/timeout/protocol/config。"""

    ok: bool
    error: str = ""
    code: str = ""
    folders: list[RemoteFolder] = field(default_factory=list)
    capabilities: dict = field(default_factory=dict)


@dataclass(frozen=True)
class OutgoingAttachment:
    filename: str
    content_type: str
    data: bytes


@dataclass
class OutgoingMessage:
    from_address: str
    to: tuple[RemoteAddress, ...] = ()
    cc: tuple[RemoteAddress, ...] = ()
    bcc: tuple[RemoteAddress, ...] = ()
    subject: str = ""
    body_text: str = ""
    body_html: str = ""
    headers: dict[str, str] = field(default_factory=dict)
    attachments: tuple[OutgoingAttachment, ...] = ()


@dataclass
class SendReceipt:
    message_id: str
    accepted: tuple[str, ...] = ()
    refused: tuple[str, ...] = ()
    detail: str = ""


@dataclass
class MailCredentialSecret:
    """Provider 需要的凭据。

    `password`：授权码/应用专用密码（password 认证）；
    `access_token` / `refresh_token` / `expires_at`：OAuth2（Gmail/Outlook）。
    """

    auth_type: str = MAIL_AUTH_PASSWORD
    password: str = ""
    refresh_token: str = ""
    access_token: str = ""
    expires_at: datetime | None = None
    oauth_provider: str = ""


class MailProviderError(Exception):
    """Provider 统一异常：`retryable` 决定同步是否还能继续重试。"""

    def __init__(self, message: str, *, retryable: bool = False, code: str = "provider_error"):
        super().__init__(message)
        self.message = message
        self.retryable = retryable
        self.code = code


class MailProvider(ABC):
    """邮箱 Provider 抽象：协议差异（IMAP 主机 / OAuth / QQ/163 的 ID 命令）留在适配器内。"""

    #: 由 build_provider 在 OAuth 令牌刷新后挂上，调用方据此安全落库。
    updated_credential: MailCredentialSecret | None = None
    #: 适配器名（qq/163/imap/gmail/outlook），仅用于日志与诊断。
    provider_name = ""

    @abstractmethod
    def test_connection(self) -> ProviderProbe:
        """探测连接与认证；不抛协议异常，失败信息收在 ProviderProbe 里。"""

    @abstractmethod
    def list_folders(self) -> list[RemoteFolder]:
        """列出远端文件夹与 UIDVALIDITY/UIDNEXT。"""

    @abstractmethod
    def fetch_page(
        self,
        folder: RemoteFolder,
        *,
        since_uid: int = 0,
        since_date: datetime | None = None,
        limit: int = 200,
    ) -> FetchPage:
        """按 UID（或日期）取一页邮件头；`complete` 必须如实反映是否还有下一页。"""

    @abstractmethod
    def fetch_raw(self, folder_name: str, uid: int) -> bytes:
        """取完整 RFC822 字节（读取用 BODY.PEEK[]，不改已读状态）。"""

    @abstractmethod
    def set_flags(
        self,
        folder_name: str,
        uid: int,
        *,
        add: frozenset[str] = frozenset(),
        remove: frozenset[str] = frozenset(),
    ) -> None:
        """远端标志同步（已读 / 星标 / 草稿）。"""

    def append(self, folder_name: str, raw: bytes, *, flags: frozenset[str] = frozenset()) -> None:
        """把本地已发送副本追加到远端文件夹（可选能力，默认不支持）。"""
        raise MailProviderError(
            "当前邮箱不支持保存已发送副本", retryable=False, code="append_unsupported"
        )

    def move(self, folder_name: str, uid: int, dest_folder_name: str) -> None:
        """把一封邮件从源文件夹移动到目标文件夹（可选能力，默认不支持）。"""
        raise MailProviderError("当前邮箱不支持移动邮件", retryable=False, code="move_unsupported")

    @abstractmethod
    def send(self, message: OutgoingMessage) -> SendReceipt:
        """通过 SMTP 发送一封邮件。"""

    @abstractmethod
    def close(self) -> None:
        """释放连接；必须幂等且不抛异常。"""


__all__ = [
    "FetchPage",
    "MAIL_FLAG_DRAFT",
    "MAIL_FLAG_FLAGGED",
    "MAIL_FLAG_SEEN",
    "MailCredentialSecret",
    "MailProvider",
    "MailProviderError",
    "OutgoingAttachment",
    "OutgoingMessage",
    "ProviderProbe",
    "RemoteAddress",
    "RemoteFolder",
    "RemoteMessageSummary",
    "SendReceipt",
]
