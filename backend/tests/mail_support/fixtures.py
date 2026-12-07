# SPDX-License-Identifier: Apache-2.0
"""邮件中心测试夹具：虚构账户、真实 MIME 邮件构造器、可复现场景种子。

所有域名一律 example.test（保留测试域，永不对应真实邮箱）；姓名/公司均为虚构。
AI 不参与：数据是字节级真实 MIME，走真实 IMAP/SMTP 协议进入 Provider。

提供：
- FakeAccount / DEFAULT_ACCOUNTS / SMTP_ACCOUNTS：两个虚构账户（QQ 风格与 Gmail 风格）。
- register_imap_accounts / register_smtp_accounts：把账户注册进本地测试服务。
- build_email：构造带 To/Cc、In-Reply-To、HTML、附件的真实 RFC822 字节。
- build_broken_mime：故意破坏边界的坏 MIME 邮件。
- seed_standard / seed_second_account / seed_bulk：把场景写入本地 IMAP，并返回
  SeedResult（label -> uid / message-id / 期望标志），供同步与对账断言。
"""

from __future__ import annotations

import datetime as dt
import email.policy
import uuid
from dataclasses import dataclass, field
from email.header import Header
from email.message import EmailMessage
from email.utils import format_datetime, formataddr, make_msgid

from .imap_server import LocalImapServer
from .smtp_server import LocalSmtpServer, SmtpAccount

TEST_DOMAIN = "example.test"


@dataclass(frozen=True)
class FakeAccount:
    """一个虚构邮箱账户（同时具备 IMAP 授权码与 OAuth2 令牌）。"""

    address: str
    display_name: str
    password: str
    oauth_token: str

    @property
    def imap_credentials(self) -> tuple[str, str]:
        return self.address, self.password

    @property
    def smtp_credentials(self) -> tuple[str, str]:
        return self.address, self.password

    def imap_account(self):
        from .imap_server import ImapAccount

        return ImapAccount(
            address=self.address,
            password=self.password,
            oauth_token=self.oauth_token,
            display_name=self.display_name,
        )


JOBSEEKER = FakeAccount(
    address="jobseeker@qq.example.test",
    display_name="求职者小周",
    password="test-auth-code-qq",
    oauth_token="test-oauth-token-qq",
)
CAREER = FakeAccount(
    address="career@gmail.example.test",
    display_name="求职者备用",
    password="test-auth-code-gmail",
    oauth_token="test-oauth-token-gmail",
)
DEFAULT_ACCOUNTS = (JOBSEEKER, CAREER)
SMTP_ACCOUNTS = (
    SmtpAccount(address=JOBSEEKER.address, password=JOBSEEKER.password),
    SmtpAccount(address=CAREER.address, password=CAREER.password),
)


def register_imap_accounts(server: LocalImapServer, accounts=DEFAULT_ACCOUNTS) -> None:
    for account in accounts:
        server.add_account(account.imap_account())


def register_smtp_accounts(server: LocalSmtpServer, accounts=DEFAULT_ACCOUNTS) -> None:
    for account in accounts:
        server.add_account(SmtpAccount(address=account.address, password=account.password))


@dataclass(frozen=True)
class Attachment:
    filename: str
    content_type: str
    data: bytes

    @classmethod
    def pdf(cls, filename: str, data: bytes | None = None) -> Attachment:
        return cls(filename=filename, content_type="application/pdf", data=data or fake_pdf_bytes())

    @classmethod
    def docx(cls, filename: str, data: bytes | None = None) -> Attachment:
        return cls(
            filename=filename,
            content_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            data=data or fake_docx_bytes(),
        )


def fake_pdf_bytes(label: str = "fixture") -> bytes:
    body = f"%PDF-1.4\n% ResumeForge test fixture: {label}\n%%EOF\n".encode()
    return body


def fake_docx_bytes(label: str = "fixture") -> bytes:
    return b"PK\x03\x04" + f"ResumeForge test docx fixture {label}".encode() + b"\x00" * 16


def _format_addresses(values: list[str | tuple[str, str]]) -> str:
    parts: list[str] = []
    for value in values:
        if isinstance(value, tuple):
            name, address = value
            parts.append(formataddr((name, address)))
        else:
            parts.append(value)
    return ", ".join(parts)


def build_email(
    *,
    from_address: str,
    to: list[str | tuple[str, str]],
    subject: str,
    from_name: str = "",
    cc: list[str | tuple[str, str]] | None = None,
    bcc: list[str | tuple[str, str]] | None = None,
    text: str = "",
    html: str = "",
    date: dt.datetime | None = None,
    message_id: str = "",
    in_reply_to: str = "",
    references: list[str] | None = None,
    attachments: list[Attachment] | None = None,
    extra_headers: dict[str, str] | None = None,
) -> bytes:
    """构造一封真实 RFC822 邮件（CRLF 输出）。"""
    message = EmailMessage()
    message["From"] = formataddr((from_name, from_address)) if from_name else from_address
    message["To"] = _format_addresses(to)
    if cc:
        message["Cc"] = _format_addresses(cc)
    if bcc:
        message["Bcc"] = _format_addresses(bcc)
    message["Subject"] = subject
    message["Message-ID"] = message_id or make_msgid(domain=f"fixture.{TEST_DOMAIN}")
    message["Date"] = format_datetime(date or dt.datetime.now(dt.UTC))
    if in_reply_to:
        message["In-Reply-To"] = in_reply_to
    if references:
        message["References"] = " ".join(references)
    for name, value in (extra_headers or {}).items():
        message[name] = value
    message.set_content(text or " ")
    if html:
        message.add_alternative(html, subtype="html")
    for attachment in attachments or []:
        maintype, _, subtype = attachment.content_type.partition("/")
        message.add_attachment(
            attachment.data, maintype=maintype, subtype=subtype, filename=attachment.filename
        )
    return message.as_bytes(policy=email.policy.SMTP)


def build_broken_mime(
    *,
    from_address: str,
    to_address: str,
    subject: str = "坏 MIME 测试邮件",
    date: dt.datetime | None = None,
    message_id: str = "",
) -> bytes:
    """故意破坏 multipart 边界：单封解析失败/产生 defects，但整个同步不能崩。"""
    when = format_datetime(date or dt.datetime.now(dt.UTC))
    encoded_subject = Header(subject, "utf-8").encode()
    lines = [
        f"From: {from_address}",
        f"To: {to_address}",
        f"Subject: {encoded_subject}",
        f"Date: {when}",
        f"Message-ID: {message_id or '<broken-' + uuid.uuid4().hex[:8] + '@fixture.example.test>'}",
        "MIME-Version: 1.0",
        'Content-Type: multipart/mixed; boundary="BROKEN-BOUNDARY"',
        "",
        "--BROKEN-BOUNDARY",
        "Content-Type: text/plain; charset=utf-8",
        "",
        "这是一封边界写错的坏 MIME 邮件。",
        "--WRONG-BOUNDARY",
        "Content-Type: text/plain",
        "",
        "这一段的边界缺失，解析器会产生 defects。",
        "",
    ]
    return "\r\n".join(lines).encode("utf-8")


@dataclass
class SeedResult:
    """场景种子结果：label -> uid / message-id / 期望标志。"""

    account: FakeAccount
    now: dt.datetime
    folder_uids: dict[str, dict[str, int]] = field(default_factory=dict)
    message_ids: dict[str, str] = field(default_factory=dict)
    flags: dict[str, tuple[str, ...]] = field(default_factory=dict)
    days_ago: dict[str, int] = field(default_factory=dict)

    def uid(self, label: str, folder: str = "INBOX") -> int:
        return self.folder_uids[folder][label]

    def message_id_of(self, label: str) -> str:
        return self.message_ids[label]

    def labels(self, folder: str = "INBOX") -> list[str]:
        return list(self.folder_uids.get(folder, {}))

    def count(self, folder: str = "INBOX") -> int:
        return len(self.folder_uids.get(folder, {}))

    def within_90(self, folder: str = "INBOX") -> set[str]:
        return {label for label in self.labels(folder) if self.days_ago.get(label, 0) <= 90}

    def older_than_90(self, folder: str = "INBOX") -> set[str]:
        return {label for label in self.labels(folder) if self.days_ago.get(label, 0) > 90}


@dataclass(frozen=True)
class _SeedMessage:
    label: str
    days_ago: int
    kwargs: dict
    flags: tuple[str, ...] = ()


def _seed_one(
    server: LocalImapServer,
    account: FakeAccount,
    folder: str,
    seed: _SeedMessage,
    now: dt.datetime,
    result: SeedResult,
) -> None:
    date = now - dt.timedelta(days=seed.days_ago)
    kwargs = dict(seed.kwargs)
    kwargs.setdefault("date", date)
    if "message_id" not in kwargs:
        kwargs["message_id"] = f"<{seed.label}.{uuid.uuid4().hex[:8]}@fixture.{TEST_DOMAIN}>"
    raw = (
        build_broken_mime(**_broken_kwargs(kwargs))
        if seed.label.startswith("broken")
        else build_email(**kwargs)
    )
    uid = server.append(account.address, folder, raw, flags=seed.flags, internal_date=date)
    result.folder_uids.setdefault(folder, {})[seed.label] = uid
    result.message_ids[seed.label] = kwargs["message_id"]
    result.flags[seed.label] = seed.flags
    result.days_ago[seed.label] = seed.days_ago


def _broken_kwargs(kwargs: dict) -> dict:
    return {
        "from_address": kwargs["from_address"],
        "to_address": kwargs["to"][0] if isinstance(kwargs["to"], list) else kwargs["to"],
        "subject": kwargs.get("subject", "坏 MIME 测试邮件"),
        "date": kwargs.get("date"),
        "message_id": kwargs.get("message_id", ""),
    }


def seed_standard(
    server: LocalImapServer, account: FakeAccount = JOBSEEKER, *, now: dt.datetime | None = None
) -> SeedResult:
    """写入标准场景：90 天内外的收件、多人收件、HTML/XSS、附件、坏 MIME、已发送回复、草稿、归档。"""
    current = now or dt.datetime.now(dt.UTC).replace(microsecond=0)
    result = SeedResult(account=account, now=current)
    hr_thread_root = "<interview-001@fixture.example.test>"
    inbox = [
        _SeedMessage(
            "external_reply",
            2,
            {
                "from_address": "hr@acme.example.test",
                "from_name": "王敏",
                "to": [account.address],
                "subject": "Re: 应聘后端工程师 - 面试安排",
                "text": "你好，我们已收到你的简历，想约你本周四下午三点线上面试。",
                "in_reply_to": "<app-001@fixture.example.test>",
                "references": ["<app-001@fixture.example.test>"],
                "message_id": "<interview-001@acme.example.test>",
            },
        ),
        _SeedMessage(
            "multi_recipient",
            5,
            {
                "from_address": "talent@acme.example.test",
                "from_name": "李蕾",
                "to": [account.address, CAREER.address],
                "cc": [("导师 赵一", "mentor@acme.example.test")],
                "subject": "面试邀请：后端工程师（二面）",
                "text": "二面安排在下周一上午十点，请确认。",
                "message_id": "<interview-002@acme.example.test>",
            },
        ),
        _SeedMessage(
            "single_recipient",
            8,
            {
                "from_address": "recruiter@beta.example.test",
                "from_name": "陈默",
                "to": [account.address],
                "subject": "笔试通知：后端工程师",
                "text": "请于周五前完成在线笔试。",
            },
        ),
        _SeedMessage(
            "html_xss",
            12,
            {
                "from_address": "news@gamma.example.test",
                "from_name": "招聘日报",
                "to": [account.address],
                "subject": "本周岗位汇总",
                "text": "纯文本版本：本周岗位汇总。",
                "html": (
                    "<p>本周岗位汇总</p>"
                    "<script>alert('xss')</script>"
                    '<img src="https://tracker.example.test/pixel.png" '
                    "onerror=\"alert('img-xss')\">"
                    "<a href=\"javascript:alert('link-xss')\">点我领offer</a>"
                ),
            },
        ),
        _SeedMessage(
            "attachment_pdf",
            18,
            {
                "from_address": "noreply@delta.example.test",
                "to": [account.address],
                "subject": "岗位说明书附件",
                "text": "附件为岗位说明书，请查收。",
                "attachments": [Attachment.pdf("岗位说明.pdf", fake_pdf_bytes("岗位说明"))],
            },
        ),
        _SeedMessage(
            "starred_read",
            25,
            {
                "from_address": "hr@epsilon.example.test",
                "from_name": "周晴",
                "to": [account.address],
                "subject": "面试反馈（已读星标）",
                "text": "反馈已给出，整体不错。",
            },
            flags=("\\Seen", "\\Flagged"),
        ),
        _SeedMessage(
            "broken_mime",
            40,
            {
                "from_address": "hr@zeta.example.test",
                "to": [account.address],
                "subject": "坏 MIME 测试邮件",
                "text": "不会进入正文，只验证同步不崩。",
            },
        ),
        _SeedMessage(
            "boundary_89",
            89,
            {
                "from_address": "hr@eta.example.test",
                "to": [account.address],
                "subject": "90 天窗口内边界邮件",
                "text": "89 天前，属于首次同步窗口。",
            },
            flags=("\\Seen",),
        ),
        _SeedMessage(
            "older_than_90",
            120,
            {
                "from_address": "no-reply@theta.example.test",
                "to": [account.address],
                "subject": "自动回复：已收到",
                "text": "120 天前，不应进入首次同步窗口。",
            },
            flags=("\\Seen",),
        ),
    ]
    for message in inbox:
        _seed_one(server, account, "INBOX", message, current, result)
    sent = [
        _SeedMessage(
            "sent_reply",
            3,
            {
                "from_address": account.address,
                "from_name": account.display_name,
                "to": [("王敏", "hr@acme.example.test")],
                "subject": "Re: 应聘后端工程师 - 面试安排",
                "text": "好的，本周四下午三点我可以在线面试。",
                "in_reply_to": hr_thread_root,
                "references": ["<app-001@fixture.example.test>", hr_thread_root],
            },
        ),
        _SeedMessage(
            "sent_initial",
            130,
            {
                "from_address": account.address,
                "from_name": account.display_name,
                "to": [("王敏", "hr@acme.example.test")],
                "subject": "应聘后端工程师 - 张三",
                "text": "附件为我的简历，期待回复。",
                "attachments": [Attachment.pdf("张三-后端工程师.pdf", fake_pdf_bytes("sent"))],
            },
        ),
    ]
    for message in sent:
        _seed_one(server, account, "Sent", message, current, result)
    _seed_one(
        server,
        account,
        "Drafts",
        _SeedMessage(
            "draft_one",
            1,
            {
                "from_address": account.address,
                "to": [("王敏", "hr@acme.example.test")],
                "subject": "Re: 面试确认",
                "text": "草稿：确认周四下午三点的面试。",
            },
            flags=("\\Draft", "\\Seen"),
        ),
        current,
        result,
    )
    _seed_one(
        server,
        account,
        "Archive",
        _SeedMessage(
            "archived_job",
            50,
            {
                "from_address": "hr@iota.example.test",
                "to": [account.address],
                "subject": "归档：历史面试通知",
                "text": "历史邮件，已归档。",
            },
            flags=("\\Seen",),
        ),
        current,
        result,
    )
    return result


def seed_second_account(
    server: LocalImapServer, account: FakeAccount = CAREER, *, now: dt.datetime | None = None
) -> SeedResult:
    """第二个账户的场景：多账户统一视图 / 回复原账户 / 账户隔离。"""
    current = now or dt.datetime.now(dt.UTC).replace(microsecond=0)
    result = SeedResult(account=account, now=current)
    inbox = [
        _SeedMessage(
            "career_external_reply",
            6,
            {
                "from_address": "talent@epsilon.example.test",
                "from_name": "孙悦",
                "to": [account.address],
                "subject": "Re: 数据分析师应聘",
                "text": "你的经历很匹配，想约一面。",
                "in_reply_to": "<career-app-001@fixture.example.test>",
                "message_id": "<career-interview-001@epsilon.example.test>",
            },
        ),
        _SeedMessage(
            "career_multi_to_both",
            9,
            {
                "from_address": "hr@acme.example.test",
                "from_name": "王敏",
                "to": [JOBSEEKER.address, account.address],
                "subject": "面试安排（两位候选人都请确认）",
                "text": "请两位分别确认面试时间。",
            },
        ),
        _SeedMessage(
            "career_older_than_90",
            150,
            {
                "from_address": "no-reply@theta.example.test",
                "to": [account.address],
                "subject": "很久以前的自动回复",
                "text": "150 天前，首次同步窗口外。",
            },
            flags=("\\Seen",),
        ),
    ]
    for message in inbox:
        _seed_one(server, account, "INBOX", message, current, result)
    _seed_one(
        server,
        account,
        "Sent",
        _SeedMessage(
            "career_sent",
            7,
            {
                "from_address": account.address,
                "from_name": account.display_name,
                "to": [("孙悦", "talent@epsilon.example.test")],
                "subject": "Re: 数据分析师应聘",
                "text": "感谢回复，我周五上午方便。",
                "in_reply_to": "<career-interview-001@epsilon.example.test>",
            },
        ),
        current,
        result,
    )
    return result


def seed_bulk(
    server: LocalImapServer,
    address: str,
    count: int,
    *,
    folder: str = "INBOX",
    now: dt.datetime | None = None,
    flags: tuple[str, ...] = (),
) -> list[int]:
    """批量灌入邮件（分页/增量同步用例）：返回 uid 列表。"""
    current = now or dt.datetime.now(dt.UTC).replace(microsecond=0)
    uids: list[int] = []
    for index in range(count):
        date = current - dt.timedelta(minutes=index)
        raw = build_email(
            from_address=f"bulk{index % 3}@bulk.example.test",
            from_name=f"批量发件人{index}",
            to=[address],
            subject=f"批量同步测试邮件 {index + 1}",
            text=f"这是第 {index + 1} 封批量测试邮件。",
            date=date,
            message_id=f"<bulk-{uuid.uuid4().hex[:10]}@fixture.{TEST_DOMAIN}>",
        )
        uids.append(server.append(address, folder, raw, flags=flags, internal_date=date))
    return uids


def make_account_server_pair(accounts=DEFAULT_ACCOUNTS):
    """便捷构造：同时启动 IMAP/SMTP 并注册账户，返回 contextmanager。"""
    import contextlib

    @contextlib.contextmanager
    def _manager():
        with LocalImapServer() as imap, LocalSmtpServer(accounts=SMTP_ACCOUNTS) as smtp:
            register_imap_accounts(imap, accounts)
            yield imap, smtp

    return _manager()
