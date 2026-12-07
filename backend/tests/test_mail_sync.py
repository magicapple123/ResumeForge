# SPDX-License-Identifier: Apache-2.0
"""同步语义（FakeProvider 离线）：90 天窗口、增量游标、UIDVALIDITY、删除对账、
墓碑、标志双向、线程归并与正文/附件落库。"""

from __future__ import annotations

import pytest
from app.models.mail_content import MailAttachment, MailMessage, MailThread
from app.models.mail_sync import MailSyncRun
from app.services.mail import sync
from app.services.mail.flags import MailFlagError
from app.services.mail.provider.base import MailProviderError
from tests.test_mail_fakes import days_ago, fake_provider, make_account, make_raw


def _sync(db, account, provider, *, full=True):
    return sync.sync_account_now(
        db,
        account.id,
        trigger="manual",
        full=full,
        provider_factory=lambda _account: provider,
    )


def _subjects(db) -> set[str]:
    return {row.subject for row in db.query(MailMessage).all()}


def _by_message_id(db, message_id: str) -> MailMessage:
    return db.query(MailMessage).filter(MailMessage.message_id == message_id).one()


def test_first_sync_limits_inbox_to_90_day_window(db_session):
    provider = fake_provider()
    provider.add_message(
        "INBOX", make_raw(message_id="<new@x>", subject="新邮件"), internal_date=days_ago(10)
    )
    provider.add_message(
        "INBOX", make_raw(message_id="<old@x>", subject="120天前"), internal_date=days_ago(120)
    )
    account = make_account(db_session)
    result = _sync(db_session, account, provider, full=True)

    assert result["status"] == "succeeded"
    assert result["trusted"] is True
    assert "新邮件" in _subjects(db_session)
    assert "120天前" not in _subjects(db_session)
    first_call = provider.page_calls[0]
    assert first_call["folder"] == "INBOX"
    assert first_call["since_date"] is not None
    # 文件夹与游标落库
    folder = db_session.query(MailMessage).filter(MailMessage.message_id == "new@x").one()
    assert folder.remote_uid == 1
    assert folder.is_read is False


def test_incremental_uses_last_uid_cursor(db_session):
    provider = fake_provider()
    provider.add_message(
        "INBOX", make_raw(message_id="<a@x>", subject="第一封"), internal_date=days_ago(10)
    )
    account = make_account(db_session)
    _sync(db_session, account, provider, full=True)
    first_uid = provider.messages["INBOX"][1]
    assert first_uid

    provider.add_message(
        "INBOX", make_raw(message_id="<b@x>", subject="第二封"), internal_date=days_ago(1)
    )
    provider.page_calls.clear()
    result = _sync(db_session, account, provider, full=False)

    assert result["mode"] == "incremental"
    inbox_calls = [call for call in provider.page_calls if call["folder"] == "INBOX"]
    assert inbox_calls and inbox_calls[0]["since_uid"] == 1
    assert "第二封" in _subjects(db_session)
    # 增量不改 90 天窗口：第一封仍在
    assert "第一封" in _subjects(db_session)
    # 增量批次不算"完整可信快照"
    assert result["trusted"] is False


def test_incremental_never_deletes_remote_missing_messages(db_session):
    provider = fake_provider()
    provider.add_message(
        "INBOX", make_raw(message_id="<a@x>", subject="第一封"), internal_date=days_ago(10)
    )
    provider.add_message(
        "INBOX", make_raw(message_id="<b@x>", subject="第二封"), internal_date=days_ago(5)
    )
    account = make_account(db_session)
    _sync(db_session, account, provider, full=True)
    provider.remove_message("INBOX", 2)
    _sync(db_session, account, provider, full=False)
    row = _by_message_id(db_session, "b@x")
    assert row.remote_deleted_at is None, "增量批次绝不设置墓碑"


def test_full_snapshot_sets_and_clears_tombstones(db_session):
    provider = fake_provider()
    provider.add_message(
        "INBOX", make_raw(message_id="<a@x>", subject="保留"), internal_date=days_ago(10)
    )
    provider.add_message(
        "INBOX", make_raw(message_id="<b@x>", subject="将被删除"), internal_date=days_ago(5)
    )
    account = make_account(db_session)
    _sync(db_session, account, provider, full=True)

    provider.remove_message("INBOX", 2)
    result = _sync(db_session, account, provider, full=True)
    assert result["deleted_count"] == 1
    row = _by_message_id(db_session, "b@x")
    assert row.remote_deleted_at is not None, "完整可信快照必须设置墓碑"
    assert row.subject == "将被删除", "墓碑保留行与内容"

    # 邮件重新出现：完整快照清墓碑
    provider.add_message(
        "INBOX",
        make_raw(message_id="<b@x>", subject="将被删除"),
        uid=2,
        internal_date=days_ago(5),
    )
    _sync(db_session, account, provider, full=True)
    row = _by_message_id(db_session, "b@x")
    assert row.remote_deleted_at is None, "恢复出现必须清墓碑"


def test_pagination_failure_keeps_local_data(db_session, monkeypatch):
    monkeypatch.setattr(sync, "DEFAULT_PAGE_SIZE", 1)
    provider = fake_provider()
    for index in range(3):
        provider.add_message(
            "INBOX",
            make_raw(message_id=f"<m{index}@x>", subject=f"邮件{index}"),
            internal_date=days_ago(10 - index),
        )
    account = make_account(db_session)
    _sync(db_session, account, provider, full=True)
    assert db_session.query(MailMessage).count() == 3

    provider.remove_message("INBOX", 3)
    provider.fail_page_at = len(provider.page_calls) + 2
    result = _sync(db_session, account, provider, full=True)

    assert result["deleted_count"] == 0
    rows = {row.message_id: row for row in db_session.query(MailMessage).all()}
    assert set(rows) == {"m0@x", "m1@x", "m2@x"}
    assert all(row.remote_deleted_at is None for row in rows.values())
    inbox_result = next(item for item in result["folder_results"] if item["role"] == "inbox")
    assert inbox_result["trusted"] is False


def test_uidvalidity_change_rescans_without_duplicates(db_session):
    provider = fake_provider()
    provider.add_message(
        "INBOX", make_raw(message_id="<a@x>", subject="甲"), internal_date=days_ago(10)
    )
    provider.add_message(
        "INBOX", make_raw(message_id="<b@x>", subject="乙"), internal_date=days_ago(9)
    )
    account = make_account(db_session)
    _sync(db_session, account, provider, full=True)
    assert db_session.query(MailMessage).count() == 2

    provider.bump_uidvalidity("INBOX")
    provider.add_message(
        "INBOX", make_raw(message_id="<a@x>", subject="甲"), internal_date=days_ago(10)
    )
    provider.add_message(
        "INBOX", make_raw(message_id="<c@x>", subject="丙"), internal_date=days_ago(8)
    )
    _sync(db_session, account, provider, full=True)

    rows = {row.message_id: row for row in db_session.query(MailMessage).all()}
    # 按 Message-ID 去重：不出现第二行 "a@x"
    assert db_session.query(MailMessage).filter(MailMessage.message_id == "a@x").count() == 1
    assert "c@x" in rows
    assert rows["a@x"].remote_deleted_at is None
    # 旧 UID 空间里没匹配上的 "b@x" 被墓碑化，而不是重复插入
    assert rows["b@x"].remote_deleted_at is not None


def test_flags_reconcile_remote_first_then_local(db_session):
    provider = fake_provider()
    provider.add_message(
        "INBOX", make_raw(message_id="<f@x>", subject="邮件"), internal_date=days_ago(2)
    )
    account = make_account(db_session)
    _sync(db_session, account, provider, full=True)
    row = _by_message_id(db_session, "f@x")

    sync.reconcile_message_flags(
        db_session,
        row.id,
        is_read=True,
        is_starred=True,
        provider_factory=lambda _account: provider,
    )
    assert provider.flag_calls
    assert r"\Seen" in provider.messages["INBOX"][1].flags
    assert row.is_read is True and row.is_starred is True

    provider.fail_set_flags = True
    with pytest.raises(MailFlagError):
        sync.reconcile_message_flags(
            db_session,
            row.id,
            is_read=False,
            is_starred=None,
            provider_factory=lambda _account: provider,
        )
    db_session.refresh(row)
    assert row.is_read is True, "远端失败时本地标志不得改动"


def test_thread_merge_links_reply_chain_and_needs_reply(db_session):
    provider = fake_provider()
    root_id = "<app-1@acme.example.test>"
    reply_id = "<reply-1@acme.example.test>"
    out_id = "<out-1@acme.example.test>"
    provider.add_message(
        "INBOX",
        make_raw(
            message_id=root_id,
            from_address="noreply@acme.example.test",
            subject="应聘后端工程师 - 已投递",
            text="我们已收到你的申请。",
        ),
        internal_date=days_ago(6),
    )
    provider.add_message(
        "INBOX",
        make_raw(
            message_id=reply_id,
            from_address="hr@acme.example.test",
            subject="Re: 应聘后端工程师 - 已投递",
            in_reply_to=root_id,
            references=(root_id,),
            text="想约你本周四下午三点面试。",
        ),
        internal_date=days_ago(4),
    )
    provider.add_message(
        "Sent",
        make_raw(
            message_id=out_id,
            from_address="me@example.test",
            to=("hr@acme.example.test",),
            subject="Re: 应聘后端工程师 - 已投递",
            in_reply_to=reply_id,
            references=(root_id, reply_id),
            text="好的，周四下午可以。",
        ),
        internal_date=days_ago(3),
    )
    provider.add_message(
        "INBOX",
        make_raw(
            message_id="<reply-2@acme.example.test>",
            from_address="hr@acme.example.test",
            subject="Re: 应聘后端工程师 - 已投递",
            in_reply_to=out_id,
            references=(root_id, reply_id, out_id),
            text="收到，明天见。",
        ),
        internal_date=days_ago(1),
    )
    account = make_account(db_session)
    _sync(db_session, account, provider, full=True)

    thread_ids = {row.thread_id for row in db_session.query(MailMessage).all()}
    assert len(thread_ids) == 1, "回复链必须并入同一会话"
    thread = db_session.query(MailThread).one()
    assert thread.message_count == 4
    assert thread.has_outbound is True
    assert thread.needs_reply is True
    assert thread.last_direction == "inbound"


def test_subject_and_participant_fallback_merges_external_reply(db_session):
    provider = fake_provider()
    provider.add_message(
        "INBOX",
        make_raw(
            message_id="<root@x>",
            from_address="hr@acme.example.test",
            subject="面试邀请：后端工程师",
            text="邀请面试。",
        ),
        internal_date=days_ago(6),
    )
    provider.add_message(
        "INBOX",
        make_raw(
            message_id="<ext@x>",
            from_address="hr@acme.example.test",
            subject="Re: 面试邀请：后端工程师",
            text="补充：请带作品集。",
        ),
        internal_date=days_ago(5),
    )
    account = make_account(db_session)
    _sync(db_session, account, provider, full=True)
    rows = db_session.query(MailMessage).all()
    assert len({row.thread_id for row in rows}) == 1
    assert db_session.query(MailThread).one().message_count == 2


def test_sync_fetches_body_sanitizes_html_and_caches_attachment_metadata(db_session):
    provider = fake_provider()
    provider.add_message(
        "INBOX",
        make_raw(
            message_id="<xss@x>",
            from_address="news@gamma.example.test",
            subject="本周岗位汇总",
            text="纯文本版本",
            html=(
                "<p>岗位汇总</p><script>alert(1)</script>"
                "<img src='https://tracker.example/pixel.png'>"
                "<a href='javascript:alert(1)'>点我</a>"
            ),
            attachments=(("岗位说明.pdf", "application/pdf", b"%PDF-1.4 fake"),),
        ),
        internal_date=days_ago(2),
    )
    account = make_account(db_session)
    _sync(db_session, account, provider, full=True)

    row = _by_message_id(db_session, "xss@x")
    assert "纯文本版本" in row.body_text
    assert "<script" not in row.body_html
    assert "javascript:" not in row.body_html
    assert "data-blocked-src=" in row.body_html
    assert row.has_attachment is True
    attachment = db_session.query(MailAttachment).filter_by(message_id=row.id).one()
    assert attachment.filename == "岗位说明.pdf"
    assert attachment.source == "remote"
    assert attachment.status == "pending", "远端附件按需缓存，不在同步阶段落字节"


def test_bad_mime_does_not_abort_sync(db_session):
    provider = fake_provider()
    broken = (
        b"From: hr@zeta.example.test\r\n"
        b"To: me@example.test\r\n"
        b"Subject: broken\r\n"
        b'Content-Type: multipart/mixed; boundary="BROKEN"\r\n'
        b"\r\n"
        b"--BROKEN\r\n"
        b"Content-Type: text/plain\r\n"
        b"\r\n"
        b"partial\r\n"
    )
    provider.add_message("INBOX", broken, internal_date=days_ago(1))
    provider.add_message(
        "INBOX",
        make_raw(message_id="<ok@x>", subject="正常邮件"),
        internal_date=days_ago(1),
    )
    account = make_account(db_session)
    result = _sync(db_session, account, provider, full=True)
    assert result["status"] == "succeeded"
    assert db_session.query(MailMessage).count() == 2


def test_auth_failure_marks_account_reauth_required(db_session):
    account = make_account(db_session)

    class _FailingProvider:
        def list_folders(self):
            raise MailProviderError("认证失败", retryable=False, code="auth_failed")

        def close(self):
            return None

    result = sync.sync_account_now(
        db_session,
        account.id,
        trigger="manual",
        full=True,
        provider_factory=lambda _account: _FailingProvider(),
    )
    assert result["status"] == "failed"
    db_session.refresh(account)
    assert account.status == "reauth_required"
    assert account.status_reason
    run = db_session.get(MailSyncRun, result["run_id"])
    assert run.trusted is False
    assert db_session.query(MailMessage).count() == 0


def test_run_records_counts_and_folder_results(db_session):
    provider = fake_provider()
    provider.add_message(
        "INBOX", make_raw(message_id="<r@x>", subject="统计"), internal_date=days_ago(3)
    )
    account = make_account(db_session)
    result = _sync(db_session, account, provider, full=True)
    run = db_session.get(MailSyncRun, result["run_id"])
    assert run.status == "succeeded"
    assert run.fetched_count >= 1
    assert run.trusted is True
    assert any(item["role"] == "inbox" for item in run.folder_results)
    assert account.last_sync_at is not None
