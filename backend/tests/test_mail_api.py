# SPDX-License-Identifier: Apache-2.0
"""求职邮件中心 API 集成测试：真实 FastAPI -> SQLite -> 本地真实 IMAP/SMTP。

覆盖：绑定账户（仅本次会话凭据）、首次近 90 天同步、多文件夹与多账户、外部状态对账
（已读/星标/删除）、双向标志、回复全部条件、求职识别与确认写入、混合附件发送与失败
保留草稿。数据一律虚构（example.test），网络只到本机随机端口。
"""

from __future__ import annotations

import time

import pytest
from app.api.mail_common import current_dataset_key
from app.database import SessionLocal
from app.models.mail_account import (
    MAIL_ACCOUNT_ACTIVE,
    MAIL_ACCOUNT_REAUTH_REQUIRED,
    MailAccount,
)
from app.models.mail_content import MailMessage, MailThread
from app.models.mail_sync import MailDraft
from app.models.reminder import Reminder
from app.models.tracker import ApplicationTrack
from tests.mail_support import (
    CAREER,
    JOBSEEKER,
    SMTP_ACCOUNTS,
    LocalImapServer,
    LocalSmtpServer,
    register_imap_accounts,
    register_smtp_accounts,
    seed_second_account,
    seed_standard,
)


@pytest.fixture
def servers():
    with LocalImapServer() as imap, LocalSmtpServer(accounts=SMTP_ACCOUNTS) as smtp:
        register_imap_accounts(imap)
        register_smtp_accounts(smtp)
        yield imap, smtp


def _db():
    return SessionLocal()


def _create_account(client, imap, smtp, account=JOBSEEKER, *, remember=False) -> dict:
    payload = {
        "provider": "imap",
        "email_address": account.address,
        "display_name": account.display_name,
        "auth_type": "password",
        "password": account.password,
        "remember": remember,
        "first_sync_days": 90,
        "settings": {
            "imap_host": imap.host,
            "imap_port": imap.port,
            "imap_security": "none",
            "smtp_host": smtp.host,
            "smtp_port": smtp.port,
            "smtp_security": "none",
        },
    }
    response = client.post("/api/mail/accounts", json=payload)
    assert response.status_code == 201, response.text
    return response.json()


def _sync(client, account_id: int, *, full: bool = True) -> None:
    response = client.post("/api/mail/sync", json={"account_ids": [account_id], "full": full})
    assert response.status_code == 200, response.text
    run_ids = response.json()["run_ids"]
    assert run_ids
    deadline = time.time() + 90
    while time.time() < deadline:
        status = client.get("/api/mail/sync/status").json()
        run = status.get("last_run") or {}
        if not status["running"] and run.get("id") in run_ids:
            assert run["status"] in {"succeeded", "partial"}, run
            return
        time.sleep(0.05)
    raise AssertionError("同步在 90 秒内没有结束")


def _list(client, **params) -> list[dict]:
    response = client.get("/api/mail/messages", params=params)
    assert response.status_code == 200, response.text
    return response.json()["items"]


def _page(client, **params) -> dict:
    response = client.get("/api/mail/messages", params=params)
    assert response.status_code == 200, response.text
    return response.json()


def _by_subject(items: list[dict], part: str) -> dict:
    for item in items:
        if part in item["subject"]:
            return item
    raise AssertionError(f"没有找到主题包含 {part!r} 的邮件")


def test_bind_account_first_sync_and_90_day_window(client, servers):
    imap, smtp = servers
    seeded = seed_standard(imap)
    account = _create_account(client, imap, smtp)
    assert account["email_address"] == JOBSEEKER.address
    assert account["status"] == "active"
    # remember=False：凭据只在本次会话（平台安全存储不可用时的唯一合法兜底）。
    assert account["storage"] == "session_only"
    assert account["has_secret"] is True

    _sync(client, account["id"])
    inbox = _list(client, view="unread")
    within = seeded.within_90("INBOX")
    assert within, "夹具应至少包含一封 90 天内的邮件"
    assert len(inbox) >= 1
    # 90 天外的邮件不进入首次同步窗口。
    subjects = {item["subject"] for item in _list(client, view="all", limit=100)}
    assert "自动回复：已收到" not in subjects, "120 天前的邮件不应进入首次同步窗口"
    # 已发送文件夹同步：能看到自己发出的求职邮件（origin=local 只在本地发送后才有，
    # 这里来自服务器 Sent 文件夹）。
    sent = _list(client, view="sent")
    assert any("应聘后端工程师" in item["subject"] for item in sent), sent
    # 文件夹与计数落库。
    folders = client.get("/api/mail/folders", params={"account_id": account["id"]}).json()
    roles = {folder["role"] for folder in folders}
    assert {"inbox", "sent"} <= roles

    with _db() as db:
        row = db.get(MailAccount, account["id"])
        assert row is not None and row.last_sync_at is not None
        assert db.query(MailMessage).filter(MailMessage.account_id == row.id).count() > 0


def test_needs_reply_filter_returns_latest_inbound_message_per_thread(client, servers):
    imap, smtp = servers
    seed_standard(imap)
    account = _create_account(client, imap, smtp)
    _sync(client, account["id"])

    page = _page(client, view="all", needs_reply_only=True, limit=100)
    items = page["items"]

    assert items
    assert all(item["needs_reply"] for item in items)
    assert all(not item["is_sent"] and not item["is_draft"] for item in items)
    thread_ids = [item["thread_id"] for item in items]
    assert len(thread_ids) == len(set(thread_ids))
    assert page["total"] == len(items)


def test_external_state_reconciliation_delete_read_and_star(client, servers):
    imap, smtp = servers
    seeded = seed_standard(imap)
    account = _create_account(client, imap, smtp)
    _sync(client, account["id"])

    target = _by_subject(_list(client, view="all", limit=100), "笔试通知")
    single = _by_subject(_list(client, view="all", limit=100), "90 天窗口内边界邮件")
    # 外部客户端操作：把笔试通知标为已读 + 星标；删除边界邮件。
    imap.set_flags(
        JOBSEEKER.address,
        "INBOX",
        seeded.uid("single_recipient"),
        add=("\\Seen", "\\Flagged"),
    )
    imap.delete_message(JOBSEEKER.address, "INBOX", seeded.uid("boundary_89"))

    _sync(client, account["id"])
    detail = client.get(f"/api/mail/messages/{target['id']}").json()
    assert detail["is_read"] is True and detail["is_starred"] is True
    remaining = _list(client, view="all", limit=100)
    assert all(item["id"] != single["id"] for item in remaining), "外部删除后应从视图消失"
    with _db() as db:
        deleted = db.get(MailMessage, single["id"])
        assert deleted is not None and deleted.remote_deleted_at is not None, "墓碑必须保留行"


def test_flags_are_written_back_to_server(client, servers):
    imap, smtp = servers
    seeded = seed_standard(imap)
    account = _create_account(client, imap, smtp)
    _sync(client, account["id"])
    item = _by_subject(_list(client, view="all", limit=100), "面试反馈")
    response = client.post(f"/api/mail/messages/{item['id']}/flags", json={"is_read": True})
    assert response.status_code == 200, response.text
    assert response.json()["is_read"] is True
    uid = seeded.uid("starred_read")
    flags = next(msg.flags for msg in imap.messages(JOBSEEKER.address, "INBOX") if msg.uid == uid)
    assert "\\Seen" in flags


def test_reply_all_only_when_other_recipients_exist(client, servers):
    imap, smtp = servers
    seed_standard(imap)
    account = _create_account(client, imap, smtp)
    _sync(client, account["id"])
    items = _list(client, view="all", limit=100)

    single = _by_subject(items, "笔试通知")
    draft = client.get(f"/api/mail/messages/{single['id']}/reply-draft").json()
    assert draft["can_reply"] is True
    assert draft["can_reply_all"] is False, "当前账户是唯一收件人且无抄送时不得显示回复全部"

    multi = _by_subject(items, "面试邀请")
    draft = client.get(f"/api/mail/messages/{multi['id']}/reply-draft").json()
    assert draft["can_reply_all"] is True
    recipients = {address.lower() for address in draft["to"] + draft["cc"]}
    assert JOBSEEKER.address not in recipients, "回复全部必须排除当前账户"
    assert draft["to"], "至少要有发件人"

    # 详情里也能看到其他收件人 / 抄送信息。
    detail = client.get(f"/api/mail/messages/{multi['id']}").json()
    assert detail["to"] and detail["can_reply_all"] is True


def test_reply_draft_keeps_quote_out_of_the_body(client, servers):
    """Q-15：正文只留用户要写的话，引用单独放 ``quoted_text``（不预填称呼、不重复）。"""
    imap, smtp = servers
    seed_standard(imap)
    account = _create_account(client, imap, smtp)
    _sync(client, account["id"])
    item = _by_subject(_list(client, view="all", limit=100), "面试邀请")

    draft = client.get(f"/api/mail/messages/{item['id']}/reply-draft").json()
    assert draft["body_text"] == "", "编辑区不得预填称呼与引用"
    quoted = draft["quoted_text"]
    assert "写道：" in quoted
    assert "\n> " in quoted, "引用要能以 > 行展示"
    assert "您好：" not in draft["body_text"] + quoted.split("\n")[0], (
        "不再预填称呼（自称自呼的根源）"
    )


def test_recognition_confirm_writes_only_after_opt_in(client, servers):
    imap, smtp = servers
    seed_standard(imap)
    account = _create_account(client, imap, smtp)
    _sync(client, account["id"])
    item = _by_subject(_list(client, view="job"), "面试邀请")
    detail = client.get(f"/api/mail/messages/{item['id']}").json()
    recognition = detail["recognition"]
    assert recognition["reasons"], "识别结果必须带可解释依据"
    assert recognition["suggested_status"], "面试邮件应给出建议进度"

    # 只点「已确认」不勾选任何写入：业务表零写入。
    empty = client.post(f"/api/mail/messages/{item['id']}/recognition/confirm", json={})
    assert empty.status_code == 200, empty.text
    assert empty.json()["applied"] == []
    with _db() as db:
        assert db.query(ApplicationTrack).count() == 0
        assert db.query(Reminder).count() == 0

    # 勾选后写入：进度记录带来源邮件 id，提醒可创建。
    response = client.post(
        f"/api/mail/messages/{item['id']}/recognition/confirm",
        json={
            "apply_track": True,
            "create_reminder": True,
            "reminder": {
                "title": "面试提醒",
                "remind_at": "2030-01-01T09:00:00",
                "kind": "interview",
            },
        },
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert "track_created" in body["applied"]
    with _db() as db:
        track = db.query(ApplicationTrack).one()
        assert track.source_mail_message_id == item["id"]
        reminder = db.query(Reminder).one()
        assert reminder.source_mail_message_id == item["id"]
        thread = db.get(MailThread, detail["thread"]["id"])
        assert thread is not None and thread.recognition_confirmed_at is not None


def test_send_mail_with_device_attachment_and_failure_keeps_draft(client, servers):
    imap, smtp = servers
    seed_standard(imap)
    account = _create_account(client, imap, smtp)
    _sync(client, account["id"])

    upload = client.post(
        "/api/mail/attachments/upload",
        files={"file": ("我的简历.pdf", b"%PDF-1.4 fixture resume bytes", "application/pdf")},
    )
    assert upload.status_code == 200, upload.text
    pick = upload.json()["pick"]
    payload = {
        "account_id": account["id"],
        "kind": "compose",
        "to": ["hr@acme.example.test"],
        "subject": "应聘后端工程师 - 测试",
        "body_text": "您好，附件是我的简历，请查收。",
        "attachments": [pick],
    }
    sent = client.post("/api/mail/send", json=payload)
    assert sent.status_code == 200, sent.text
    assert sent.json()["ok"] is True
    captured = smtp.wait_for_message(timeout=10)
    assert captured.subject == "应聘后端工程师 - 测试"
    attachments = captured.attachments()
    assert attachments and attachments[0][0] == "我的简历.pdf"
    assert b"fixture resume bytes" in attachments[0][2]

    # 失败路径：SMTP DATA 返回 451，接口给出可读错误 + 草稿 id，草稿标记 failed。
    smtp.reject_next_data()
    failed = client.post("/api/mail/send", json={**payload, "subject": "发送失败也要保留"})
    assert failed.status_code == 502, failed.text
    saved_draft_id = failed.json()["saved_draft_id"]
    assert saved_draft_id
    with _db() as db:
        draft = db.get(MailDraft, saved_draft_id)
        assert draft is not None
        assert draft.status == "failed" and draft.error
        assert draft.payload.get("body_text") == payload["body_text"]


def test_exclude_sent_filter_is_complement_of_sent_view(client, servers):
    """「不显示已发送」：默认关、与 sent 视图互补、sent 视图下被忽略。"""
    imap, smtp = servers
    seed_standard(imap)
    account = _create_account(client, imap, smtp)
    _sync(client, account["id"])

    all_page = _page(client, view="all", limit=100)
    sent_page = _page(client, view="sent", limit=100)
    assert sent_page["total"] > 0, "夹具需要已发送邮件，否则本用例不成立"
    assert all_page["total"] > sent_page["total"]

    # ① 默认不排除：未传参的调用方行为不变。
    assert _page(client, view="all", limit=100)["total"] == all_page["total"]

    # ② exclude_sent=1 数量下降，且与 sent 视图严格互补（total ≤ all total 不靠假设）。
    filtered = _page(client, view="all", limit=100, exclude_sent=1)
    assert filtered["total"] < all_page["total"]
    assert filtered["total"] == all_page["total"] - sent_page["total"]
    assert filtered["items"], "夹具应至少剩一封对方来信"
    for item in filtered["items"]:
        assert item["is_sent"] is False, item["subject"]
        assert item["folder_role"] != "sent", item["subject"]

    # ③ view=sent 时忽略该参数：仍是 sent 全量，不被清空。
    sent_ignored = _page(client, view="sent", limit=100, exclude_sent=1)
    assert sent_ignored["total"] == sent_page["total"]
    assert sent_ignored["items"], sent_ignored


def test_two_accounts_unified_view_and_reply_uses_original_account(client, servers):
    imap, smtp = servers
    seed_standard(imap)
    seed_second_account(imap, CAREER)
    first = _create_account(client, imap, smtp, JOBSEEKER)
    second = _create_account(client, imap, smtp, CAREER)
    _sync(client, first["id"])
    _sync(client, second["id"])

    account_ids = {item["account"]["id"] for item in _list(client, view="all", limit=100)}
    assert {first["id"], second["id"]} <= account_ids, "统一视图要保留每封邮件的账户身份"
    career_item = _by_subject(_list(client, view="all", limit=100), "数据分析师")
    draft = client.get(f"/api/mail/messages/{career_item['id']}/reply-draft").json()
    assert draft["account_id"] == second["id"], "回复默认使用原接收账户"


def test_sync_status_reports_paused_reauth_account(client, db_session):
    """授权失效账户被调度器跳过：状态接口如实回显暂停态与账户，不含凭据。"""
    paused = MailAccount(
        dataset_key=current_dataset_key(),
        provider="imap",
        email_address="paused@example.test",
        status=MAIL_ACCOUNT_REAUTH_REQUIRED,
        status_reason="邮箱授权已失效，请重新授权该邮箱",
    )
    active = MailAccount(
        dataset_key=current_dataset_key(),
        provider="imap",
        email_address="active@example.test",
        status=MAIL_ACCOUNT_ACTIVE,
    )
    db_session.add_all([paused, active])
    db_session.commit()

    response = client.get("/api/mail/sync/status")
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["auto_sync_paused"] is True
    assert payload["paused_accounts"] == [
        {
            "id": paused.id,
            "email_address": "paused@example.test",
            "reason": "邮箱授权已失效，请重新授权该邮箱",
        }
    ]


def test_sync_status_not_paused_when_all_active(client, db_session):
    """全部账户正常时暂停态为空，不受其它账户影响。"""
    account = MailAccount(
        dataset_key=current_dataset_key(),
        provider="imap",
        email_address="active@example.test",
        status=MAIL_ACCOUNT_ACTIVE,
    )
    db_session.add(account)
    db_session.commit()

    response = client.get("/api/mail/sync/status")
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["auto_sync_paused"] is False
    assert payload["paused_accounts"] == []


def test_settings_put_wakes_scheduler(client, monkeypatch):
    """保存间隔/开关后唤醒后台线程按最新设置重算等待时机。"""
    calls: list[int] = []
    monkeypatch.setattr("app.services.mail.scheduler.wake_scheduler", lambda: calls.append(1))
    response = client.put("/api/mail/settings", json={"sync_interval_minutes": 5})
    assert response.status_code == 200, response.text
    assert calls == [1]
    assert response.json()["sync_interval_minutes"] == 5
    assert response.json()["auto_sync_enabled"] is True
