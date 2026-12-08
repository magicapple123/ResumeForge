# SPDX-License-Identifier: Apache-2.0
"""本地 IMAP 测试服务与夹具场景的单测：真实协议收发 + 夹具断言。

这些用例不依赖 app / 数据库；用标准库 imaplib 连随机端口，证明测试服务本身
与 `tests.mail_support` 的夹具可用于 Provider 集成测试。
SMTP 侧的同批用例在 `test_mail_support_smtp.py`（拆开只是为了守住 500 行预算）。
"""

from __future__ import annotations

import datetime as dt
import imaplib
import threading

import pytest
from tests.mail_support import (
    JOBSEEKER,
    LocalImapServer,
    build_email,
    register_imap_accounts,
    seed_standard,
)

NOW = dt.datetime(2026, 12, 7, 12, 0, tzinfo=dt.UTC)


def _imap_login(server: LocalImapServer, account=JOBSEEKER) -> imaplib.IMAP4:
    client = imaplib.IMAP4(server.host, server.port, timeout=10)
    typ, _ = client.login(*account.imap_credentials)
    assert typ == "OK"
    return client


def _flatten(data) -> bytes:
    chunks: list[bytes] = []
    for part in data:
        if isinstance(part, tuple):
            chunks.extend(item for item in part if isinstance(item, bytes))
        elif isinstance(part, bytes):
            chunks.append(part)
    return b"".join(chunks)


def _fetch_blob(
    client: imaplib.IMAP4,
    sequence: str = "1:*",
    items: str = "(UID FLAGS INTERNALDATE RFC822.SIZE BODY.PEEK[HEADER])",
) -> bytes:
    typ, data = client.uid("FETCH", sequence, items)
    assert typ == "OK"
    return _flatten(data)


def _seeded_server() -> tuple[LocalImapServer, object]:
    server = LocalImapServer().start()
    register_imap_accounts(server)
    seeded = seed_standard(server, JOBSEEKER, now=NOW)
    return server, seeded


def test_imap_login_list_select_status():
    server, seeded = _seeded_server()
    try:
        client = _imap_login(server)
        try:
            typ, folders = client.list()
            assert typ == "OK"
            joined = b" ".join(item for item in folders if item)
            for name in (b"INBOX", b"Sent", b"Drafts", b"Archive", b"Trash"):
                assert name in joined
            assert b"\\Sent" in joined
            typ, _ = client.select("INBOX")
            assert typ == "OK"
            assert int(client.response("UIDVALIDITY")[1][0]) == server.uidvalidity(
                JOBSEEKER.address, "INBOX"
            )
            typ, data = client.status("INBOX", "(MESSAGES UNSEEN UIDNEXT)")
            assert typ == "OK"
            assert b"MESSAGES 9" in data[0]
            assert b"UIDNEXT" in data[0]
        finally:
            client.logout()
    finally:
        server.stop()
    assert seeded.count("INBOX") == 9


def test_imap_fetch_header_size_and_internaldate():
    server, seeded = _seeded_server()
    try:
        client = _imap_login(server)
        try:
            client.select("INBOX")
            blob = _fetch_blob(client)
            assert b"BODY[HEADER]" in blob
            assert b"Subject:" in blob
            assert b"INTERNALDATE" in blob
            assert b"RFC822.SIZE" in blob
            assert b"UID " in blob
            assert blob.count(b"BODY[HEADER] {") == 9
        finally:
            client.logout()
    finally:
        server.stop()
    assert seeded.uid("external_reply") == 1


def test_imap_peek_does_not_set_seen_but_body_does():
    server, seeded = _seeded_server()
    uid = seeded.uid("external_reply")
    try:
        client = _imap_login(server)
        try:
            client.select("INBOX")
            _fetch_blob(client, str(uid), "(BODY.PEEK[HEADER])")
            flags = _flags_of(server, uid)
            assert "\\Seen" not in flags
            _fetch_blob(client, str(uid), "(BODY[])")
            flags = _flags_of(server, uid)
            assert "\\Seen" in flags
        finally:
            client.logout()
    finally:
        server.stop()


def _flags_of(server: LocalImapServer, uid: int) -> set[str]:
    for message in server.messages(JOBSEEKER.address, "INBOX"):
        if message.uid == uid:
            return message.flags
    raise AssertionError(f"uid {uid} not found")


def test_imap_store_flags_and_expunge():
    server, seeded = _seeded_server()
    uid = seeded.uid("single_recipient")
    try:
        client = _imap_login(server)
        try:
            client.select("INBOX")
            typ, _ = client.uid("STORE", str(uid), "+FLAGS", "(\\Seen \\Flagged)")
            assert typ == "OK"
            assert {"\\Seen", "\\Flagged"} <= _flags_of(server, uid)
            client.uid("STORE", str(uid), "-FLAGS", "(\\Flagged)")
            assert "\\Flagged" not in _flags_of(server, uid)
            client.uid("STORE", str(uid), "+FLAGS", "(\\Deleted)")
            typ, data = client.expunge()
            assert typ == "OK"
            assert data == [b"3"]
            assert uid not in [
                message.uid for message in server.messages(JOBSEEKER.address, "INBOX")
            ]
        finally:
            client.logout()
    finally:
        server.stop()


def test_imap_append_and_uidvalidity_change():
    server = LocalImapServer().start()
    register_imap_accounts(server)
    try:
        client = _imap_login(server)
        try:
            raw = build_email(
                from_address="hr@omega.example.test",
                to=[JOBSEEKER.address],
                subject="APPEND 追加邮件",
                text="这封邮件由客户端 APPEND 写入。",
                date=NOW,
            )
            before = server.message_count(JOBSEEKER.address, "INBOX")
            typ, _ = client.append("INBOX", "(\\Seen)", imaplib.Time2Internaldate(NOW), raw)
            assert typ == "OK"
            assert server.message_count(JOBSEEKER.address, "INBOX") == before + 1
            appended = server.messages(JOBSEEKER.address, "INBOX")[-1]
            assert "\\Seen" in appended.flags

            old_uidvalidity = server.uidvalidity(JOBSEEKER.address, "INBOX")
            new_uidvalidity = server.bump_uidvalidity(JOBSEEKER.address, "INBOX")
            assert new_uidvalidity != old_uidvalidity
            typ, _ = client.select("INBOX")
            assert typ == "OK"
            assert int(client.response("UIDVALIDITY")[1][0]) == new_uidvalidity
            assert server.message_count(JOBSEEKER.address, "INBOX") == 0
        finally:
            client.logout()
    finally:
        server.stop()


def test_imap_authenticate_xoauth2_and_plain():
    server = LocalImapServer(accounts=[JOBSEEKER.imap_account()]).start()
    try:
        oauth = imaplib.IMAP4(server.host, server.port, timeout=10)
        auth_string = f"user={JOBSEEKER.address}\x01auth=Bearer {JOBSEEKER.oauth_token}\x01\x01"
        typ, _ = oauth.authenticate("XOAUTH2", lambda challenge: auth_string)
        assert typ == "OK"
        oauth.logout()

        plain = imaplib.IMAP4(server.host, server.port, timeout=10)
        payload = "\x00" + JOBSEEKER.address + "\x00" + JOBSEEKER.password
        typ, _ = plain.authenticate("PLAIN", lambda challenge: payload)
        assert typ == "OK"
        plain.logout()

        bad = imaplib.IMAP4(server.host, server.port, timeout=10)
        with pytest.raises(imaplib.IMAP4.error):
            bad.login(JOBSEEKER.address, "definitely-wrong")
        bad.shutdown()
    finally:
        server.stop()


def test_imap_search_since_window_and_bodystructure():
    server, seeded = _seeded_server()
    try:
        client = _imap_login(server)
        try:
            client.select("INBOX")
            typ, data = client.uid("SEARCH", "SINCE", "8-Sep-2026")
            assert typ == "OK"
            within_window = data[0].split()
            assert len(within_window) == 8
            assert str(seeded.uid("older_than_90")).encode() not in within_window
            assert str(seeded.uid("boundary_89")).encode() in within_window

            typ, data = client.uid("FETCH", str(seeded.uid("attachment_pdf")), "(BODYSTRUCTURE)")
            assert typ == "OK"
            blob = _flatten(data)
            assert b"BODYSTRUCTURE" in blob
            assert b"PDF" in blob
        finally:
            client.logout()
    finally:
        server.stop()


def test_imap_disconnect_injection_and_reject_connections():
    server, _ = _seeded_server()
    try:
        client = _imap_login(server)
        client.select("INBOX")
        server.inject_disconnect("FETCH")
        client.uid("FETCH", "1:*", "(FLAGS)")
        with pytest.raises((imaplib.IMAP4.abort, imaplib.IMAP4.error, OSError)):
            client.noop()
    finally:
        server.stop()

    with LocalImapServer() as rejecting:
        rejecting.reject_connections = True
        with pytest.raises((imaplib.IMAP4.abort, imaplib.IMAP4.error, OSError)):
            imaplib.IMAP4(rejecting.host, rejecting.port, timeout=5)


def test_concurrent_imap_clients_can_fetch_in_parallel():
    with LocalImapServer() as server:
        register_imap_accounts(server)
        seed_standard(server, JOBSEEKER, now=NOW)
        results: list[bool] = []
        errors: list[BaseException] = []

        def worker() -> None:
            try:
                client = _imap_login(server)
                try:
                    client.select("INBOX")
                    blob = _fetch_blob(client)
                    results.append(b"Subject:" in blob)
                finally:
                    client.logout()
            except BaseException as exc:  # noqa: BLE001 - 线程内错误要传回主线程断言
                errors.append(exc)

        threads = [threading.Thread(target=worker) for _ in range(3)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=15)
        assert errors == []
        assert results == [True, True, True]
