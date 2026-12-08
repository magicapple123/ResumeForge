# SPDX-License-Identifier: Apache-2.0
"""本地 SMTP 测试服务与夹具场景的单测：真实协议收发 + 夹具断言。

这些用例不依赖 app / 数据库；用标准库 smtplib 连随机端口，证明测试服务本身
与 `tests.mail_support` 的夹具可用于 Provider 集成测试。
IMAP 侧的同批用例在 `test_mail_support_server.py`（拆开只是为了守住 500 行预算）。
"""

from __future__ import annotations

import datetime as dt
import email
import email.policy
import smtplib

import pytest
from tests.mail_support import (
    CAREER,
    JOBSEEKER,
    SMTP_ACCOUNTS,
    Attachment,
    LocalImapServer,
    LocalSmtpServer,
    build_broken_mime,
    build_email,
    fake_pdf_bytes,
    make_account_server_pair,
    register_imap_accounts,
    seed_bulk,
    seed_second_account,
    seed_standard,
)

NOW = dt.datetime(2026, 12, 7, 12, 0, tzinfo=dt.UTC)


def _smtp_login(server: LocalSmtpServer, account=JOBSEEKER) -> smtplib.SMTP:
    client = smtplib.SMTP(server.host, server.port, timeout=10)
    client.login(*account.smtp_credentials)
    return client


def test_smtp_auth_and_capture_with_attachment():
    raw = build_email(
        from_address=JOBSEEKER.address,
        from_name=JOBSEEKER.display_name,
        to=[("王敏", "hr@acme.example.test")],
        cc=[("导师 赵一", "mentor@acme.example.test")],
        subject="回复：面试确认",
        text="确认参加本周四下午三点的线上面试。",
        attachments=[Attachment.pdf("张三-后端工程师.pdf", fake_pdf_bytes("cv"))],
        date=NOW,
        in_reply_to="<interview-001@acme.example.test>",
    )
    with LocalSmtpServer(accounts=SMTP_ACCOUNTS) as server:
        client = _smtp_login(server)
        try:
            refused = client.sendmail(
                JOBSEEKER.address, ["hr@acme.example.test", "mentor@acme.example.test"], raw
            )
            assert refused == {}
        finally:
            client.quit()
        captured = server.wait_for_message()
        assert captured.envelope_from == JOBSEEKER.address
        assert captured.rcpt_tos == ("hr@acme.example.test", "mentor@acme.example.test")
        assert captured.auth_user == JOBSEEKER.address
        assert captured.subject == "回复：面试确认"
        assert captured.in_reply_to == "<interview-001@acme.example.test>"
        assert (
            "张三-后端工程师.pdf",
            "application/pdf",
            fake_pdf_bytes("cv"),
        ) in captured.attachments()
        parsed = email.message_from_bytes(captured.raw, policy=email.policy.default)
        assert parsed["Cc"] is not None


def test_smtp_reject_recipient_and_transient_failure():
    raw = build_email(
        from_address=JOBSEEKER.address,
        to=["hr@acme.example.test"],
        subject="失败路径",
        text="x",
        date=NOW,
    )
    with LocalSmtpServer(accounts=SMTP_ACCOUNTS) as server:
        server.reject_recipients.add("blocked@acme.example.test")
        client = _smtp_login(server)
        try:
            with pytest.raises(smtplib.SMTPRecipientsRefused):
                client.sendmail(JOBSEEKER.address, ["blocked@acme.example.test"], raw)
            assert server.messages == []
            server.reject_next_data()
            with pytest.raises(smtplib.SMTPDataError):
                client.sendmail(JOBSEEKER.address, ["hr@acme.example.test"], raw)
            assert server.messages == []
            client.sendmail(JOBSEEKER.address, ["hr@acme.example.test"], raw)
        finally:
            client.quit()
        assert len(server.messages) == 1


def test_smtp_bad_credentials_rejected():
    with LocalSmtpServer(accounts=SMTP_ACCOUNTS) as server:
        client = smtplib.SMTP(server.host, server.port, timeout=10)
        try:
            with pytest.raises(smtplib.SMTPAuthenticationError):
                client.login(JOBSEEKER.address, "wrong-auth-code")
        finally:
            client.close()


def test_smtp_two_accounts_are_distinguishable():
    with LocalSmtpServer(accounts=SMTP_ACCOUNTS) as server:
        raw = build_email(
            from_address=CAREER.address,
            to=["talent@epsilon.example.test"],
            subject="来自第二个账户",
            text="x",
            date=NOW,
        )
        client = _smtp_login(server, CAREER)
        try:
            client.sendmail(CAREER.address, ["talent@epsilon.example.test"], raw)
        finally:
            client.quit()
        captured = server.wait_for_message()
        assert captured.auth_user == CAREER.address
        assert captured.envelope_from == CAREER.address


def test_fixture_seed_standard_contents():
    with LocalImapServer() as server:
        register_imap_accounts(server)
        seeded = seed_standard(server, JOBSEEKER, now=NOW)
        assert seeded.count("INBOX") == 9
        assert seeded.count("Sent") == 2
        assert seeded.count("Drafts") == 1
        assert seeded.count("Archive") == 1
        assert seeded.older_than_90("INBOX") == {"older_than_90"}
        assert len(seeded.within_90("INBOX")) == 8

        inbox = server.messages(JOBSEEKER.address, "INBOX")
        flagged = [message for message in inbox if "\\Flagged" in message.flags]
        assert len(flagged) == 1
        assert flagged[0].uid == seeded.uid("starred_read")

        html_raw = server.raw_message(JOBSEEKER.address, "INBOX", seeded.uid("html_xss"))
        html_message = email.message_from_bytes(html_raw, policy=email.policy.default)
        html_part = html_message.get_body(preferencelist=("html",))
        assert html_part is not None
        html_text = html_part.get_content()
        assert "<script>" in html_text
        assert "tracker.example.test" in html_text
        assert "javascript:" in html_text

        broken_raw = server.raw_message(JOBSEEKER.address, "INBOX", seeded.uid("broken_mime"))
        assert b"BROKEN-BOUNDARY" in broken_raw
        assert b"WRONG-BOUNDARY" in broken_raw

        reply_raw = server.raw_message(JOBSEEKER.address, "Sent", seeded.uid("sent_reply", "Sent"))
        parsed = email.message_from_bytes(reply_raw, policy=email.policy.default)
        assert parsed["In-Reply-To"] == "<interview-001@fixture.example.test>"
        assert (
            str(parsed["References"]).strip()
            == "<app-001@fixture.example.test> <interview-001@fixture.example.test>"
        )
        reply_html = server.raw_message(
            JOBSEEKER.address, "Sent", seeded.uid("sent_initial", "Sent")
        )
        assert b"application/pdf" in reply_html

        multi_raw = server.raw_message(JOBSEEKER.address, "INBOX", seeded.uid("multi_recipient"))
        multi = email.message_from_bytes(multi_raw, policy=email.policy.default)
        assert len(str(multi["To"]).split(",")) == 2
        assert "mentor@acme.example.test" in str(multi["Cc"])


def test_fixture_two_accounts_isolated():
    with LocalImapServer() as server:
        register_imap_accounts(server)
        first = seed_standard(server, JOBSEEKER, now=NOW)
        second = seed_second_account(server, CAREER, now=NOW)
        assert server.message_count(JOBSEEKER.address, "INBOX") == 9
        assert server.message_count(CAREER.address, "INBOX") == 3
        assert first.uid("external_reply") in [
            message.uid for message in server.messages(JOBSEEKER.address, "INBOX")
        ]
        assert second.uid("career_external_reply") in [
            message.uid for message in server.messages(CAREER.address, "INBOX")
        ]
        assert server.uidvalidity(JOBSEEKER.address, "INBOX") == 1
        assert server.uidvalidity(CAREER.address, "INBOX") == 1


def test_fixture_bulk_seed_for_pagination():
    with LocalImapServer() as server:
        register_imap_accounts(server)
        uids = seed_bulk(server, JOBSEEKER.address, 25, now=NOW)
        assert len(uids) == 25
        assert uids == sorted(uids)
        assert server.message_count(JOBSEEKER.address, "INBOX") == 25
        raw = server.raw_message(JOBSEEKER.address, "INBOX", uids[0])
        parsed = email.message_from_bytes(raw, policy=email.policy.default)
        assert str(parsed["Subject"]).startswith("批量同步测试邮件")


def test_broken_mime_fixture_and_build_email_roundtrip():
    raw = build_broken_mime(
        from_address="hr@zeta.example.test", to_address=JOBSEEKER.address, date=NOW
    )
    message = email.message_from_bytes(raw)
    assert message.is_multipart()
    built = build_email(
        from_address="hr@alpha.example.test",
        to=[JOBSEEKER.address],
        cc=[CAREER.address],
        subject="多收件人构造",
        text="正文",
        html='<p>HTML</p><img src="https://img.example.test/a.png">',
        attachments=[Attachment.pdf("说明.pdf")],
        date=NOW,
        message_id="<fixture-roundtrip@example.test>",
        in_reply_to="<root@example.test>",
    )
    parsed = email.message_from_bytes(built, policy=email.policy.default)
    assert parsed["Subject"] == "多收件人构造"
    assert parsed["Message-ID"] == "<fixture-roundtrip@example.test>"
    assert parsed["In-Reply-To"] == "<root@example.test>"
    assert parsed.is_multipart()
    assert any(part.get_filename() == "说明.pdf" for part in parsed.walk())


def test_random_ports_and_pairing_helper():
    with LocalImapServer() as first, LocalImapServer() as second:
        assert first.port > 0
        assert second.port > 0
        assert first.port != second.port
    with make_account_server_pair() as (imap, smtp):
        assert imap.port > 0
        assert smtp.port > 0
        assert imap.message_count(JOBSEEKER.address, "INBOX") == 0
