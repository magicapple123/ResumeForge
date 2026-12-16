# SPDX-License-Identifier: Apache-2.0
"""#5 垃圾邮件页签与「不是垃圾邮件」移回收件箱（离线 fake provider / fake IMAP）。

覆盖：
- 同步把 spam 文件夹纳入；`view=spam` 只返回垃圾邮件；spam 中求职相关邮件进入
  all/job/unread/starred 公共范围，广告类不污染；total 与列表同一 SQL 口径；
- 服务层 `mark_message_not_spam`：成功迁移本地文件夹/清 UID/刷新线程；远端失败
  本地不改；非法状态拒绝；后续收件箱同步不产生重复行；
- Provider move：MOVE 能力路径与 COPY+STORE+EXPUNGE 回退路径；
- API：404 不存在、409 状态不合法、204 成功。
"""

from __future__ import annotations

import pytest
from app.api.mail_common import current_dataset_key
from app.models.mail_account import (
    MAIL_FOLDER_INBOX,
    MAIL_FOLDER_SPAM,
    MailAccount,
    MailFolder,
)
from app.models.mail_content import MAIL_ORIGIN_LOCAL, MAIL_ORIGIN_REMOTE, MailMessage
from app.services.mail import sync
from app.services.mail.move import MailMoveError, mark_message_not_spam
from app.services.mail.provider.base import MailProviderError
from app.services.mail.provider.imap_client import ImapClientMixin
from app.services.mail.queries import query_messages
from tests.test_mail_fakes import (
    FakeProvider,
    FakeStored,
    days_ago,
    fake_provider,
    make_account,
    make_raw,
)

# ===== 夹具 / 辅助 =====


def _folder(db, account: MailAccount, role: str, remote_name: str) -> MailFolder:
    folder = MailFolder(
        dataset_key=current_dataset_key(),
        account_id=account.id,
        remote_name=remote_name,
        display_name=remote_name,
        role=role,
    )
    db.add(folder)
    db.flush()
    return folder


def _seed_message(
    db,
    account: MailAccount,
    folder: MailFolder,
    *,
    message_id: str,
    subject: str,
    origin: str = MAIL_ORIGIN_REMOTE,
    remote_uid: int | None = 7,
    job_related: bool = False,
) -> MailMessage:
    row = MailMessage(
        dataset_key=current_dataset_key(),
        account_id=account.id,
        folder_id=folder.id,
        origin=origin,
        remote_uid=remote_uid,
        message_id=message_id,
        subject=subject,
        job_related=job_related,
        remote_deleted_at=None,
    )
    db.add(row)
    db.flush()
    return row


class RecordingMoveProvider(FakeProvider):
    """记录 move 调用；成功时在内存里把存储邮件从源夹挪到目标夹（模拟服务器）。"""

    def __init__(self) -> None:
        super().__init__()
        for name in ("INBOX", "Sent", "Drafts", "Archive", "Junk Email"):
            self.add_folder(name)
        self.move_calls: list[tuple[str, int, str]] = []
        self.fail_move: MailProviderError | None = None

    def move(self, folder_name: str, uid: int, dest_folder_name: str) -> None:
        self.move_calls.append((folder_name, int(uid), dest_folder_name))
        if self.fail_move is not None:
            raise self.fail_move
        stored = self.messages[folder_name].pop(int(uid), None)
        if stored is not None:
            self.messages.setdefault(dest_folder_name, {})[int(uid)] = stored


def _sync(db, account: MailAccount, provider: FakeProvider, *, full: bool = True) -> dict:
    return sync.sync_account_now(
        db,
        account.id,
        trigger="manual",
        full=full,
        provider_factory=lambda _account: provider,
    )


def _subjects(db, *, view: str) -> tuple[set[str], int]:
    rows, total = query_messages(
        db,
        current_dataset_key(),
        view=view,
        account_id=None,
        keyword="",
        has_attachment=None,
        cursor=None,
        limit=100,
    )
    return {row.subject for row, _folder, _account in rows}, int(total)


# ===== 视图与同步 =====


def test_spam_view_lists_only_spam_and_job_spam_enters_public_scope(db_session):
    provider = fake_provider()
    provider.add_message(
        "INBOX",
        make_raw(
            message_id="<in@x>",
            subject="面试邀请：后端工程师",
            text="想约你本周线上面试。",
            from_address="hr@acme.example.test",
        ),
        internal_date=days_ago(10),
    )
    provider.add_message(
        "Junk Email",
        make_raw(
            message_id="<job@x>",
            subject="面试邀请 - 产品经理",
            text="您好，邀请您参加产品经理岗位面试。",
            from_address="hr@company.example.test",
        ),
        internal_date=days_ago(5),
        flags=("\\Flagged",),
    )
    provider.add_message(
        "Junk Email",
        make_raw(
            message_id="<ad@x>",
            subject="限时折扣 品牌特卖",
            text="全场五折，快来抢购。",
            from_address="sale@shop.example.test",
        ),
        internal_date=days_ago(2),
    )
    account = make_account(db_session)
    result = _sync(db_session, account, provider, full=True)
    assert result["status"] == "succeeded"

    spam_subjects, spam_total = _subjects(db_session, view="spam")
    assert spam_subjects == {"面试邀请 - 产品经理", "限时折扣 品牌特卖"}
    assert spam_total == len(spam_subjects)

    all_subjects, all_total = _subjects(db_session, view="all")
    assert "面试邀请：后端工程师" in all_subjects
    assert "面试邀请 - 产品经理" in all_subjects
    assert "限时折扣 品牌特卖" not in all_subjects
    assert all_total == len(all_subjects)

    job_subjects, job_total = _subjects(db_session, view="job")
    assert "面试邀请 - 产品经理" in job_subjects
    assert "限时折扣 品牌特卖" not in job_subjects
    assert job_total == len(job_subjects)

    # 星标只打在 spam 求职邮件上：starred 公共范围应能看到它。
    starred_subjects, starred_total = _subjects(db_session, view="starred")
    assert "面试邀请 - 产品经理" in starred_subjects
    assert starred_total == len(starred_subjects)

    # 未读同样按公共范围口径：求职 spam 可见，广告 spam 不污染计数。
    unread_subjects, unread_total = _subjects(db_session, view="unread")
    assert "面试邀请 - 产品经理" in unread_subjects
    assert "限时折扣 品牌特卖" not in unread_subjects
    assert unread_total == len(unread_subjects)

    # 求职类 spam 邮件确实被识别为 job_related。
    job_row = db_session.query(MailMessage).filter(MailMessage.message_id == "job@x").one()
    assert job_row.job_related is True
    ad_row = db_session.query(MailMessage).filter(MailMessage.message_id == "ad@x").one()
    assert ad_row.job_related is False


# ===== 服务层：not-spam =====


def test_not_spam_moves_message_to_inbox_and_no_duplicate_after_resync(db_session):
    account = make_account(db_session)
    inbox = _folder(db_session, account, MAIL_FOLDER_INBOX, "INBOX")
    spam = _folder(db_session, account, MAIL_FOLDER_SPAM, "Junk Email")
    row = _seed_message(
        db_session,
        account,
        spam,
        message_id="<job@x>",
        subject="面试邀请 - 产品经理",
        remote_uid=7,
    )
    provider = RecordingMoveProvider()
    # 模拟服务器上 spam 夹里存着这封邮件。
    provider.messages["Junk Email"][7] = FakeStored(
        make_raw(message_id="<job@x>", subject="面试邀请 - 产品经理"),
        internal_date=days_ago(5),
        flags=set(),
    )

    mark_message_not_spam(db_session, row, provider_factory=lambda _a: provider)

    assert provider.move_calls == [("Junk Email", 7, "INBOX")]
    db_session.refresh(row)
    assert row.folder_id == inbox.id
    assert row.remote_uid is None

    # 再次同步收件箱：按 Message-ID 续上同一行，不产生重复。
    _sync(db_session, account, provider, full=False)
    rows = db_session.query(MailMessage).filter(MailMessage.message_id == "job@x").all()
    assert len(rows) == 1
    assert rows[0].folder_id == inbox.id


def test_not_spam_remote_failure_keeps_local_unchanged(db_session):
    account = make_account(db_session)
    _inbox = _folder(db_session, account, MAIL_FOLDER_INBOX, "INBOX")
    spam = _folder(db_session, account, MAIL_FOLDER_SPAM, "Junk Email")
    row = _seed_message(
        db_session,
        account,
        spam,
        message_id="<job@x>",
        subject="面试邀请 - 产品经理",
        remote_uid=7,
    )
    provider = RecordingMoveProvider()
    provider.fail_move = MailProviderError("网络抖动，请稍后重试", retryable=True, code="network")

    with pytest.raises(MailMoveError) as info:
        mark_message_not_spam(db_session, row, provider_factory=lambda _a: provider)
    assert info.value.code == "network"
    assert provider.move_calls == [("Junk Email", 7, "INBOX")]

    db_session.refresh(row)
    assert row.folder_id == spam.id
    assert row.remote_uid == 7


def test_not_spam_rejects_non_spam_and_local_messages(db_session):
    account = make_account(db_session)
    inbox = _folder(db_session, account, MAIL_FOLDER_INBOX, "INBOX")
    spam = _folder(db_session, account, MAIL_FOLDER_SPAM, "Junk Email")
    inbox_row = _seed_message(
        db_session, account, inbox, message_id="<in@x>", subject="收件箱邮件", remote_uid=3
    )
    local_row = _seed_message(
        db_session,
        account,
        spam,
        message_id="<local@x>",
        subject="本地草稿",
        origin=MAIL_ORIGIN_LOCAL,
        remote_uid=None,
    )

    with pytest.raises(MailMoveError) as inbox_info:
        mark_message_not_spam(
            db_session, inbox_row, provider_factory=lambda _a: RecordingMoveProvider()
        )
    assert inbox_info.value.code == "not_spam"

    with pytest.raises(MailMoveError) as local_info:
        mark_message_not_spam(
            db_session, local_row, provider_factory=lambda _a: RecordingMoveProvider()
        )
    assert local_info.value.code == "not_remote"


# ===== Provider move：MOVE 与 COPY+EXPUNGE 回退 =====


class _FakeConn:
    def __init__(self, capabilities: set[bytes]) -> None:
        self.capabilities = set(capabilities)
        self.calls: list[tuple] = []
        self.untagged_responses: dict[str, list] = {}

    def select(self, name, *, readonly: bool = False):
        self.calls.append(("SELECT", name, readonly))
        return ("OK", None)

    def uid(self, cmd: str, *args):
        self.calls.append((cmd, *args))
        return ("OK", None)

    def expunge(self):
        self.calls.append(("EXPUNGE",))
        return ("OK", None)


def _client_with(conn: _FakeConn) -> ImapClientMixin:
    client = ImapClientMixin()
    client._imap = conn  # type: ignore[attr-defined]
    return client


def test_provider_move_uses_uid_move_when_capability_present():
    conn = _FakeConn({b"MOVE", b"UIDPLUS"})
    client = _client_with(conn)

    client.move("INBOX", 7, "Archive/Target")

    assert conn.calls == [
        ("SELECT", '"INBOX"', False),
        ("MOVE", "7", '"Archive/Target"'),
    ]


def test_provider_move_falls_back_to_copy_store_uid_expunge():
    conn = _FakeConn({b"UIDPLUS"})
    client = _client_with(conn)

    client.move("INBOX", 7, "Archive/Target")

    assert conn.calls == [
        ("SELECT", '"INBOX"', False),
        ("COPY", "7", '"Archive/Target"'),
        ("STORE", "7", "+FLAGS.SILENT", r"(\Deleted)"),
        ("EXPUNGE", "7"),
    ]


def test_provider_move_falls_back_to_plain_expunge_without_uidplus():
    conn = _FakeConn(set())
    client = _client_with(conn)

    client.move("INBOX", 7, "Archive/Target")

    assert conn.calls == [
        ("SELECT", '"INBOX"', False),
        ("COPY", "7", '"Archive/Target"'),
        ("STORE", "7", "+FLAGS.SILENT", r"(\Deleted)"),
        ("EXPUNGE",),
    ]


def test_provider_move_error_is_mapped_to_provider_error():
    class FailingConn(_FakeConn):
        def uid(self, cmd: str, *args):
            self.calls.append((cmd, *args))
            return ("NO", None)

    conn = FailingConn({b"UIDPLUS"})
    client = _client_with(conn)

    with pytest.raises(MailProviderError) as info:
        client.move("INBOX", 7, "Archive/Target")
    assert info.value.code == "protocol"


# ===== API =====


def test_not_spam_api_returns_404_for_missing_message(client):
    response = client.post("/api/mail/messages/99999/not-spam")
    assert response.status_code == 404, response.text


def test_not_spam_api_returns_409_for_non_spam_message(client, db_session):
    account = make_account(db_session)
    inbox = _folder(db_session, account, MAIL_FOLDER_INBOX, "INBOX")
    row = _seed_message(
        db_session, account, inbox, message_id="<in@x>", subject="收件箱邮件", remote_uid=3
    )
    db_session.commit()

    response = client.post(f"/api/mail/messages/{row.id}/not-spam")
    assert response.status_code == 409, response.text
    assert "垃圾邮件" in response.json()["detail"]


def test_not_spam_api_returns_204_and_moves_message(client, db_session, monkeypatch):
    account = make_account(db_session)
    inbox = _folder(db_session, account, MAIL_FOLDER_INBOX, "INBOX")
    spam = _folder(db_session, account, MAIL_FOLDER_SPAM, "Junk Email")
    row = _seed_message(
        db_session,
        account,
        spam,
        message_id="<job@x>",
        subject="面试邀请 - 产品经理",
        remote_uid=7,
    )
    db_session.commit()

    provider = RecordingMoveProvider()
    provider.messages["Junk Email"][7] = FakeStored(
        make_raw(message_id="<job@x>", subject="面试邀请 - 产品经理"),
        internal_date=days_ago(5),
        flags=set(),
    )
    monkeypatch.setattr(
        "app.services.mail.accounts.build_provider_for_account",
        lambda _db, _account, provider_factory=None: provider,
    )

    response = client.post(f"/api/mail/messages/{row.id}/not-spam")
    assert response.status_code == 204, response.text
    assert provider.move_calls == [("Junk Email", 7, "INBOX")]

    db_session.refresh(row)
    assert row.folder_id == inbox.id
    assert row.remote_uid is None


def test_not_spam_without_message_id_deletes_local_row(db_session):
    account = make_account(db_session)
    _inbox = _folder(db_session, account, MAIL_FOLDER_INBOX, "INBOX")
    spam = _folder(db_session, account, MAIL_FOLDER_SPAM, "Junk Email")
    row = _seed_message(
        db_session,
        account,
        spam,
        message_id="",
        subject="无 Message-ID",
        remote_uid=8,
    )
    row_id = row.id
    provider = RecordingMoveProvider()

    mark_message_not_spam(db_session, row, provider_factory=lambda _a: provider)

    assert provider.move_calls == [("Junk Email", 8, "INBOX")]
    assert db_session.get(MailMessage, row_id) is None


def test_not_spam_unsupported_provider_maps_to_readable_error(db_session):
    account = make_account(db_session)
    _inbox = _folder(db_session, account, MAIL_FOLDER_INBOX, "INBOX")
    spam = _folder(db_session, account, MAIL_FOLDER_SPAM, "Junk Email")
    row = _seed_message(
        db_session,
        account,
        spam,
        message_id="<job@x>",
        subject="面试邀请 - 产品经理",
        remote_uid=9,
    )
    # 未覆写 move 的 Provider 走基类默认实现：抛 move_unsupported，本地保持不变。
    provider = FakeProvider()
    with pytest.raises(MailMoveError) as info:
        mark_message_not_spam(db_session, row, provider_factory=lambda _a: provider)
    assert info.value.code == "move_unsupported"
    assert "不支持移动" in info.value.message
    db_session.refresh(row)
    assert row.folder_id == spam.id
    assert row.remote_uid == 9


def test_not_spam_api_returns_409_when_provider_cannot_move(client, db_session, monkeypatch):
    account = make_account(db_session)
    _inbox = _folder(db_session, account, MAIL_FOLDER_INBOX, "INBOX")
    spam = _folder(db_session, account, MAIL_FOLDER_SPAM, "Junk Email")
    row = _seed_message(
        db_session,
        account,
        spam,
        message_id="<job@x>",
        subject="面试邀请 - 产品经理",
        remote_uid=9,
    )
    db_session.commit()
    monkeypatch.setattr(
        "app.services.mail.accounts.build_provider_for_account",
        lambda _db, _account, provider_factory=None: FakeProvider(),
    )

    response = client.post(f"/api/mail/messages/{row.id}/not-spam")
    assert response.status_code == 409, response.text
    assert "不支持移动" in response.json()["detail"]
