# SPDX-License-Identifier: Apache-2.0
"""邮件中心集成测试的本地真实 IMAP/SMTP 服务与夹具（子 Agent D 维护）。

对外入口（A 的集成测试直接 import 这一层）::

    from tests.mail_support import (
        LocalImapServer,
        LocalSmtpServer,
        ImapAccount,
        SmtpAccount,
        DEFAULT_ACCOUNTS,
        JOBSEEKER,
        CAREER,
        SMTP_ACCOUNTS,
        register_imap_accounts,
        register_smtp_accounts,
        build_email,
        build_broken_mime,
        Attachment,
        seed_standard,
        seed_second_account,
        seed_bulk,
        make_account_server_pair,
    )

最小接入示例::

    from tests.mail_support import LocalImapServer, LocalSmtpServer, DEFAULT_ACCOUNTS, \
        register_imap_accounts, seed_standard

    with LocalImapServer() as imap, LocalSmtpServer(accounts=...) as smtp:
        register_imap_accounts(imap)
        seeded = seed_standard(imap, DEFAULT_ACCOUNTS[0])
        # Provider 连接参数：host=imap.host, port=imap.port, ssl=False
        # 凭据：DEFAULT_ACCOUNTS[0].imap_credentials / .oauth_token
"""

from .fixtures import (
    CAREER,
    DEFAULT_ACCOUNTS,
    JOBSEEKER,
    SMTP_ACCOUNTS,
    Attachment,
    FakeAccount,
    SeedResult,
    build_broken_mime,
    build_email,
    fake_docx_bytes,
    fake_pdf_bytes,
    make_account_server_pair,
    register_imap_accounts,
    register_smtp_accounts,
    seed_bulk,
    seed_second_account,
    seed_standard,
)
from .imap_server import (
    ImapAccount,
    LocalImapServer,
    Mailbox,
    StoredMessage,
    format_internaldate,
)
from .smtp_server import CapturedMessage, LocalSmtpServer, SmtpAccount

__all__ = [
    "CAREER",
    "DEFAULT_ACCOUNTS",
    "JOBSEEKER",
    "SMTP_ACCOUNTS",
    "Attachment",
    "CapturedMessage",
    "FakeAccount",
    "ImapAccount",
    "LocalImapServer",
    "LocalSmtpServer",
    "Mailbox",
    "SeedResult",
    "SmtpAccount",
    "StoredMessage",
    "build_broken_mime",
    "build_email",
    "fake_docx_bytes",
    "fake_pdf_bytes",
    "format_internaldate",
    "make_account_server_pair",
    "register_imap_accounts",
    "register_smtp_accounts",
    "seed_bulk",
    "seed_second_account",
    "seed_standard",
]
