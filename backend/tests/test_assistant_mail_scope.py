# SPDX-License-Identifier: Apache-2.0
"""投投邮件读取范围（services/mail_ai/scope.py）单测：默认关闭 + 四种范围矩阵。

任务书 2.8 的三条硬要求在这里钉死：

1. **默认关闭**：缺键/损坏/未知 scope 一律 fail-closed；关闭时所有读查询返回 None 或被拒；
2. **范围收窄**：job（只看求职邮件）/ current_thread（只看指定会话）/ accounts（只看指定
   账户）/ all（全部），越权数据不出现；数据集隔离与外部删除墓碑同样过滤；
3. **只读**：范围查询本身不写邮件行（读取不改 is_read）。

设置读写委托 A 的 services/mail/settings.py（同一 AppSetting 键）；A 未落地时退回本地
实现，因此本测试统一把委托入口换成 None，锁住 fallback 的行为，另有一条用例单独验证
委托路径的形状归一。
"""

from __future__ import annotations

import json
from datetime import datetime

import pytest
from app.models.mail_account import MailAccount, MailFolder
from app.models.mail_content import MailMessage, MailThread
from app.models.setting import AppSetting
from app.services.mail_ai import scope


def _account(db, address: str) -> MailAccount:
    row = MailAccount(provider="imap", email_address=address, status="active")
    db.add(row)
    db.commit()
    return row


def _folder(db, account) -> MailFolder:
    row = MailFolder(account_id=account.id, remote_name="INBOX", role="inbox")
    db.add(row)
    db.commit()
    return row


def _thread(db, account, *, subject: str, job_related: bool = False, **kwargs) -> MailThread:
    row = MailThread(
        account_id=account.id,
        subject_key=subject.casefold(),
        subject=subject,
        participants=[],
        job_related=job_related,
        **kwargs,
    )
    db.add(row)
    db.commit()
    return row


def _message(db, account, folder, thread, *, subject: str, **kwargs) -> MailMessage:
    row = MailMessage(
        account_id=account.id,
        folder_id=folder.id,
        thread_id=thread.id if thread is not None else None,
        subject=subject,
        received_at=kwargs.pop("received_at", datetime(2026, 3, 1, 9, 0)),
        **kwargs,
    )
    db.add(row)
    db.commit()
    return row


def _world(db):
    first = _account(db, "first@example.com")
    second = _account(db, "second@example.com")
    folder_first = _folder(db, first)
    folder_second = _folder(db, second)
    job_thread = _thread(db, first, subject="面试邀请", job_related=True)
    plain_thread = _thread(db, first, subject="周末促销", job_related=False)
    second_thread = _thread(db, second, subject="另一账户求职信", job_related=True)
    job_message = _message(db, first, folder_first, job_thread, subject="面试邀请")
    plain_message = _message(db, first, folder_first, plain_thread, subject="周末促销")
    second_message = _message(db, second, folder_second, second_thread, subject="另一账户求职信")
    return {
        "first": first,
        "second": second,
        "folder_first": folder_first,
        "folder_second": folder_second,
        "job_thread": job_thread,
        "plain_thread": plain_thread,
        "second_thread": second_thread,
        "job_message": job_message,
        "plain_message": plain_message,
        "second_message": second_message,
    }


def _force_local(monkeypatch):
    monkeypatch.setattr(scope, "_delegate", lambda name: None)


def _enable(db, *, mode: str = "job", account_ids=None, thread_id=None) -> dict:
    return scope.save_assistant_scope(
        db,
        {
            "enabled": True,
            "scope": mode,
            "account_ids": list(account_ids or []),
            "thread_id": thread_id,
        },
    )


def _thread_ids(db, query) -> list[int]:
    return [int(row.id) for row in query.all()]


# ===== 规范化 =====


def test_normalize_defaults_and_fail_closed_values():
    assert scope.normalize_assistant_scope(None) == {
        "enabled": False,
        "scope": "job",
        "account_ids": [],
        "thread_id": None,
    }
    normalized = scope.normalize_assistant_scope(
        {
            "enabled": 1,
            "scope": "unknown",
            "account_ids": [3, "3", -1, "x", 5],
            "thread_id": "0",
        }
    )
    assert normalized == {
        "enabled": True,
        "scope": "job",  # 未知 scope 回落默认
        "account_ids": [3, 5],  # 去重 + 只留正数
        "thread_id": None,
    }
    model_like = type(
        "Payload", (), {"model_dump": lambda self: {"enabled": True, "scope": "all"}}
    )()
    assert scope.normalize_assistant_scope(model_like)["scope"] == "all"


def test_get_defaults_to_disabled_when_missing_or_corrupt(db_session, monkeypatch):
    _force_local(monkeypatch)
    assert scope.get_assistant_scope(db_session) == scope.DEFAULT_SCOPE
    db_session.add(AppSetting(key=scope.SETTING_KEY, value="{bad json"))
    db_session.commit()
    assert scope.get_assistant_scope(db_session)["enabled"] is False
    db_session.query(AppSetting).delete()
    db_session.add(AppSetting(key=scope.SETTING_KEY, value=json.dumps(["not", "object"])))
    db_session.commit()
    assert scope.get_assistant_scope(db_session)["enabled"] is False


def test_save_and_read_roundtrip_stays_canonical(db_session, monkeypatch):
    _force_local(monkeypatch)
    saved = scope.save_assistant_scope(
        db_session,
        {"enabled": True, "scope": "accounts", "account_ids": [2, 2, 1], "thread_id": "9"},
    )
    assert saved == {
        "enabled": True,
        "scope": "accounts",
        "account_ids": [2, 1],
        "thread_id": 9,
    }
    assert scope.get_assistant_scope(db_session) == saved
    assert scope.scope_allows_mail(db_session) is True


def test_roundtrip_through_real_mail_settings_service(db_session):
    """A 的 services/mail/settings.py 是同一份 key；不 mock 时必须能往返。"""
    pytest.importorskip("app.services.mail.settings")
    saved = scope.save_assistant_scope(
        db_session, {"enabled": True, "scope": "accounts", "account_ids": [4, 4]}
    )
    assert saved["enabled"] is True
    assert saved["scope"] == "accounts"
    assert saved["account_ids"] == [4]
    row = db_session.get(AppSetting, scope.SETTING_KEY)
    assert json.loads(row.value)["enabled"] is True
    assert scope.get_assistant_scope(db_session)["scope"] == "accounts"


def test_delegation_normalizes_external_shape(db_session, monkeypatch):
    monkeypatch.setattr(
        scope,
        "_delegate",
        lambda name: (
            (lambda db: {"enabled": True, "scope": "current_thread", "thread_id": 7})
            if name == "get_assistant_scope"
            else None
        ),
    )
    data = scope.get_assistant_scope(db_session)
    assert data["enabled"] is True
    assert data["scope"] == "current_thread"
    assert data["thread_id"] == 7


def test_save_delegates_when_service_available(db_session, monkeypatch):
    captured = {}

    def writer(db, data):
        captured.update(data)
        return data

    monkeypatch.setattr(
        scope,
        "_delegate",
        lambda name: writer if name == "save_assistant_scope" else None,
    )
    scope.save_assistant_scope(db_session, {"enabled": True, "scope": "all", "account_ids": ["4"]})
    assert captured == {"enabled": True, "scope": "all", "account_ids": [4], "thread_id": None}


# ===== 范围矩阵 =====


def test_disabled_scope_returns_no_query(db_session, monkeypatch):
    _force_local(monkeypatch)
    world = _world(db_session)
    assert scope.scope_allows_mail(db_session) is False
    assert scope.readable_thread_filter(db_session, db_session.query(MailThread)) is None
    assert scope.readable_message_filter(db_session, db_session.query(MailMessage)) is None
    readable, reason = scope.message_readable(db_session, world["job_message"])
    assert readable is False
    assert "尚未开启" in reason
    assert scope.readable_message_ids(db_session) == []


def test_job_mode_only_exposes_job_related(db_session, monkeypatch):
    _force_local(monkeypatch)
    world = _world(db_session)
    _enable(db_session, mode="job")
    thread_query = scope.readable_thread_filter(db_session, db_session.query(MailThread))
    assert _thread_ids(db_session, thread_query) == [
        world["job_thread"].id,
        world["second_thread"].id,
    ]
    message_query = scope.readable_message_filter(db_session, db_session.query(MailMessage))
    message_ids = [int(row.id) for row in message_query.all()]
    assert set(message_ids) == {world["job_message"].id, world["second_message"].id}
    assert scope.message_readable(db_session, world["plain_message"])[0] is False


def test_job_mode_accepts_thread_level_job_related(db_session, monkeypatch):
    _force_local(monkeypatch)
    world = _world(db_session)
    # 会话级已判为求职邮件，但单封消息标记还没回填：按"任一为真"也算求职邮件。
    world["job_message"].job_related = False
    db_session.commit()
    _enable(db_session, mode="job")
    readable, reason = scope.message_readable(db_session, world["job_message"])
    assert readable is True
    assert reason == ""


def test_current_thread_requires_thread_id(db_session, monkeypatch):
    _force_local(monkeypatch)
    world = _world(db_session)
    _enable(db_session, mode="current_thread", thread_id=None)
    thread_query = scope.readable_thread_filter(db_session, db_session.query(MailThread))
    assert _thread_ids(db_session, thread_query) == []

    _enable(db_session, mode="current_thread", thread_id=world["plain_thread"].id)
    thread_query = scope.readable_thread_filter(db_session, db_session.query(MailThread))
    assert _thread_ids(db_session, thread_query) == [world["plain_thread"].id]
    explicit = scope.readable_thread_filter(
        db_session, db_session.query(MailThread), current_thread_id=world["job_thread"].id
    )
    assert _thread_ids(db_session, explicit) == [world["job_thread"].id]
    assert scope.message_readable(db_session, world["plain_message"])[0] is True
    assert scope.message_readable(db_session, world["job_message"])[1]


def test_accounts_mode_only_exposes_selected_accounts(db_session, monkeypatch):
    _force_local(monkeypatch)
    world = _world(db_session)
    _enable(db_session, mode="accounts", account_ids=[world["second"].id])
    thread_query = scope.readable_thread_filter(db_session, db_session.query(MailThread))
    assert _thread_ids(db_session, thread_query) == [world["second_thread"].id]
    assert scope.message_readable(db_session, world["second_message"])[0] is True
    assert scope.message_readable(db_session, world["job_message"])[0] is False

    _enable(db_session, mode="accounts", account_ids=[])
    empty = scope.readable_thread_filter(db_session, db_session.query(MailThread))
    assert _thread_ids(db_session, empty) == []


def test_all_mode_and_dataset_isolation(db_session, monkeypatch):
    _force_local(monkeypatch)
    world = _world(db_session)
    _enable(db_session, mode="all")
    other = _thread(db_session, world["first"], subject="别的数据集", job_related=True)
    other.dataset_key = "other-dataset"
    db_session.commit()
    thread_query = scope.readable_thread_filter(db_session, db_session.query(MailThread))
    ids = _thread_ids(db_session, thread_query)
    assert other.id not in ids
    assert set(ids) == {
        world["job_thread"].id,
        world["plain_thread"].id,
        world["second_thread"].id,
    }


def test_deleted_messages_are_filtered(db_session, monkeypatch):
    _force_local(monkeypatch)
    world = _world(db_session)
    _enable(db_session, mode="all")
    world["job_message"].remote_deleted_at = datetime(2026, 3, 2, 9, 0)
    db_session.commit()
    query = scope.readable_message_filter(db_session, db_session.query(MailMessage))
    ids = [int(row.id) for row in query.all()]
    assert world["job_message"].id not in ids


def test_reading_scope_does_not_change_read_state(db_session, monkeypatch):
    _force_local(monkeypatch)
    world = _world(db_session)
    _enable(db_session, mode="all")
    assert world["job_message"].is_read is False
    scope.message_readable(db_session, world["job_message"])
    scope.readable_message_ids(db_session)
    db_session.refresh(world["job_message"])
    assert world["job_message"].is_read is False


def test_default_setting_shape_matches_contract(monkeypatch):
    assert scope.DEFAULT_SCOPE == {
        "enabled": False,
        "scope": "job",
        "account_ids": [],
        "thread_id": None,
    }
    assert scope.SETTING_KEY == "mail_assistant_scope"
    assert scope.SCOPE_MODES == ("job", "current_thread", "accounts", "all")
    assert "默认关闭" in scope.DISABLED_REASON
