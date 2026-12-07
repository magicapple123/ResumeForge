# SPDX-License-Identifier: Apache-2.0
"""本轮反馈的后端 API 回归：视图计数口径、列表 sort、删除草稿。

用直接落库的隔离数据（不跑同步/不发网络），只验读侧查询、排序与草稿删除契约。
"""

from __future__ import annotations

import uuid
from datetime import datetime

from app.models.mail_account import MailAccount, MailFolder
from app.models.mail_content import MailMessage, MailThread
from app.models.mail_sync import MailDraft
from app.services.mail.common import dataset_key


def _account(db) -> MailAccount:
    account = MailAccount(
        dataset_key=dataset_key(),
        provider="imap",
        email_address=f"mail-{uuid.uuid4().hex[:8]}@example.test",
        auth_type="password",
        status="active",
        settings={},
        sync_options={},
    )
    db.add(account)
    db.commit()
    db.refresh(account)
    return account


def _folder(db, account: MailAccount, role: str, name: str = "") -> MailFolder:
    folder = MailFolder(
        dataset_key=dataset_key(),
        account_id=account.id,
        remote_name=name or f"{role}-{uuid.uuid4().hex[:6]}",
        display_name=role,
        role=role,
        uidvalidity=1,
    )
    db.add(folder)
    db.commit()
    db.refresh(folder)
    return folder


def _thread(
    db,
    account: MailAccount,
    *,
    category: str = "other",
    job_related: bool = False,
    job_view: str = "auto",
    link_source: str = "none",
) -> MailThread:
    thread = MailThread(
        dataset_key=dataset_key(),
        account_id=account.id,
        subject="会话",
        subject_key="会话",
        participants=[],
        category=category,
        job_related=job_related,
        job_view=job_view,
        link_source=link_source,
        last_message_at=datetime(2026, 1, 1, 12, 0, 0),
    )
    db.add(thread)
    db.commit()
    db.refresh(thread)
    return thread


def _message(
    db,
    account: MailAccount,
    folder: MailFolder,
    thread: MailThread | None,
    *,
    subject: str,
    received_at: datetime,
    is_read: bool = True,
    is_starred: bool = False,
    is_sent: bool = False,
    is_draft: bool = False,
    from_address: str = "hr@acme.example.test",
    job_related: bool = False,
    remote_deleted: bool = False,
) -> MailMessage:
    message = MailMessage(
        dataset_key=dataset_key(),
        account_id=account.id,
        folder_id=folder.id,
        thread_id=thread.id if thread is not None else None,
        message_id=f"<{uuid.uuid4().hex[:10]}@fixture.example.test>",
        subject=subject,
        from_address=from_address,
        to_list=[{"name": "", "address": account.email_address}],
        snippet=subject,
        received_at=received_at,
        is_read=is_read,
        is_starred=is_starred,
        is_sent=is_sent,
        is_draft=is_draft,
        origin="local" if is_sent else "remote",
        job_related=job_related,
        remote_deleted_at=received_at if remote_deleted else None,
    )
    db.add(message)
    db.commit()
    db.refresh(message)
    return message


def _list(client, **params) -> dict:
    response = client.get("/api/mail/messages", params=params)
    assert response.status_code == 200, response.text
    return response.json()


def _ids(payload: dict) -> list[int]:
    return [item["id"] for item in payload["items"]]


def test_view_totals_are_consistent_and_never_exceed_all(client, db_session):
    account = _account(db_session)
    inbox = _folder(db_session, account, "inbox")
    sent = _folder(db_session, account, "sent")
    drafts = _folder(db_session, account, "drafts")
    custom = _folder(db_session, account, "custom")
    interview = _thread(db_session, account, category="interview", job_related=True)
    chat = _thread(db_session, account, category="other")

    _message(
        db_session,
        account,
        inbox,
        interview,
        subject="面试邀请",
        received_at=datetime(2026, 1, 5),
        job_related=True,
    )
    _message(
        db_session,
        account,
        inbox,
        chat,
        subject="普通邮件",
        received_at=datetime(2026, 1, 4),
        is_read=False,
        is_starred=True,
    )
    _message(
        db_session,
        account,
        inbox,
        chat,
        subject="未读邮件",
        received_at=datetime(2026, 1, 3),
        is_read=False,
    )
    _message(
        db_session,
        account,
        sent,
        interview,
        subject="已发送求职邮件",
        received_at=datetime(2026, 1, 2),
        is_sent=True,
        job_related=True,
    )
    _message(
        db_session,
        account,
        drafts,
        None,
        subject="草稿",
        received_at=datetime(2026, 1, 1),
        is_draft=True,
    )
    # 自定义文件夹里的 job_related 与墓碑邮件都不进入任何列表视图
    _message(
        db_session,
        account,
        custom,
        interview,
        subject="自定义夹里的求职邮件",
        received_at=datetime(2026, 1, 1),
        job_related=True,
    )
    _message(
        db_session,
        account,
        inbox,
        chat,
        subject="已从服务器删除",
        received_at=datetime(2026, 1, 6),
        remote_deleted=True,
    )

    all_payload = _list(client, view="all", limit=100)
    job_payload = _list(client, view="job", limit=100)
    sent_payload = _list(client, view="sent", limit=100)
    unread_payload = _list(client, view="unread", limit=100)
    starred_payload = _list(client, view="starred", limit=100)
    drafts_payload = _list(client, view="drafts", limit=100)

    all_total = all_payload["total"]
    assert all_total == 4
    assert job_payload["total"] == 2
    assert sent_payload["total"] == 1
    assert unread_payload["total"] == 2
    assert starred_payload["total"] == 1
    assert drafts_payload["total"] == 1
    for payload in (job_payload, sent_payload, unread_payload, starred_payload):
        assert payload["total"] <= all_total
        assert set(_ids(payload)) <= set(_ids(all_payload))
    # 已发送视图与 all 范围内 is_sent/已发送夹的条目一致
    assert set(_ids(sent_payload)) <= set(_ids(all_payload))
    assert "已发送求职邮件" in {item["subject"] for item in all_payload["items"]}
    assert "草稿" not in {item["subject"] for item in all_payload["items"]}


def _seed_sort_messages(db_session):
    account = _account(db_session)
    inbox = _folder(db_session, account, "inbox")
    other = _thread(db_session, account, category="other")
    interview = _thread(db_session, account, category="interview", job_related=True)
    old = _message(
        db_session,
        account,
        inbox,
        other,
        subject="最旧",
        received_at=datetime(2026, 1, 1, 9, 0, 0),
        from_address="zeta@example.test",
        is_read=True,
    )
    job = _message(
        db_session,
        account,
        inbox,
        interview,
        subject="求职相关",
        received_at=datetime(2026, 1, 3, 9, 0, 0),
        from_address="mike@example.test",
        is_read=True,
        job_related=True,
    )
    newest = _message(
        db_session,
        account,
        inbox,
        other,
        subject="最新未读",
        received_at=datetime(2026, 1, 4, 9, 0, 0),
        from_address="alice@example.test",
        is_read=False,
    )
    return {"old": old.id, "job": job.id, "newest": newest.id}


def test_list_sort_orders_and_default_compatibility(client, db_session):
    ids = _seed_sort_messages(db_session)

    newest = _list(client, view="all", sort="newest", limit=100)
    default = _list(client, view="all", limit=100)
    assert _ids(newest) == [ids["newest"], ids["job"], ids["old"]]
    assert _ids(default) == _ids(newest), "默认排序必须与旧行为一致"

    oldest = _list(client, view="all", sort="oldest", limit=100)
    assert _ids(oldest) == [ids["old"], ids["job"], ids["newest"]]

    unread = _list(client, view="all", sort="unread", limit=100)
    assert _ids(unread) == [ids["newest"], ids["job"], ids["old"]]

    sender = _list(client, view="all", sort="sender", limit=100)
    assert _ids(sender) == [ids["newest"], ids["job"], ids["old"]]

    priority = _list(client, view="all", sort="category_priority", limit=100)
    assert _ids(priority) == [ids["job"], ids["newest"], ids["old"]]


def test_list_sort_invalid_falls_back_newest_and_no_extra_cursor(client, db_session):
    ids = _seed_sort_messages(db_session)
    baseline = _list(client, view="all", sort="newest", limit=100)
    invalid = _list(client, view="all", sort="bogus", limit=100)
    assert _ids(invalid) == _ids(baseline)
    assert invalid["next_cursor"] is None

    # 非 newest：忽略 cursor（即使是垃圾串也不 400），且不返回 next_cursor
    non_newest = _list(client, view="all", sort="oldest", cursor="not-a-cursor", limit=2)
    assert non_newest["next_cursor"] is None
    assert _ids(non_newest) == [ids["old"], ids["job"]]


def test_newest_cursor_pagination_still_works(client, db_session):
    ids = _seed_sort_messages(db_session)
    first = _list(client, view="all", sort="newest", limit=2)
    assert _ids(first) == [ids["newest"], ids["job"]]
    assert first["next_cursor"]
    second = _list(client, view="all", sort="newest", limit=2, cursor=first["next_cursor"])
    assert _ids(second) == [ids["old"]]


def test_delete_draft_contract(client, db_session):
    created = client.post(
        "/api/mail/drafts",
        json={"kind": "compose", "payload": {"subject": "待删除草稿", "body_text": "内容"}},
    )
    assert created.status_code == 201, created.text
    draft_id = created.json()["id"]

    deleted = client.delete(f"/api/mail/drafts/{draft_id}")
    assert deleted.status_code == 204
    assert client.get(f"/api/mail/drafts/{draft_id}").status_code == 404
    assert client.delete(f"/api/mail/drafts/{draft_id}").status_code == 404

    # 跨数据集：行存在但不属于当前数据集 → 404 且不被删除
    foreign = MailDraft(
        dataset_key="other-dataset",
        kind="compose",
        status="local",
        payload={"subject": "其他数据集草稿"},
    )
    db_session.add(foreign)
    db_session.commit()
    db_session.refresh(foreign)
    assert client.delete(f"/api/mail/drafts/{foreign.id}").status_code == 404
    db_session.refresh(foreign)
    assert db_session.get(MailDraft, foreign.id) is not None
