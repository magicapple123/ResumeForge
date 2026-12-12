# SPDX-License-Identifier: Apache-2.0
"""Q-25：reset「交回自动判断」跳过手动优先短路；关联字段不被清空。"""

from __future__ import annotations

from app.models.job import Job
from app.models.mail_content import MailMessage, MailThread
from app.schemas.mail_content import MailJobViewIn
from app.services import mail_links
from app.services.mail import recognition, sync
from tests.test_mail_fakes import days_ago, fake_provider, make_account, make_raw


def _synced_thread(db):
    provider = fake_provider()
    provider.add_message(
        "INBOX",
        make_raw(
            message_id="<reset@acme.example.test>",
            from_address="hr@acme.example.test",
            subject="面试邀请：后端工程师",
            text="邀请您参加本周四下午三点的线上面试。",
        ),
        internal_date=days_ago(1),
    )
    account = make_account(db)
    sync.sync_account_now(
        db, account.id, trigger="manual", full=True, provider_factory=lambda _a: provider
    )
    return db.query(MailThread).one(), account


def _mark_manual(db, thread, job) -> None:
    thread.job_view = "include"
    thread.job_related = True
    thread.job_related_source = "manual"
    thread.link_source = "manual"
    thread.linked_job_id = job.id
    db.commit()


def test_reset_skips_manual_short_circuit_and_keeps_links(db_session):
    thread, _account = _synced_thread(db_session)
    job = Job(title="后端实习生", company="Example Tech")
    db_session.add(job)
    db_session.commit()
    _mark_manual(db_session, thread, job)
    message = db_session.query(MailMessage).filter(MailMessage.thread_id == thread.id).first()

    result = mail_links.set_job_view(db_session, thread, message, MailJobViewIn(action="reset"))

    db_session.refresh(thread)
    assert thread.job_related_source != "manual", "reset 后不应再被手动来源短路"
    assert thread.linked_job_id == job.id, "关联岗位不得被 reset 清空"
    assert thread.linked_track_id is None
    assert thread.link_source == "manual", "link_source 关联标记保留，不随 reset 清空"
    assert result["linked_job_id"] == job.id


def test_recognize_without_ignore_manual_stays_short_circuited(db_session):
    thread, _account = _synced_thread(db_session)
    job = Job(title="后端实习生", company="Example Tech")
    db_session.add(job)
    db_session.commit()
    _mark_manual(db_session, thread, job)

    manual_result = recognition.recognize_thread(db_session, thread)
    assert manual_result["source"] == "manual", "默认行为：手动会话仍被短路"

    auto_result = recognition.recognize_thread(db_session, thread, ignore_manual=True)
    assert auto_result["source"] != "manual", "ignore_manual=True 应跳过手动短路"
