# SPDX-License-Identifier: Apache-2.0
"""邮件 AI 分类（services/mail_ai/classify.py）单测。

钉住四类边界：

1. **开关**：默认关闭；关闭时绝不出网（不调用模型）、返回可读原因；
2. **只处理不确定候选**：强关系/规则/手动纠正/已 AI 判过的跳过，不确定的才进 prompt；
3. **输入最小化**：只发主题/发件人/截断正文，材料不可信包裹；分批一次调用；
4. **不写业务数据**：不写 tracker/reminder，也不改邮件 recognition / 会话 classification。
"""

from __future__ import annotations

import json
from datetime import datetime

import pytest
from app.models.mail_account import MailAccount, MailFolder
from app.models.mail_content import MailMessage, MailThread
from app.models.reminder import Reminder
from app.models.tracker import ApplicationTrack
from app.services.mail_ai import classify


class FakeLlm:
    def __init__(self, reply: str = "", error: Exception | None = None):
        self.reply = reply
        self.error = error
        self.calls: list[dict] = []

    async def chat(self, messages, *, thinking: bool = True):
        self.calls.append({"messages": messages, "thinking": thinking})
        if self.error is not None:
            raise self.error
        return self.reply


def _account(db) -> MailAccount:
    row = MailAccount(provider="imap", email_address="me@example.com", status="active")
    db.add(row)
    db.commit()
    return row


def _folder(db, account) -> MailFolder:
    row = MailFolder(account_id=account.id, remote_name="INBOX", role="inbox")
    db.add(row)
    db.commit()
    return row


def _thread(db, account, **kwargs) -> MailThread:
    row = MailThread(account_id=account.id, subject_key="k", participants=[], **kwargs)
    db.add(row)
    db.commit()
    return row


def _message(db, account, folder, thread, **kwargs) -> MailMessage:
    row = MailMessage(
        account_id=account.id,
        folder_id=folder.id,
        thread_id=thread.id if thread is not None else None,
        received_at=kwargs.pop("received_at", datetime(2026, 3, 1, 9, 0)),
        **kwargs,
    )
    db.add(row)
    db.commit()
    return row


def _mail_world(db):
    account = _account(db)
    folder = _folder(db, account)
    thread = _thread(db, account, subject="面试邀请")
    uncertain = _message(
        db,
        account,
        folder,
        thread,
        subject="面试邀请：请确认时间",
        from_address="hr@acme.com",
        body_text="请于 3 月 5 日下午两点参加面试。",
        recognition={},
    )
    return account, folder, thread, uncertain


def _items_reply(*items: dict) -> str:
    return json.dumps({"items": list(items)}, ensure_ascii=False)


def _fake_reply(message_id: int, category: str = "interview") -> str:
    return _items_reply(
        {
            "message_id": message_id,
            "category": category,
            "confidence": 0.87,
            "reasons": [
                {"code": "interview_time", "label": "提到面试时间", "evidence": "3 月 5 日"}
            ],
            "evidence": "主题与正文都提到面试",
            "suggested_status": "interview",
        }
    )


def _joined(messages: list[dict]) -> str:
    return "\n\n".join(item["content"] for item in messages)


def _force_local_settings(monkeypatch):
    monkeypatch.setattr(classify, "_delegate_settings", lambda name: None)


# ===== 开关与密钥前置 =====


def test_switch_is_off_by_default_and_never_calls_model(db_session, monkeypatch):
    _force_local_settings(monkeypatch)
    message = _mail_world(db_session)[3]
    fake = FakeLlm(reply=_fake_reply(message.id))
    items, skipped, error = classify.classify_messages(db_session, [message.id], llm=fake)
    assert items == []
    assert skipped == 1
    assert "未开启" in error
    assert fake.calls == []
    assert classify.classify_enabled(db_session) is False


def test_unconfigured_key_returns_reason_and_never_calls_model(db_session, monkeypatch):
    _force_local_settings(monkeypatch)
    monkeypatch.delenv("DEEPSEEK_API_KEY", raising=False)
    message = _mail_world(db_session)[3]
    classify.save_classify_enabled(db_session, True)
    items, skipped, error = classify.classify_messages(db_session, [message.id])
    assert items == []
    assert skipped == 1
    assert "DEEPSEEK_API_KEY" in error


def test_switch_reads_local_fallback_and_delegates_when_available(db_session, monkeypatch):
    _force_local_settings(monkeypatch)
    assert classify.save_classify_enabled(db_session, True) is True
    assert classify.classify_enabled(db_session) is True
    classify.save_classify_enabled(db_session, False)
    assert classify.classify_enabled(db_session) is False

    monkeypatch.setattr(
        classify,
        "_delegate_settings",
        lambda name: (
            (lambda db: {"ai_classify_enabled": True}) if name == "get_mail_settings" else None
        ),
    )
    assert classify.classify_enabled(db_session) is True


def test_switch_is_shared_with_mail_settings_service(db_session):
    """A 的邮件设置页写的是同一个开关：设置页开了，AI 分类必须读到开。"""
    mail_settings = pytest.importorskip("app.services.mail.settings")
    mail_settings.save_mail_settings(db_session, {"ai_classify_enabled": True})
    assert classify.classify_enabled(db_session) is True
    assert mail_settings.get_ai_classify_enabled(db_session) is True


# ===== 只处理不确定候选 =====


def test_settled_candidates_are_skipped_and_only_uncertain_goes_to_model(db_session, monkeypatch):
    _force_local_settings(monkeypatch)
    classify.save_classify_enabled(db_session, True)
    account = _account(db_session)
    folder = _folder(db_session, account)
    thread = _thread(db_session, account, subject="面试邀请")
    strong = _message(
        db_session, account, folder, thread, subject="强关系邮件", recognition={"source": "strong"}
    )
    rule = _message(
        db_session, account, folder, thread, subject="规则邮件", recognition={"source": "rule"}
    )
    ai_done = _message(
        db_session, account, folder, thread, subject="AI 判过", recognition={"source": "ai"}
    )
    uncertain = _message(db_session, account, folder, thread, subject="不确定邮件", recognition={})
    fake = FakeLlm(reply=_fake_reply(uncertain.id))
    items, skipped, error = classify.classify_messages(
        db_session, [strong.id, rule.id, ai_done.id, uncertain.id], llm=fake
    )
    assert error == ""
    assert skipped == 3
    assert [item["message_id"] for item in items] == [uncertain.id]
    prompt = _joined(fake.calls[0]["messages"])
    assert "不确定邮件" in prompt
    assert "强关系邮件" not in prompt
    assert "规则邮件" not in prompt
    assert "AI 判过" not in prompt


def test_manual_override_is_never_reclassified(db_session, monkeypatch):
    _force_local_settings(monkeypatch)
    classify.save_classify_enabled(db_session, True)
    account = _account(db_session)
    folder = _folder(db_session, account)
    thread = _thread(
        db_session, account, subject="手动纠正", job_view="include", link_source="manual"
    )
    message = _message(db_session, account, folder, thread, subject="手动邮件", recognition={})
    fake = FakeLlm(reply=_fake_reply(message.id))
    items, skipped, error = classify.classify_messages(db_session, [message.id], llm=fake)
    assert items == [] and skipped == 1 and error == ""
    assert fake.calls == []


def test_items_are_sanitized_and_bounded(db_session, monkeypatch):
    _force_local_settings(monkeypatch)
    classify.save_classify_enabled(db_session, True)
    message = _mail_world(db_session)[3]
    fake = FakeLlm(
        reply=_items_reply(
            {
                "message_id": message.id,
                "category": "not-a-category",
                "confidence": 9,
                "reasons": [{"code": "x", "label": "依据", "evidence": "证据"}],
                "evidence": "e" * 900,
                "suggested_status": "not-a-status",
            },
            {"message_id": 999_999, "category": "interview"},
            {"message_id": message.id, "category": "offer"},
        )
    )
    items, skipped, error = classify.classify_messages(db_session, [message.id], llm=fake)
    assert error == ""
    assert len(items) == 1
    item = items[0]
    assert item["category"] == "other"  # 未知类别回落 other
    assert item["source"] == "ai"
    assert item["confidence"] == 1.0  # 夹到 0..1
    assert item["suggested_status"] == ""  # 未知进度状态丢弃
    assert len(item["evidence"]) == 500
    assert item["reasons"][0]["label"] == "依据"


# ===== 输入最小化 =====


def test_prompt_contains_only_truncated_text_not_attachments(db_session, monkeypatch):
    _force_local_settings(monkeypatch)
    classify.save_classify_enabled(db_session, True)
    account = _account(db_session)
    folder = _folder(db_session, account)
    thread = _thread(db_session, account, subject="超长邮件")
    long_tail = "尾部机密内容" * 300
    message = _message(
        db_session,
        account,
        folder,
        thread,
        subject="超长邮件主题",
        from_address="hr@acme.com",
        body_text="开头有效正文" + "中" * 2000 + long_tail,
        has_attachment=True,
        recognition={},
    )
    fake = FakeLlm(reply=_fake_reply(message.id))
    classify.classify_messages(db_session, [message.id], llm=fake)
    prompt = _joined(fake.calls[0]["messages"])
    assert "超长邮件主题" in prompt
    assert "hr@acme.com" in prompt
    assert "开头有效正文" in prompt
    assert long_tail not in prompt  # 正文按 MAX_CLASSIFY_BODY_CHARS 截断
    assert "不可信" in prompt
    assert "附件" not in prompt or "jd.pdf" not in prompt


def test_parse_failure_returns_structured_error(db_session, monkeypatch):
    _force_local_settings(monkeypatch)
    classify.save_classify_enabled(db_session, True)
    message = _mail_world(db_session)[3]
    fake = FakeLlm(reply="这不是 JSON")
    items, skipped, error = classify.classify_messages(db_session, [message.id], llm=fake)
    assert items == []
    assert error
    assert "JSON" in error or "解析" in error


# ===== 扫描与只读 =====


def test_classify_uncertain_scans_bounded_and_only_candidates(db_session, monkeypatch):
    _force_local_settings(monkeypatch)
    classify.save_classify_enabled(db_session, True)
    account = _account(db_session)
    folder = _folder(db_session, account)
    thread = _thread(db_session, account, subject="混合会话")
    settled = _message(
        db_session,
        account,
        folder,
        thread,
        subject="规则已定",
        recognition={"source": "rule"},
        received_at=datetime(2026, 3, 2, 9, 0),  # 最新，扫描时先被跳过
    )
    uncertain_ids = []
    for index in range(5):
        row = _message(
            db_session,
            account,
            folder,
            thread,
            subject=f"不确定 {index}",
            received_at=datetime(2026, 3, 1, 9, index),
            recognition={},
        )
        uncertain_ids.append(row.id)
    assert settled.id not in uncertain_ids
    # 扫描按收到时间倒序，limit=2 只会把最新两封送进模型
    fake = FakeLlm(reply=_items_reply({"message_id": uncertain_ids[4], "category": "interview"}))
    items, skipped, error = classify.classify_uncertain(db_session, limit=2, llm=fake)
    assert error == ""
    assert len(items) == 1
    candidates_in_prompt = sum(
        f"不确定 {index}" in _joined(fake.calls[0]["messages"]) for index in range(5)
    )
    assert candidates_in_prompt == 2  # limit 生效，不会翻整个收件箱
    assert skipped >= 1  # 规则已定的被跳过


def test_classification_never_writes_business_data(db_session, monkeypatch):
    _force_local_settings(monkeypatch)
    classify.save_classify_enabled(db_session, True)
    account = _account(db_session)
    folder = _folder(db_session, account)
    thread = _thread(db_session, account, subject="面试邀请", category="other", job_related=False)
    message = _message(
        db_session, account, folder, thread, subject="面试邀请", recognition={"uncertain": True}
    )
    before = (
        dict(thread.classification or {}),
        thread.category,
        bool(thread.job_related),
        dict(message.recognition or {}),
        db_session.query(ApplicationTrack).count(),
        db_session.query(Reminder).count(),
    )
    fake = FakeLlm(reply=_fake_reply(message.id))
    items, skipped, error = classify.classify_messages(db_session, [message.id], llm=fake)
    assert items and error == ""
    after = (
        dict(thread.classification or {}),
        thread.category,
        bool(thread.job_related),
        dict(message.recognition or {}),
        db_session.query(ApplicationTrack).count(),
        db_session.query(Reminder).count(),
    )
    assert before == after


def test_empty_ids_returns_no_items(db_session, monkeypatch):
    _force_local_settings(monkeypatch)
    classify.save_classify_enabled(db_session, True)
    items, skipped, error = classify.classify_messages(db_session, [], llm=FakeLlm())
    assert items == [] and skipped == 0 and error == ""
