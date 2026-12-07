# SPDX-License-Identifier: Apache-2.0
"""投投邮件只读工具（assistant_tools/mail_tools.py + _tools_specs_mail.py）单测。

覆盖 M12 的三组验收点：

1. **工具形状**：4 条只读工具声明齐全（permission=READ_ONLY、writes=False、object schema、
   描述非空、service_entry 指向真实 services 符号）；
2. **默认关闭与 policy 过滤**：投投范围未开启 → 四个工具全部结构化拒绝；模拟主 Agent
   注册后，scopes 里没有 mail 时工具不下发且直呼被拒（拒绝文案点名"数据范围"）；
3. **读取语义**：搜索/详情/会话/汇总都按范围收窄、不返回附件内容与凭据、读取不改
   is_read、不写 tracker/reminder/mail 业务数据；岗位联动与时间节点只是建议。
"""

from __future__ import annotations

import importlib
import json
from datetime import datetime

from app.models.job import Job
from app.models.mail_account import MailAccount, MailFolder
from app.models.mail_content import MailAttachment, MailMessage, MailThread
from app.models.reminder import Reminder
from app.models.tracker import ApplicationTrack
from app.services.assistant_tools import _registry, data_scope
from app.services.assistant_tools import policy as tool_policy
from app.services.assistant_tools._tools_specs_mail import MAIL_TOOLS
from app.services.assistant_tools.mail_tools import (
    _tool_get_mail_message,
    _tool_list_mail_threads,
    _tool_search_mail,
    _tool_summarize_mail_actions,
)
from app.services.mail_ai import scope

TOOL_NAMES = ("search_mail", "get_mail_message", "list_mail_threads", "summarize_mail_actions")
HANDLERS = {
    "search_mail": _tool_search_mail,
    "get_mail_message": _tool_get_mail_message,
    "list_mail_threads": _tool_list_mail_threads,
    "summarize_mail_actions": _tool_summarize_mail_actions,
}
ALL_SCOPES = frozenset({*data_scope.SCOPE_KEYS, "mail"})


def _account(db, address="me@example.com") -> MailAccount:
    row = MailAccount(provider="imap", email_address=address, status="active")
    db.add(row)
    db.commit()
    return row


def _folder(db, account) -> MailFolder:
    row = MailFolder(account_id=account.id, remote_name="INBOX", role="inbox")
    db.add(row)
    db.commit()
    return row


def _thread(
    db, account, *, subject: str, job_related: bool = True, needs_reply: bool = False, **kwargs
):
    row = MailThread(
        account_id=account.id,
        subject_key=subject.casefold(),
        subject=subject,
        participants=[],
        job_related=job_related,
        needs_reply=needs_reply,
        last_message_at=datetime(2026, 3, 1, 9, 0),
        last_inbound_at=datetime(2026, 3, 1, 9, 0) if needs_reply else None,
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


def _enable(db, *, mode="all", **kwargs) -> dict:
    return scope.save_assistant_scope(
        db,
        {
            "enabled": True,
            "scope": mode,
            "account_ids": list(kwargs.get("account_ids") or []),
            "thread_id": kwargs.get("thread_id"),
        },
    )


def _payload(result) -> dict:
    return json.loads(result.text)


def _world(db):
    account = _account(db)
    folder = _folder(db, account)
    job = Job(title="后端工程师", company="示例科技")
    db.add(job)
    db.commit()
    thread = _thread(
        db, account, subject="示例科技 面试邀请", needs_reply=True, linked_job_id=job.id
    )
    message = _message(
        db,
        account,
        folder,
        thread,
        subject="示例科技 面试邀请",
        from_name="HR",
        from_address="hr@acme.com",
        to_list=[{"address": "me@example.com"}],
        body_text="请于 3 月 5 日下午 14:30 参加线上面试，会议链接稍后发送。" + "补充说明。" * 1000,
        has_attachment=True,
        is_read=False,
        job_related=True,
    )
    attachment = MailAttachment(
        message_id=message.id,
        filename="resume.pdf",
        content_type="application/pdf",
        size_bytes=1234,
        source="remote",
        status="cached",
        cache_rel_path="mail_cache/secret.pdf",
        checksum="f" * 64,
    )
    db.add(attachment)
    plain_thread = _thread(db, account, subject="周末促销", job_related=False)
    plain = _message(
        db,
        account,
        folder,
        plain_thread,
        subject="周末促销",
        from_address="sale@shop.com",
        body_text="全场五折",
        job_related=False,
    )
    db.commit()
    return {
        "account": account,
        "folder": folder,
        "job": job,
        "thread": thread,
        "message": message,
        "attachment": attachment,
        "plain_thread": plain_thread,
        "plain": plain,
    }


# ===== 工具声明形状 =====


def test_mail_tools_are_all_read_only_and_well_formed():
    assert tuple(tool.name for tool in MAIL_TOOLS) == TOOL_NAMES
    for tool in MAIL_TOOLS:
        assert tool.description.strip()
        assert tool.parameters["type"] == "object"
        assert isinstance(tool.parameters.get("properties"), dict)
        assert tool.permission is not None
        assert tool.permission.is_write is False
        assert tool.writes is False
        assert tool.requires_web_search is False
        assert isinstance(tool.service_entry, str)
        assert tool.handler is HANDLERS[tool.name]
        # service_entry 必须能 import 到真实符号（主 Agent 注册后守卫同口径）
        module_path, _, attribute = ("app.services." + tool.service_entry).rpartition(".")
        assert hasattr(importlib.import_module(module_path), attribute)


def test_every_required_argument_is_declared():
    by_name = {tool.name: tool for tool in MAIL_TOOLS}
    assert by_name["get_mail_message"].parameters["required"] == ["message_id"]
    for name in ("search_mail", "list_mail_threads", "summarize_mail_actions"):
        assert by_name[name].parameters["required"] == []


# ===== 默认关闭 =====


def test_all_tools_refuse_when_mail_scope_disabled(db_session):
    world = _world(db_session)
    assert scope.get_assistant_scope(db_session)["enabled"] is False
    arguments = {
        "search_mail": {"query": "面试"},
        "get_mail_message": {"message_id": world["message"].id},
        "list_mail_threads": {},
        "summarize_mail_actions": {},
    }
    for name, handler in HANDLERS.items():
        result = handler(db_session, arguments[name])
        payload = _payload(result)
        assert result.changed is False
        assert payload["code"] == "mail_scope_disabled"
        assert "尚未开启" in payload["error"]
    # 被拒绝的读取不能偷偷改变已读状态
    db_session.refresh(world["message"])
    assert world["message"].is_read is False


# ===== 模拟主 Agent 注册后的 policy 过滤 =====


def _register_temporarily(monkeypatch):
    # 主 Agent 之后会真的把 MAIL_TOOLS 注册进 _registry；这里按名字去重，避免重复追加。
    registered = {tool.name for tool in _registry._TOOLS}
    extra = tuple(tool for tool in MAIL_TOOLS if tool.name not in registered)
    monkeypatch.setattr(_registry, "_TOOLS", _registry._TOOLS + extra)
    for name in TOOL_NAMES:
        monkeypatch.setitem(data_scope.TOOL_SCOPE, name, "mail")
    monkeypatch.setitem(data_scope.SCOPE_LABELS, "mail", "求职邮件")


def _ctx(scopes):
    return tool_policy.build_context(scopes=frozenset(scopes))


def test_tools_are_hidden_and_refused_without_mail_scope(db_session, monkeypatch):
    _register_temporarily(monkeypatch)
    _enable(db_session, mode="all")
    visible = {
        item["function"]["name"] for item in _registry.tool_definitions(ctx=_ctx(ALL_SCOPES))
    }
    assert set(TOOL_NAMES) <= visible
    hidden = {
        item["function"]["name"]
        for item in _registry.tool_definitions(ctx=_ctx(ALL_SCOPES - {"mail"}))
    }
    assert hidden.isdisjoint(TOOL_NAMES)
    refusal = _registry.execute_tool(
        db_session, "search_mail", {"query": "面试"}, ctx=_ctx(ALL_SCOPES - {"mail"})
    )
    assert refusal.changed is False
    assert "数据范围「求职邮件」已被用户关闭" in refusal.text


def test_registered_tools_execute_through_registry(db_session, monkeypatch):
    _register_temporarily(monkeypatch)
    world = _world(db_session)
    _enable(db_session, mode="all")
    result = _registry.execute_tool(
        db_session, "search_mail", {"query": "面试"}, ctx=_ctx(ALL_SCOPES)
    )
    payload = _payload(result)
    assert result.changed is False
    assert payload["返回"] == 1
    assert payload["邮件"][0]["id"] == world["message"].id


# ===== 搜索 =====


def test_search_filters_dataset_tombstone_and_keyword(db_session):
    world = _world(db_session)
    _enable(db_session, mode="all")
    tomb = _message(
        db_session,
        world["account"],
        world["folder"],
        world["thread"],
        subject="已删除的面试邮件",
        body_text="面试",
        job_related=True,
        remote_deleted_at=datetime(2026, 3, 2, 9, 0),
    )
    other_dataset = _message(
        db_session,
        world["account"],
        world["folder"],
        world["thread"],
        subject="别的数据集面试",
        body_text="面试",
    )
    other_dataset.dataset_key = "other-dataset"
    db_session.commit()

    payload = _payload(_tool_search_mail(db_session, {"query": "面试", "limit": 10}))
    ids = [item["id"] for item in payload["邮件"]]
    assert world["message"].id in ids
    assert tomb.id not in ids
    assert other_dataset.id not in ids
    assert payload["范围"] == "全部邮件"

    filtered = _payload(_tool_search_mail(db_session, {"query": "促销"}))
    assert filtered["返回"] == 1
    assert filtered["邮件"][0]["subject"] == "周末促销"

    empty = _payload(_tool_search_mail(db_session, {"query": "不存在的关键词"}))
    assert empty["返回"] == 0
    assert "授权范围" in empty["说明"]


def test_search_respects_job_scope_and_unread_only(db_session):
    world = _world(db_session)
    _enable(db_session, mode="job")
    payload = _payload(_tool_search_mail(db_session, {}))
    assert [item["id"] for item in payload["邮件"]] == [world["message"].id]
    unread = _payload(_tool_search_mail(db_session, {"unread_only": True}))
    assert unread["返回"] == 1
    world["message"].is_read = True
    db_session.commit()
    assert _payload(_tool_search_mail(db_session, {"unread_only": True}))["返回"] == 0
    assert _payload(_tool_search_mail(db_session, {"limit": "bad"}))["返回"] >= 1


# ===== 详情 =====


def test_get_message_returns_body_metadata_without_attachment_content(db_session):
    world = _world(db_session)
    _enable(db_session, mode="all")
    result = _tool_get_mail_message(db_session, {"message_id": world["message"].id})
    payload = _payload(result)
    assert result.changed is False
    assert payload["found"] is True
    assert payload["subject"] == "示例科技 面试邀请"
    assert payload["body_truncated"] is True
    assert len(payload["body_text"]) == 4000
    assert "原" not in payload["body_text"]
    assert payload["attachments"][0]["filename"] == "resume.pdf"
    assert set(payload["attachments"][0]) == {
        "filename",
        "content_type",
        "size_bytes",
        "source",
        "status",
        "is_inline",
    }
    assert "cache_rel_path" not in result.text
    assert "secret.pdf" not in result.text
    assert "f" * 64 not in result.text
    assert payload["求职上下文"]["job"]["company"] == "示例科技"
    assert world["message"].is_read is False  # 读取不改已读


def test_get_message_out_of_scope_does_not_leak_subject(db_session):
    world = _world(db_session)
    _enable(db_session, mode="job")
    payload = _payload(_tool_get_mail_message(db_session, {"message_id": world["plain"].id}))
    assert payload["found"] is False
    assert payload["code"] == "out_of_scope"
    assert "周末促销" not in json.dumps(payload, ensure_ascii=False)
    missing = _payload(_tool_get_mail_message(db_session, {"message_id": 999_999}))
    assert missing["found"] is False
    assert missing["code"] == "not_found"


# ===== 会话列表 =====


def test_list_threads_filters_and_job_scope(db_session):
    world = _world(db_session)
    _enable(db_session, mode="all")
    payload = _payload(_tool_list_mail_threads(db_session, {"limit": 10}))
    assert payload["返回"] == 2
    assert payload["范围"] == "全部邮件"

    keyword = _payload(_tool_list_mail_threads(db_session, {"query": "面试"}))
    assert [item["id"] for item in keyword["会话"]] == [world["thread"].id]

    reply_only = _payload(_tool_list_mail_threads(db_session, {"needs_reply": True}))
    assert [item["id"] for item in reply_only["会话"]] == [world["thread"].id]

    _enable(db_session, mode="job")
    job_only = _payload(_tool_list_mail_threads(db_session, {}))
    assert [item["id"] for item in job_only["会话"]] == [world["thread"].id]


# ===== 汇总 =====


def test_summarize_actions_read_only_suggestions(db_session):
    world = _world(db_session)
    _enable(db_session, mode="all")
    track = ApplicationTrack(company="示例科技", title="后端工程师", status="interview")
    db_session.add(track)
    suggest_thread = _thread(
        db_session, world["account"], subject="示例科技 二面安排", job_related=True
    )
    _message(
        db_session,
        world["account"],
        world["folder"],
        suggest_thread,
        subject="示例科技 二面安排",
        body_text="二面安排在下周。",
        job_related=True,
    )
    db_session.commit()
    before = (
        db_session.query(ApplicationTrack).count(),
        db_session.query(Reminder).count(),
        dict(world["thread"].classification or {}),
    )
    result = _tool_summarize_mail_actions(db_session, {"limit": 5})
    payload = _payload(result)
    assert result.changed is False
    assert payload["统计"]["待回复"] == 1
    assert payload["待回复"][0]["thread_id"] == world["thread"].id
    kinds = {item["kind"] for item in payload["时间节点"]}
    assert "interview" in kinds
    assert "3月5日" in payload["时间节点"][0]["at_text"]
    suggestion = payload["岗位联动建议"][0]
    assert suggestion["thread_id"] == suggest_thread.id
    assert suggestion["suggested_track_id"] == track.id
    assert suggestion["company"] == "示例科技"
    assert "手动关联" in suggestion["建议"]
    after = (
        db_session.query(ApplicationTrack).count(),
        db_session.query(Reminder).count(),
        dict(world["thread"].classification or {}),
    )
    assert before == after
    db_session.refresh(world["message"])
    assert world["message"].is_read is False


def test_summarize_respects_accounts_scope(db_session):
    world = _world(db_session)
    second = _account(db_session, "other@example.com")
    folder = _folder(db_session, second)
    thread = _thread(db_session, second, subject="第二账户面试", job_related=True, needs_reply=True)
    _message(
        db_session,
        second,
        folder,
        thread,
        subject="第二账户面试",
        body_text="面试",
        job_related=True,
    )
    _enable(db_session, mode="accounts", account_ids=[world["account"].id])
    payload = _payload(_tool_summarize_mail_actions(db_session, {}))
    assert [item["thread_id"] for item in payload["待回复"]] == [world["thread"].id]
