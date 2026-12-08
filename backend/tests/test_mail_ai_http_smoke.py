# SPDX-License-Identifier: Apache-2.0
"""邮件 AI HTTP 冒烟（services/mail_ai + 主 Agent 的 /api/mail/ai 路由）。

这一层只验证"主 Agent 的 API 按契约调到 C 的服务"这条接线，不重复测服务内部逻辑：

- 状态接口回显"未配置 DEEPSEEK_API_KEY / 模型固定 deepseek-flash"，不让设置页崩；
- 起草偏好 GET/PUT 走同一份 AppSetting（与设置页 ai 偏好同源）；
- 起草在未配置密钥时返回 200 + degraded/error（不是 500），并带回外发预览；
- 分类在开关未开 / 密钥未配置时返回结构化原因，不调用模型。

当前环境没有 DEEPSEEK_API_KEY 是预期状态：这里不伪造"真实模型调用成功"。
"""

from __future__ import annotations

from datetime import datetime

from app.models.mail_account import MailAccount, MailFolder
from app.models.mail_content import MailMessage, MailThread


def _message(db) -> MailMessage:
    account = MailAccount(provider="imap", email_address="me@example.com", status="active")
    db.add(account)
    db.flush()
    folder = MailFolder(account_id=account.id, remote_name="INBOX", role="inbox")
    db.add(folder)
    db.flush()
    thread = MailThread(account_id=account.id, subject_key="k", subject="面试邀请", participants=[])
    db.add(thread)
    db.flush()
    message = MailMessage(
        account_id=account.id,
        folder_id=folder.id,
        thread_id=thread.id,
        subject="面试邀请",
        from_address="hr@acme.com",
        body_text="请确认面试时间。",
        received_at=datetime(2026, 3, 1, 9, 0),
        recognition={},
    )
    db.add(message)
    db.commit()
    return message


def test_ai_status_endpoint_reports_not_configured(client, monkeypatch):
    monkeypatch.delenv("DEEPSEEK_API_KEY", raising=False)
    response = client.get("/api/mail/ai/status")
    assert response.status_code == 200
    body = response.json()
    assert body["configured"] is False
    assert body["model"] == "deepseek-flash"
    assert "DEEPSEEK_API_KEY" in body["reason"]
    assert body["classify_enabled"] is False


def test_ai_preferences_endpoint_roundtrip(client):
    response = client.put(
        "/api/mail/ai/preferences",
        json={"tone": "正式", "length": "short", "language": "zh", "instruction": "简洁"},
    )
    assert response.status_code == 200
    assert response.json()["tone"] == "正式"
    read = client.get("/api/mail/ai/preferences")
    assert read.status_code == 200
    assert read.json()["instruction"] == "简洁"
    assert read.json()["updated_at"]
    cleared = client.put("/api/mail/ai/preferences", json={"clear": True})
    assert cleared.status_code == 200
    assert cleared.json()["tone"] == ""


def test_draft_endpoint_degrades_when_key_missing(client, monkeypatch):
    monkeypatch.delenv("DEEPSEEK_API_KEY", raising=False)
    response = client.post(
        "/api/mail/ai/draft",
        json={"mode": "compose", "subject": "应聘后端工程师", "body_text": "你好"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["degraded"] is True
    assert body["body_text"] == ""
    assert "DEEPSEEK_API_KEY" in body["error"]
    assert body["model"] == "deepseek-flash"
    assert body["outbound_preview"]["body_sha256"]
    assert body["outbound_preview"]["persistence"] == "memory_only"


def test_classify_endpoint_requires_message_ids(client):
    response = client.post("/api/mail/ai/classify", json={"message_ids": []})
    assert response.status_code == 400
    assert "选择" in response.json()["detail"]


def test_classify_endpoint_reports_unconfigured_key(client, db_session, monkeypatch):
    monkeypatch.delenv("DEEPSEEK_API_KEY", raising=False)
    message = _message(db_session)
    from app.services.mail import settings as mail_settings

    mail_settings.save_mail_settings(db_session, {"ai_classify_enabled": True})
    response = client.post("/api/mail/ai/classify", json={"message_ids": [message.id]})
    assert response.status_code == 200
    body = response.json()
    assert body["items"] == []
    assert body["ai_used"] is False
    assert "DEEPSEEK_API_KEY" in body["error"]


class _FakeLlm:
    """HTTP 冒烟用假客户端：不联网、不伪造真实服务商响应，只验证接线与形状。"""

    def __init__(self, reply: str = "您好，我确认参加面试。") -> None:
        self.reply = reply
        self.calls: list[list[dict]] = []

    async def chat(self, messages, *, thinking: bool = True):
        self.calls.append(messages)
        return self.reply


def test_draft_endpoint_with_injected_fake_llm(client, db_session, monkeypatch):
    """没配真实 Key 时也能验证全链路：注入假客户端 → 可编辑草稿 + 外发预览。"""
    from app.services.mail_ai import llm as llm_module

    fake = _FakeLlm()
    monkeypatch.setattr(llm_module, "create_mail_llm", lambda **kwargs: fake)
    message = _message(db_session)
    response = client.post(
        "/api/mail/ai/draft",
        json={"mode": "reply", "message_id": message.id, "requirements": {"tone": "正式"}},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["degraded"] is False
    assert body["body_text"] == "您好，我确认参加面试。"
    assert body["subject"] == "Re: 面试邀请"
    assert body["model"] == "deepseek-flash"
    assert body["generated_at"]
    assert body["outbound_preview"]["body_sha256"]
    assert body["outbound_preview"]["persistence"] == "memory_only"
    assert body["context_used"]
    assert fake.calls and "请确认面试时间。" in "\n".join(item["content"] for item in fake.calls[0])


def test_classify_endpoint_with_injected_fake_llm(client, db_session, monkeypatch):
    """分类端点：注入假客户端 → 返回建议形状可被 API 的 MailAiClassifyItemOut 接受。"""
    import json

    from app.services.mail import settings as mail_settings
    from app.services.mail_ai import llm as llm_module

    message = _message(db_session)
    mail_settings.save_mail_settings(db_session, {"ai_classify_enabled": True})
    # 前置检查按"密钥已配置"放行，真实客户端由下面的 monkeypatch 换成假实现
    monkeypatch.setenv("DEEPSEEK_API_KEY", "sk-fake-not-real-0123456789")
    reply = json.dumps(
        {
            "items": [
                {
                    "message_id": message.id,
                    "category": "interview",
                    "confidence": 0.9,
                    "reasons": [{"code": "time", "label": "提到面试时间", "evidence": "请确认"}],
                    "evidence": "邮件主题与正文都是面试安排",
                    "suggested_status": "interview",
                }
            ]
        },
        ensure_ascii=False,
    )
    monkeypatch.setattr(llm_module, "create_mail_llm", lambda **kwargs: _FakeLlm(reply))
    response = client.post("/api/mail/ai/classify", json={"message_ids": [message.id]})
    assert response.status_code == 200
    body = response.json()
    assert body["ai_used"] is True
    assert body["error"] == ""
    item = body["items"][0]
    assert item["message_id"] == message.id
    assert item["category"] == "interview"
    assert item["source"] == "ai"
    assert item["confidence"] == 0.9
    assert item["reasons"][0]["label"] == "提到面试时间"
    # 落库是 API 层的显式动作（只写识别视图，不改 tracker/提醒）
    db_session.refresh(message)
    assert message.recognition["source"] == "ai"
