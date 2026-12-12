# SPDX-License-Identifier: Apache-2.0
"""#22 邮件 AI 分类 handler：分批写回识别视图 + 取消真的停下执行线程。

与 ``test_ai_task_handlers_q10.py`` 同一口径：

- 成功用例断言 ``result_ref`` 里带回了分类条目，**并且**邮件识别视图真的被写回
  （这是"任务"与"同步端点"共用同一段落库逻辑的证据）；
- 取消用例让模型调用挂住：只有挂在 ``ctx.drive`` 上的协程才会被跨线程打断，
  线程随即退出——"只改数据库状态"的实现会挂到超时。

反证：把 handler 里的 ``ctx.drive(run())`` 换成 ``asyncio.run(run())``，取消打不到
挂起的调用，``_wait_thread_exited`` 5s 内拿不到结果 → 用例变红。
"""

from __future__ import annotations

import asyncio
import time
from datetime import datetime
from typing import Any

import pytest
from app.models.ai_task import AI_TASK_KIND_MAIL_AI_CLASSIFY
from app.models.mail_account import MailAccount, MailFolder
from app.models.mail_content import MailMessage, MailThread
from app.services.ai_task_runner import get_ai_task_runner, reset_ai_task_runner
from app.services.mail_ai import classify as mail_classify

TASK_PATH = "/api/ai-tasks"


@pytest.fixture(autouse=True)
def _reset_runner():
    yield
    reset_ai_task_runner()


def _create_task(client, payload: dict[str, Any], label: str = "") -> int:
    response = client.post(
        TASK_PATH, json={"kind": AI_TASK_KIND_MAIL_AI_CLASSIFY, "payload": payload, "label": label}
    )
    assert response.status_code == 201, response.text
    return int(response.json()["id"])


def _wait(client, task_id: int, expected: str, timeout: float = 10.0) -> dict[str, Any]:
    deadline = time.monotonic() + timeout
    latest: dict[str, Any] = {}
    while time.monotonic() < deadline:
        response = client.get(f"{TASK_PATH}/{task_id}")
        assert response.status_code == 200, response.text
        latest = response.json()
        if latest["status"] == expected:
            return latest
        time.sleep(0.05)
    raise AssertionError(f"任务未在 {timeout}s 内进入 {expected}，最后状态：{latest}")


def _cancel_and_wait(client, task_id: int, timeout: float = 10.0) -> dict[str, Any]:
    started = time.monotonic()
    response = client.post(f"{TASK_PATH}/{task_id}/cancel")
    assert response.status_code == 200, response.text
    done = _wait(client, task_id, "canceled", timeout=timeout)
    assert time.monotonic() - started < 5.0
    return done


def _wait_thread_exited(task_id: int, timeout: float = 3.0) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if not get_ai_task_runner().is_running(task_id):
            return
        time.sleep(0.05)
    raise AssertionError(f"任务 {task_id} 取消后执行线程仍未退出")


def _mail_world(db, count: int = 1) -> list[MailMessage]:
    account = MailAccount(provider="imap", email_address="me@example.com", status="active")
    db.add(account)
    db.flush()
    folder = MailFolder(account_id=account.id, remote_name="INBOX", role="inbox")
    db.add(folder)
    db.flush()
    thread = MailThread(account_id=account.id, subject_key="k", participants=[], subject="面试邀请")
    db.add(thread)
    db.flush()
    messages: list[MailMessage] = []
    for index in range(count):
        message = MailMessage(
            account_id=account.id,
            folder_id=folder.id,
            thread_id=thread.id,
            subject=f"面试邀请 {index}",
            from_address="hr@acme.com",
            body_text="请确认面试时间。",
            received_at=datetime(2026, 3, 1, 9, 0),
            recognition={},
        )
        db.add(message)
        messages.append(message)
    db.commit()
    return messages


def _item(message_id: int, category: str = "interview") -> dict[str, Any]:
    return {
        "message_id": message_id,
        "category": category,
        "source": "ai",
        "confidence": 0.87,
        "reasons": [{"code": "interview_time", "label": "提到面试时间", "evidence": "3 月 5 日"}],
        "evidence": "主题与正文都提到面试",
        "suggested_status": "interview",
    }


def _patch_classify(monkeypatch, handler) -> list[list[int]]:
    """替换服务层协程；返回每批收到的 id（用于断言分批，不碰模型）。"""
    calls: list[list[int]] = []

    async def fake(db, message_ids, *, llm=None, environ=None):
        ids = list(message_ids)
        calls.append(ids)
        return [_item(message_id) for message_id in ids], 0, ""

    monkeypatch.setattr(mail_classify, "classify_messages_async", fake)
    _ = handler
    return calls


def test_classify_handler_writes_recognition_and_returns_items(monkeypatch, client, db_session):
    from app.services import ai_task_handlers_mail as handler_module

    messages = _mail_world(db_session, count=2)
    _patch_classify(monkeypatch, handler_module)

    task_id = _create_task(
        client, {"message_ids": [message.id for message in messages]}, "识别 2 封"
    )
    done = _wait(client, task_id, "succeeded")

    ref = done["result_ref"]
    assert ref["ai_used"] is True
    assert [item["message_id"] for item in ref["items"]] == [message.id for message in messages]
    assert ref["skipped"] == 0
    assert ref["error"] == ""

    db_session.expire_all()
    for message in messages:
        stored = db_session.get(MailMessage, message.id)
        assert stored.recognition["source"] == "ai"
        assert stored.recognition["category"] == "interview"
    # 会话类别也跟着前进（thread.job_view 默认 auto、没被手动改过）。
    thread = db_session.get(MailThread, messages[0].thread_id)
    assert thread.category == "interview"
    assert thread.job_related is True


def test_classify_handler_splits_batches_at_the_service_limit(monkeypatch, client, db_session):
    from app.services import ai_task_handlers_mail as handler_module

    messages = _mail_world(db_session, count=mail_classify.MAX_CLASSIFY_BATCH + 3)
    calls = _patch_classify(monkeypatch, handler_module)

    task_id = _create_task(client, {"message_ids": [message.id for message in messages]})
    done = _wait(client, task_id, "succeeded")

    assert [len(batch) for batch in calls] == [mail_classify.MAX_CLASSIFY_BATCH, 3]
    assert len(done["result_ref"]["items"]) == len(messages)


def test_classify_handler_requires_selected_messages(client):
    task_id = _create_task(client, {"message_ids": []})
    done = _wait(client, task_id, "failed")

    assert "没有选择要识别的邮件" in done["error"]


def test_classify_handler_surfaces_precheck_error(monkeypatch, client, db_session):
    messages = _mail_world(db_session)

    async def refused(db, message_ids, *, llm=None, environ=None):
        return [], len(list(message_ids)), "邮件 AI 分类未开启"

    monkeypatch.setattr(mail_classify, "classify_messages_async", refused)

    task_id = _create_task(client, {"message_ids": [message.id for message in messages]})
    done = _wait(client, task_id, "failed")

    # 没有结果要交回：失败原因落在 error 上，任务不假装成功。
    assert "未开启" in done["error"]
    assert done["result_ref"] in (None, {})
    db_session.expire_all()
    assert db_session.get(MailMessage, messages[0].id).recognition == {}


def test_classify_handler_cancel_interrupts_model_call(monkeypatch, client, db_session):
    messages = _mail_world(db_session, count=2)

    async def hanging(db, message_ids, *, llm=None, environ=None):
        await asyncio.sleep(3600)
        return [], 0, ""  # pragma: no cover - 被取消后不可达

    monkeypatch.setattr(mail_classify, "classify_messages_async", hanging)

    task_id = _create_task(client, {"message_ids": [message.id for message in messages]})
    _cancel_and_wait(client, task_id)
    # 执行线程真的退出（取消打断了挂起的模型调用），不是只改数据库状态。
    _wait_thread_exited(task_id)

    db_session.expire_all()
    # 取消后没有任何一条被写入：第一批还没判完就停了。
    for message in messages:
        assert db_session.get(MailMessage, message.id).recognition == {}
