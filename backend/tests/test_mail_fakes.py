# SPDX-License-Identifier: Apache-2.0
"""邮件中心单测共用假件：FakeProvider 与账户/原始邮件构造器。

本文件**不包含用例**（pytest 收集到空文件也不会失败），只提供其它
`test_mail_*.py` import 的辅助对象。FakeProvider 实现完整 `MailProvider` 契约，
通过可注入的"分页失败/发送失败/标志失败"开关模拟同步的失败路径——与真实网络
无关，全部离线。
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from email.message import EmailMessage
from email.utils import format_datetime, make_msgid

from app.models.mail_account import MailAccount
from app.models.profile import utcnow
from app.services.mail.common import to_naive_utc
from app.services.mail.provider.base import (
    FetchPage,
    MailCredentialSecret,
    MailProvider,
    MailProviderError,
    OutgoingMessage,
    ProviderProbe,
    RemoteFolder,
    SendReceipt,
)
from app.services.mail.provider.imap_message import summary_from_header
from app.services.mail.provider.presets import folder_role_from_name


class FakeStored:
    """一封假邮件：原始字节 + 远端标志 + INTERNALDATE。"""

    def __init__(self, raw: bytes, *, internal_date: datetime, flags: set[str]) -> None:
        self.raw = raw
        self.internal_date = to_naive_utc(internal_date) or internal_date
        self.flags = set(flags)


class FakeProvider(MailProvider):
    """内存版 Provider：覆盖分页 / UIDVALIDITY / 标志 / APPEND / 发送的失败注入。"""

    provider_name = "fake"

    def __init__(self) -> None:
        self.folders: dict[str, dict] = {}
        self.messages: dict[str, dict[int, FakeStored]] = {}
        self.page_calls: list[dict] = []
        self.fail_page_at: int | None = None
        self.fail_set_flags = False
        self.send_error: MailProviderError | None = None
        self.append_error: MailProviderError | None = None
        self.fail_raw_uids: set[int] = set()
        self.flag_calls: list[dict] = []
        self.appended: list[tuple[str, bytes, frozenset]] = []
        self.sent_messages: list[OutgoingMessage] = []
        self.raw_fetches: list[tuple[str, int]] = []
        self.closed = False
        self._next_uid = 1

    # ===== 造数据 =====

    def add_folder(
        self, name: str, *, role: str = "", uidvalidity: int = 1, uidnext: int = 0
    ) -> None:
        self.folders[name] = {
            "role": role or folder_role_from_name(name),
            "uidvalidity": uidvalidity,
            "uidnext": uidnext,
        }
        self.messages.setdefault(name, {})

    def add_message(
        self,
        folder: str,
        raw: bytes,
        *,
        internal_date: datetime | None = None,
        flags: tuple[str, ...] = (),
        uid: int | None = None,
    ) -> int:
        if folder not in self.folders:
            self.add_folder(folder)
        assigned = int(uid if uid is not None else self._next_uid)
        self._next_uid = max(self._next_uid, assigned + 1)
        self.messages[folder][assigned] = FakeStored(
            raw, internal_date=internal_date or utcnow(), flags=set(flags)
        )
        return assigned

    def remove_message(self, folder: str, uid: int) -> None:
        self.messages[folder].pop(uid, None)

    def bump_uidvalidity(self, folder: str, *, clear: bool = True) -> int:
        info = self.folders[folder]
        info["uidvalidity"] = int(info["uidvalidity"]) + 1
        if clear:
            self.messages[folder] = {}
        return int(info["uidvalidity"])

    # ===== MailProvider 契约 =====

    def test_connection(self) -> ProviderProbe:
        return ProviderProbe(ok=True, folders=self.list_folders(), capabilities={"imap": True})

    def list_folders(self) -> list[RemoteFolder]:
        result: list[RemoteFolder] = []
        for name, info in self.folders.items():
            stored = self.messages.get(name, {})
            unread = sum(1 for item in stored.values() if "\\Seen" not in item.flags)
            uidnext = max(stored, default=0) + 1
            result.append(
                RemoteFolder(
                    name=name,
                    display_name=name,
                    role=str(info["role"]),
                    uidvalidity=int(info["uidvalidity"]),
                    uidnext=int(info.get("uidnext") or uidnext),
                    message_count=len(stored),
                    unread_count=unread,
                )
            )
        return result

    def fetch_page(
        self,
        folder: RemoteFolder,
        *,
        since_uid: int = 0,
        since_date: datetime | None = None,
        limit: int = 200,
    ) -> FetchPage:
        self.page_calls.append(
            {
                "folder": folder.name,
                "since_uid": since_uid,
                "since_date": since_date,
                "limit": limit,
            }
        )
        if self.fail_page_at is not None and len(self.page_calls) >= self.fail_page_at:
            raise MailProviderError("模拟分页中断", retryable=True, code="protocol")
        since_date_naive = to_naive_utc(since_date)
        stored = self.messages.get(folder.name, {})
        uids = sorted(uid for uid in stored if uid > since_uid)
        if since_date_naive is not None:
            uids = [uid for uid in uids if stored[uid].internal_date >= since_date_naive]
        page = uids[: max(1, limit)]
        summaries = []
        for uid in page:
            item = stored[uid]
            metadata = {
                "flags": tuple(item.flags),
                "size": len(item.raw),
                "internal_date": item.internal_date,
            }
            summaries.append(summary_from_header(uid, metadata, item.raw))
        info = self.folders[folder.name]
        return FetchPage(
            folder=folder.name,
            uidvalidity=int(info["uidvalidity"]),
            uidnext=max(stored, default=0) + 1,
            messages=summaries,
            highest_uid=max(page, default=since_uid),
            complete=len(uids) <= len(page),
        )

    def fetch_raw(self, folder_name: str, uid: int) -> bytes:
        self.raw_fetches.append((folder_name, int(uid)))
        if int(uid) in self.fail_raw_uids:
            raise MailProviderError("模拟正文拉取失败", retryable=True, code="network")
        try:
            return self.messages[folder_name][int(uid)].raw
        except KeyError as exc:
            raise MailProviderError("服务器上已找不到这封邮件", code="message_missing") from exc

    def set_flags(
        self,
        folder_name: str,
        uid: int,
        *,
        add: frozenset[str] = frozenset(),
        remove: frozenset[str] = frozenset(),
    ) -> None:
        self.flag_calls.append(
            {"folder": folder_name, "uid": int(uid), "add": set(add), "remove": set(remove)}
        )
        if self.fail_set_flags:
            raise MailProviderError("模拟标志更新失败", retryable=True, code="network")
        stored = self.messages[folder_name][int(uid)]
        stored.flags.update(add)
        stored.flags.difference_update(remove)

    def append(self, folder_name: str, raw: bytes, *, flags: frozenset[str] = frozenset()) -> None:
        if self.append_error is not None:
            raise self.append_error
        self.appended.append((folder_name, raw, flags))

    def send(self, message: OutgoingMessage) -> SendReceipt:
        if self.send_error is not None:
            raise self.send_error
        self.sent_messages.append(message)
        recipients = tuple(
            item.address for item in (*message.to, *message.cc, *message.bcc) if item.address
        )
        message_id = message.headers.get("Message-ID") or make_msgid(domain="fake.example.test")
        return SendReceipt(message_id=message_id, accepted=recipients)

    def close(self) -> None:
        self.closed = True


def fake_provider() -> FakeProvider:
    provider = FakeProvider()
    for name in ("INBOX", "Sent", "Drafts", "Archive"):
        provider.add_folder(name)
    return provider


def make_raw(
    *,
    from_address: str = "hr@acme.example.test",
    from_name: str = "",
    to: tuple[str, ...] = ("me@example.test",),
    cc: tuple[str, ...] = (),
    subject: str = "面试邀请：后端工程师",
    text: str = "想约你本周四下午三点线上面试。",
    html: str = "",
    message_id: str = "",
    in_reply_to: str = "",
    references: tuple[str, ...] = (),
    date: datetime | None = None,
    attachments: tuple[tuple[str, str, bytes], ...] = (),
) -> bytes:
    parsed_id = message_id or make_msgid(domain="fixture.example.test")
    parsed_id = parsed_id if parsed_id.startswith("<") else f"<{parsed_id}>"
    message = EmailMessage()
    message["From"] = f"{from_name} <{from_address}>" if from_name else from_address
    message["To"] = ", ".join(to)
    if cc:
        message["Cc"] = ", ".join(cc)
    message["Subject"] = subject
    message["Message-ID"] = parsed_id
    message["Date"] = format_datetime(date or datetime.now(UTC))
    if in_reply_to:
        message["In-Reply-To"] = in_reply_to
    if references:
        message["References"] = " ".join(references)
    message.set_content(text or " ")
    if html:
        message.add_alternative(html, subtype="html")
    for filename, content_type, data in attachments:
        maintype, _, subtype = content_type.partition("/")
        message.add_attachment(data, maintype=maintype, subtype=subtype, filename=filename)
    return message.as_bytes()


def make_account(
    db,
    *,
    email_address: str = "me@example.test",
    provider: str = "imap",
    status: str = "active",
    remember_password: str = "",
    last_sync_at: datetime | None = None,
) -> MailAccount:
    from app.models.mail_account import MAIL_ACCOUNT_ACTIVE
    from app.services.mail.common import dataset_key

    account = MailAccount(
        dataset_key=dataset_key(),
        provider=provider,
        email_address=email_address,
        display_name="测试账户",
        auth_type="password",
        status=status or MAIL_ACCOUNT_ACTIVE,
        settings={
            "imap_host": "imap.fake.example.test",
            "imap_port": 993,
            "imap_security": "ssl",
            "smtp_host": "smtp.fake.example.test",
            "smtp_port": 465,
            "smtp_security": "ssl",
        },
        sync_options={"first_sync_days": 90},
        last_sync_at=last_sync_at,
    )
    db.add(account)
    db.commit()
    db.refresh(account)
    return account


def fake_credential(password: str = "auth-code") -> MailCredentialSecret:
    return MailCredentialSecret(auth_type="password", password=password)


def days_ago(days: int) -> datetime:
    return utcnow() - timedelta(days=days)
