# SPDX-License-Identifier: Apache-2.0
"""求职识别：分层规则、可解释依据、手动纠错优先、绝不写 tracker/reminder。"""

from __future__ import annotations

from app.models.mail_content import MailThread
from app.models.reminder import Reminder
from app.models.tracker import ApplicationTrack
from app.services.mail import recognition, sync
from app.services.mail.common import dataset_key
from app.services.mail.settings import save_ai_classify_enabled
from tests.test_mail_fakes import days_ago, fake_provider, make_account, make_raw


def _synced_thread(db):
    provider = fake_provider()
    provider.add_message(
        "INBOX",
        make_raw(
            message_id="<recog@acme.example.test>",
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


def test_rule_recognition_interview_with_reasons_and_record(db_session):
    thread, _account = _synced_thread(db_session)
    result = recognition.recognize_thread(db_session, thread)
    assert result["category"] == "interview"
    assert result["job_related"] is True
    assert result["source"] in {"rule", "strong"}
    assert result["reasons"]
    assert result["suggested_status"] == "interview"
    record = result["record"]
    assert record["company"], "应能从发件人域名推断公司"
    assert record["title"], "应能从主题推断岗位"
    assert record["status"] == "interview"


def test_recognition_writes_no_tracker_or_reminder(db_session):
    thread, _account = _synced_thread(db_session)
    recognition.apply_recognition(
        db_session, thread, recognition.recognize_thread(db_session, thread)
    )
    db_session.commit()
    assert db_session.query(ApplicationTrack).count() == 0
    assert db_session.query(Reminder).count() == 0


def test_manual_override_is_not_overwritten(db_session):
    thread, _account = _synced_thread(db_session)
    thread.job_view = "exclude"
    thread.job_related = False
    thread.job_related_source = "manual"
    thread.link_source = "manual"
    db_session.commit()

    result = recognition.recognize_thread(db_session, thread)
    assert result["source"] == "manual"
    recognition.apply_recognition(db_session, thread, result)
    db_session.refresh(thread)
    assert thread.job_view == "exclude", "手动移出求职视图不得被覆盖"
    assert thread.job_related is False, "手动 job_related 不得被自动判断改回"
    assert thread.job_related_source == "manual"
    # 分类没有手动入口：按最新规则刷新（面试邀请 → interview），仅做显示修正。
    assert thread.category == "interview"


def test_ai_classifier_only_used_when_enabled_and_uncertain(db_session):
    thread, _account = _synced_thread(db_session)
    calls: list[dict] = []

    def classifier(bundle: dict) -> dict:
        calls.append(bundle)
        return {"category": "offer", "job_related": True}

    # 默认关闭：即使有回调也不调用
    save_ai_classify_enabled(db_session, False)
    _ = recognition.recognize_thread(db_session, thread, ai_classifier=classifier)
    assert calls == []

    # 已命中的明确邮件不需要 AI（即使打开）
    save_ai_classify_enabled(db_session, True)
    _ = recognition.recognize_thread(db_session, thread, ai_classifier=classifier)
    assert calls == []

    # 造一个规则不确定的会话
    ambiguous = MailThread(
        dataset_key=dataset_key(),
        account_id=thread.account_id,
        subject="hi there",
        subject_key="hi there",
        participants=[],
    )
    db_session.add(ambiguous)
    db_session.commit()
    result = recognition.recognize_thread(db_session, ambiguous, ai_classifier=classifier)
    assert calls, "规则不确定时应请求注入的 AI 回调"
    assert result["source"] == "ai"
    assert result["ai_used"] is True
    assert result["category"] == "offer"


def test_reclassify_threads_returns_changed_count(db_session):
    thread, _account = _synced_thread(db_session)
    thread.category = "other"
    thread.classification = {}
    db_session.commit()
    changed = recognition.reclassify_threads(db_session, limit=50)
    assert changed >= 1
    db_session.refresh(thread)
    assert thread.category == "interview"


def test_strong_relation_linked_job_marks_job_related(db_session):
    thread, _account = _synced_thread(db_session)
    from app.models.job import Job

    job = Job(title="后端工程师", company="示例科技")
    db_session.add(job)
    db_session.commit()
    thread.linked_job_id = job.id
    thread.link_source = "strong"
    thread.job_view = "auto"
    db_session.commit()
    result = recognition.recognize_thread(db_session, thread)
    assert result["job_related"] is True
    codes = {reason["code"] for reason in result["reasons"]}
    assert "linked_job" in codes


# ===== 本轮误分类回归（真实数据形态的 fixture） =====


def _make_thread(
    db,
    *,
    subject: str,
    body: str,
    from_address: str = "hr@acme.example.test",
    category: str = "other",
    job_related: bool = False,
    job_view: str = "auto",
    link_source: str = "none",
    sent: bool = False,
    participants: list | None = None,
):
    """直接造一个会话 + 一封邮件（不跑同步，专测规则）。"""
    import uuid

    from app.models.mail_account import MailFolder
    from app.models.mail_content import MailMessage

    account = make_account(db, email_address=f"user-{uuid.uuid4().hex[:8]}@example.test")
    folder = MailFolder(
        dataset_key=account.dataset_key,
        account_id=account.id,
        remote_name="Sent" if sent else "INBOX",
        display_name="Sent" if sent else "INBOX",
        role="sent" if sent else "inbox",
        uidvalidity=1,
    )
    db.add(folder)
    db.flush()
    thread = MailThread(
        dataset_key=account.dataset_key,
        account_id=account.id,
        subject=subject,
        subject_key=subject.casefold(),
        participants=participants
        if participants is not None
        else [{"name": "", "address": from_address}],
        category=category,
        job_related=job_related,
        job_view=job_view,
        link_source=link_source,
        last_message_at=__import__("app.models.profile", fromlist=["utcnow"]).utcnow(),
    )
    db.add(thread)
    db.flush()
    message = MailMessage(
        dataset_key=account.dataset_key,
        account_id=account.id,
        folder_id=folder.id,
        thread_id=thread.id,
        message_id=f"<{uuid.uuid4().hex[:10]}@fixture.example.test>",
        subject=subject,
        from_address=from_address,
        to_list=[{"name": "", "address": account.email_address}],
        body_text=body,
        received_at=thread.last_message_at,
        is_sent=sent,
        origin="local" if sent else "remote",
        job_related=job_related,
    )
    db.add(message)
    db.commit()
    return thread, message, account


def test_rejection_buttons_and_links_do_not_trigger_rejection(db_session):
    # 途家真实数据形态：HTML 里的 RSVP 按钮文案「接受 / 拒绝 / 面试时间不合适」
    thread, _message, _account = _make_thread(
        db_session,
        subject="接受:途家网 视频面试邀约",
        body=(
            "请选择：接受  拒绝  面试时间不合适\n查看详情：https://example.test/rsvp?action=reject"
        ),
    )
    result = recognition.recognize_thread(db_session, thread)
    assert result["category"] != "rejection", "按钮文案/链接里的『拒绝』不能当拒信"
    assert result["category"] == "interview"


def test_offer_requires_explicit_offer_semantics(db_session):
    # 掌上先机真实数据形态：完善简历信息，正文有客套话「接受我们的邀请」
    thread, _message, _account = _make_thread(
        db_session,
        subject="邀请您完善简历信息-北京掌上先机",
        body="感谢您接受我们的邀请，请完善简历信息后继续流程。",
    )
    result = recognition.recognize_thread(db_session, thread)
    assert result["category"] != "offer", "客套话『接受我们的邀请』不是 Offer"
    assert result["job_related"] is True

    # 流程说明「…--发放录用通知」是未来时描述，不是已发 Offer
    process_thread, _m3, _a3 = _make_thread(
        db_session,
        subject="邀请您完善简历信息-北京掌上先机",
        body=(
            "还望尽快完善简历信息。招聘流程：投递简历--完善简历信息--简历筛选--"
            "测试/笔试/面试--发放录用通知"
        ),
    )
    process_result = recognition.recognize_thread(db_session, process_thread)
    assert process_result["category"] != "offer", "流程说明里的『发放录用通知』不能判成 Offer"

    offer_thread, _m, _a = _make_thread(
        db_session,
        subject="录用通知：后端工程师",
        body="恭喜，现正式向您发放 offer letter，请查收附件。",
    )
    assert recognition.recognize_thread(db_session, offer_thread)["category"] == "offer"


def test_assessment_notice_is_not_hr_reply(db_session):
    # 京东真实数据形态：测评通知，正文尾部有「请回复」
    thread, _message, _account = _make_thread(
        db_session,
        subject="【京东校招】JD YOUNG-实习生计划测评通知",
        body="请于本周内完成在线测评，完成后请回复确认。",
    )
    result = recognition.recognize_thread(db_session, thread)
    assert result["category"] == "assessment", "测评通知必须优先于 HR 回复"
    assert result["job_related"] is True


def test_hr_reply_requires_real_reply_context(db_session):
    reply_thread, _m, _a = _make_thread(
        db_session,
        subject="Re: 应聘进展咨询",
        body="收到，稍后回复您。",
    )
    assert recognition.recognize_thread(db_session, reply_thread)["category"] == "hr_reply"

    # 没有回复语境、也不是明确通知：不能因为出现「HR / 回复」就判 hr_reply
    plain_thread, _m2, _a2 = _make_thread(
        db_session,
        subject="HR 部门物料领取通知",
        body="请于周五前到前台领取。",
    )
    result = recognition.recognize_thread(db_session, plain_thread)
    assert result["category"] == "other"


def test_service_domain_never_becomes_known_company_domain(db_session):
    # 先有一个 job_related 会话"携带"了 github.com（历史数据污染形态）
    polluted_thread, _m, _a = _make_thread(
        db_session,
        subject="面试安排：后端工程师",
        body="请确认面试时间。",
        from_address="hr@realcorp.example.test",
        participants=[{"name": "", "address": "notify@github.com"}],
        category="interview",
        job_related=True,
    )
    assert polluted_thread is not None

    oauth_thread, _m2, _a2 = _make_thread(
        db_session,
        subject="GitHub OAuth application authorized",
        body="A third-party OAuth application has been authorized for your account.",
        from_address="notifications@github.com",
        participants=[{"name": "", "address": "notifications@github.com"}],
    )
    result = recognition.recognize_thread(db_session, oauth_thread)
    assert result["job_related"] is False, "GitHub OAuth 通知不得进入求职视图"
    assert result["category"] == "other"
    assert result["source"] != "strong"
    codes = {reason["code"] for reason in result["reasons"]}
    assert "known_company_domain" not in codes


def test_english_broad_words_do_not_trigger_job_related(db_session):
    broad_thread, _m, _a = _make_thread(
        db_session,
        subject="New application authorized",
        body="An application was authorized for your account. Position and career settings updated.",
        from_address="no-reply@service.example.test",
    )
    result = recognition.recognize_thread(db_session, broad_thread)
    assert result["job_related"] is False
    assert result["category"] == "other"

    # 明确短语仍然有效（job application / application received）
    explicit_thread, _m2, _a2 = _make_thread(
        db_session,
        subject="Your job application was received",
        body="Thank you for applying. We will contact you soon.",
        from_address="jobs@realcorp.example.test",
    )
    explicit = recognition.recognize_thread(db_session, explicit_thread)
    assert explicit["job_related"] is True
    assert explicit["category"] == "application_receipt"


def test_rules_version_migration_fixes_existing_data_and_keeps_manual(db_session):
    from app.services.mail.settings import (
        get_recognition_rules_version,
        save_recognition_rules_version,
    )

    auto_thread, _m, _a = _make_thread(
        db_session,
        subject="接受:途家网 视频面试邀约",
        body="请选择：接受  拒绝  面试时间不合适",
        category="rejection",
        job_related=False,
    )
    manual_thread, _m2, _a2 = _make_thread(
        db_session,
        subject="接受:途家网 视频面试邀约",
        body="请选择：接受  拒绝  面试时间不合适",
        category="rejection",
        job_related=False,
        job_view="exclude",
        link_source="manual",
    )
    save_recognition_rules_version(db_session, 0)
    db_session.commit()

    result = recognition.migrate_recognition_rules(db_session)
    assert result["previous_version"] == 0
    assert result["version"] == recognition.RECOGNITION_RULES_VERSION
    assert result["changed"] >= 1
    assert get_recognition_rules_version(db_session) == recognition.RECOGNITION_RULES_VERSION

    db_session.refresh(auto_thread)
    db_session.refresh(manual_thread)
    assert auto_thread.category == "interview", "规则版本迁移要把已有数据修正"
    # 手动纠错优先的是求职视图/关联字段；分类没有手动入口，仍按最新规则刷新，
    # 否则旧规则留下的错误分类标签会一直显示。
    assert manual_thread.category == "interview"
    assert manual_thread.job_view == "exclude", "手动移出求职视图不得被迁移覆盖"
    assert manual_thread.link_source == "manual", "手动关联来源不得被迁移覆盖"

    again = recognition.migrate_recognition_rules(db_session)
    assert again["skipped"] == "up_to_date"
    assert again["changed"] == 0


def test_tencent_comprehensive_assessment_subject_wins_over_body_interview(db_session):
    # 真实数据 id10：主题是综合素质测评，正文顺带提到「进入面试」——必须判 assessment。
    thread, _m, _a = _make_thread(
        db_session,
        subject="腾讯邀请你参加综合素质测评-请在48小时内完成",
        body="请于48小时内完成综合素质测评，通过后将进入面试环节。",
    )
    result = recognition.recognize_thread(db_session, thread)
    assert result["category"] == "assessment"
    assert result["job_related"] is True


def test_dji_application_invite_not_assessment_by_body_process(db_session):
    # 真实数据 id13：投递邀请主题 + 正文列出「简历筛选--在线测评--面试」流程 → 回执。
    thread, _m, _a = _make_thread(
        db_session,
        subject="欢迎投递 DJI 大疆 2027 “拓疆者” 校园招聘职位",
        body="招聘流程：简历筛选--在线测评--面试--录用。期待你的加入。",
    )
    result = recognition.recognize_thread(db_session, thread)
    assert result["category"] == "application_receipt"
    assert result["job_related"] is True


def test_jd_received_application_is_receipt(db_session):
    # 真实数据 id15：「已收到你的申请」是投递回执（此前因只认『您的申请』漏判）。
    thread, _m, _a = _make_thread(
        db_session,
        subject="【京东校招】我们已收到你的申请，请及时关注后续进展",
        body="你的申请已受理，请留意后续通知。",
    )
    result = recognition.recognize_thread(db_session, thread)
    assert result["category"] == "application_receipt"
    assert result["job_related"] is True
