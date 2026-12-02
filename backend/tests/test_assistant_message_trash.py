# SPDX-License-Identifier: Apache-2.0
"""#12 助手消息软删除：回收站可恢复 + 所有入口读不到 + 摘要/记忆来源清理 + 生成中禁删。

守五件事：

1. **软删除而不是物理删除**：行还在，``deleted_at`` 非空，回收站能看到并恢复；
2. **读取口全部关闭**：历史快照、会话详情（含分页与计数）、更早消息、上一问、标题判定、
   记忆抽取、压缩用量、导出、助手回读历史对话工具、重新生成；
3. **生成中禁删**：``status='pending'`` → 409，且不会误删；
4. **派生数据清理**：摘要覆盖到被删消息 → 整段摘要作废；记忆来源消息被删 → 置 NULL
   （保留会话线索），与手填记忆（两者皆空）可区分；
5. **写入收尾跳过已删消息**：用户删掉正在收尾的消息，不能被写回去"复活"。
"""

from __future__ import annotations

import json

import pytest
from app.models.assistant import ChatConversation, ChatMessage
from app.models.assistant_memory import AssistantMemory
from app.models.profile import utcnow
from app.services import trash
from app.services.assistant import assistant_persistence as persistence
from app.services.assistant import assistant_title, memory_extract
from app.services.assistant.assistant_compaction_store import (
    load_compaction,
    save_compaction,
)
from app.services.assistant.assistant_conversations import (
    conversation_messages,
    delete_messages,
    list_conversations,
    next_message_after,
    previous_user_message,
    read_conversation,
    read_earlier_messages,
)
from app.services.assistant_tools.data_tools import chat_history
from app.services.conversation_export import conversation_to_text
from fastapi import HTTPException


def _conversation(db, title="软删除验证") -> ChatConversation:
    conversation = ChatConversation(title=title, surface="page")
    db.add(conversation)
    db.commit()
    return conversation


def _message(db, conversation_id, role, content, **kwargs) -> ChatMessage:
    message = ChatMessage(
        conversation_id=conversation_id,
        role=role,
        content=content,
        attachments=[],
        context=kwargs.pop("context", {}),
        status=kwargs.pop("status", "complete"),
        **kwargs,
    )
    db.add(message)
    db.commit()
    return message


def _seed_turn(db, conversation, question="问题一", answer="回答一"):
    user = _message(db, conversation.id, "user", question)
    assistant = _message(db, conversation.id, "assistant", answer)
    return user, assistant


# ===== 1. 软删除本身 =====


def test_delete_marks_row_instead_of_removing_it(db_session):
    conversation = _conversation(db_session)
    user, assistant = _seed_turn(db_session, conversation)

    deleted = delete_messages(db_session, conversation.id, [user.id])

    assert deleted == 1
    row = db_session.get(ChatMessage, user.id)
    assert row is not None and row.deleted_at is not None
    # 另一条不受影响
    assert db_session.get(ChatMessage, assistant.id).deleted_at is None
    # 删除后再删一次：已不在活动集合里，返回 0（不刷新删除时间）。
    first_stamp = row.deleted_at
    assert delete_messages(db_session, conversation.id, [user.id]) == 0
    assert db_session.get(ChatMessage, user.id).deleted_at == first_stamp


def test_delete_clears_quoted_reference_but_keeps_snapshot(db_session):
    conversation = _conversation(db_session)
    quoted = _message(db_session, conversation.id, "assistant", "被引用的回答")
    followup = _message(
        db_session,
        conversation.id,
        "user",
        "追问",
        quoted_message_id=quoted.id,
        context={"quoted": {"id": quoted.id, "content": "被引用的回答"}},
    )

    delete_messages(db_session, conversation.id, [quoted.id])

    db_session.expire_all()
    refreshed = db_session.get(ChatMessage, followup.id)
    assert refreshed.quoted_message_id is None
    assert (refreshed.context or {}).get("quoted", {}).get("content") == "被引用的回答"


# ===== 2. 所有读取口 =====


def test_all_conversation_read_paths_skip_deleted(db_session):
    conversation = _conversation(db_session)
    first, first_answer = _seed_turn(db_session, conversation, "第一问", "第一答")
    second, second_answer = _seed_turn(db_session, conversation, "第二问", "第二答")
    delete_messages(db_session, conversation.id, [first.id, first_answer.id])

    # 历史快照：只剩第二轮
    assert [
        item["content"] for item in persistence.history_snapshot(db_session, conversation.id)
    ] == [
        "第二问",
        "第二答",
    ]
    # 最新助手消息：被删的那条不再算"最新"
    latest = persistence.latest_assistant_message(db_session, conversation.id)
    assert latest is not None and latest.id == second_answer.id
    # 详情（全量 + 分页）与总数
    detail = read_conversation(conversation.id, db_session)
    assert [m.id for m in detail.messages] == [second.id, second_answer.id]
    assert detail.messages_total == 2
    limited = read_conversation(conversation.id, db_session, message_limit=2)
    assert limited.messages_total == 2
    assert limited.has_earlier is False
    # 加载更早：第一轮已被删，没有更早的消息
    earlier, has_more = read_earlier_messages(conversation.id, second.id, 10, db_session)
    assert earlier == [] and has_more is False
    # 上一问 / 时间线后续判定
    assert previous_user_message(db_session, conversation.id, second_answer.id).id == second.id
    assert next_message_after(db_session, conversation.id, second_answer.id) is None
    # 列表计数与首条预览搜索
    brief = next(item for item in list_conversations(50, db_session) if item.id == conversation.id)
    assert brief.message_count == 2
    assert conversation.id not in [
        item.id for item in list_conversations(50, db_session, keyword="第一问")
    ]
    assert conversation.id in [
        item.id for item in list_conversations(50, db_session, keyword="第二问")
    ]
    # 整段导出：只剩第二轮
    exported_messages = conversation_messages(db_session, conversation.id)
    assert [m.id for m in exported_messages] == [second.id, second_answer.id]
    exported = conversation_to_text(
        db_session.get(ChatConversation, conversation.id), exported_messages
    )
    assert "第一问" not in exported and "第一答" not in exported
    assert "第二问" in exported and "第二答" in exported


def test_history_snapshot_keeps_surviving_messages(db_session):
    """只删一条时历史仍然完整（删除不是"清空会话"）。"""
    conversation = _conversation(db_session)
    first, first_answer = _seed_turn(db_session, conversation, "旧问题", "旧回答")
    second, _ = _seed_turn(db_session, conversation, "新问题", "新回答")
    delete_messages(db_session, conversation.id, [first.id])

    history = persistence.history_snapshot(db_session, conversation.id)
    assert [item["content"] for item in history] == ["旧回答", "新问题", "新回答"]


def test_assistant_tool_cannot_read_deleted_messages(db_session):
    """最危险的漏点：放宽模式的「读完整对话」工具。"""
    conversation = _conversation(db_session, "工具回读")
    user, answer = _seed_turn(db_session, conversation, "机密问题", "机密回答")
    delete_messages(db_session, conversation.id, [user.id, answer.id])

    result = chat_history._tool_get_chat_conversation(
        db_session, {"conversation_id": conversation.id}
    )
    payload = json.loads(result.text)
    assert payload["消息"] == []


def test_title_and_memory_extraction_skip_deleted(db_session):
    conversation = _conversation(db_session)
    user, answer = _seed_turn(db_session, conversation, "想找什么工作", "答")
    delete_messages(db_session, conversation.id, [user.id, answer.id])

    # 标题判定："还没有 user 消息" —— 已删的不算
    assert assistant_title.should_auto_title(db_session, conversation.id, "新对话") is True
    # 记忆抽取的最近轮次
    assert memory_extract.recent_turns(db_session, conversation.id) == []


def test_compaction_usage_reads_skip_deleted(db_session):
    from app.services.assistant.assistant_compaction_store import _latest_usage

    conversation = _conversation(db_session)
    user, answer = _seed_turn(db_session, conversation)
    answer.context = {"context_usage": {"used": 123}}
    db_session.commit()
    assert _latest_usage(db_session, conversation.id) == {"used": 123}

    delete_messages(db_session, conversation.id, [answer.id])
    assert _latest_usage(db_session, conversation.id) == {}


# ===== 3. 生成中禁删 =====


def test_pending_message_delete_is_rejected(db_session):
    conversation = _conversation(db_session)
    pending = _message(db_session, conversation.id, "assistant", "", status="pending")

    with pytest.raises(HTTPException) as excinfo:
        delete_messages(db_session, conversation.id, [pending.id])
    assert excinfo.value.status_code == 409
    db_session.expire_all()
    assert db_session.get(ChatMessage, pending.id).deleted_at is None


def test_pending_rejection_does_not_delete_the_other_messages(db_session):
    """批量里混了一条生成中的：整批拒绝，不能删掉一半。"""
    conversation = _conversation(db_session)
    done, pending = _seed_turn(db_session, conversation)
    db_session.get(ChatMessage, pending.id).status = "pending"
    db_session.commit()

    with pytest.raises(HTTPException):
        delete_messages(db_session, conversation.id, [done.id, pending.id])
    db_session.expire_all()
    assert db_session.get(ChatMessage, done.id).deleted_at is None


# ===== 4. 摘要与记忆来源 =====


def test_deleting_covered_anchor_clears_compaction(db_session):
    conversation = _conversation(db_session)
    user, answer = _seed_turn(db_session, conversation)
    save_compaction(
        db_session,
        conversation.id,
        {
            "summary": {"text": "被删消息的摘要"},
            "covered_until_message_id": answer.id,
            "tokens_before": 100,
            "tokens_after": 10,
        },
    )
    assert load_compaction(db_session, conversation.id)["covered_until_message_id"] == answer.id

    delete_messages(db_session, conversation.id, [user.id])

    assert load_compaction(db_session, conversation.id) == {}


def test_deleting_message_after_anchor_keeps_compaction(db_session):
    """删锚点之后的消息不影响摘要：那段摘要里没有它。"""
    conversation = _conversation(db_session)
    user, answer = _seed_turn(db_session, conversation)
    save_compaction(
        db_session,
        conversation.id,
        {"summary": {"text": "摘要"}, "covered_until_message_id": user.id},
    )
    delete_messages(db_session, conversation.id, [answer.id])

    assert load_compaction(db_session, conversation.id)["covered_until_message_id"] == user.id


def test_memory_source_message_is_detached_not_deleted(db_session):
    conversation = _conversation(db_session)
    user, _answer = _seed_turn(db_session, conversation)
    memory = AssistantMemory(
        kind="city",
        key="",
        value="想在上海工作",
        confidence=1.0,
        source_conversation_id=conversation.id,
        source_message_id=user.id,
        status="active",
        source="extracted",
    )
    db_session.add(memory)
    db_session.commit()

    delete_messages(db_session, conversation.id, [user.id])

    db_session.expire_all()
    refreshed = db_session.get(AssistantMemory, memory.id)
    assert refreshed is not None
    assert refreshed.source_message_id is None
    # 会话线索保留：设置页据此显示「来源消息已删除」；手填记忆两者都空，可区分。
    assert refreshed.source_conversation_id == conversation.id


# ===== 5. 写入收尾跳过已删消息 =====


def test_stream_finish_skips_deleted_message(db_session):
    conversation = _conversation(db_session)
    _user, answer = _seed_turn(db_session, conversation, "问", "部分回答")
    delete_messages(db_session, conversation.id, [answer.id])

    result = persistence.finish_assistant_message(answer.id, content="完整回答", status="complete")
    assert result is None
    db_session.expire_all()
    row = db_session.get(ChatMessage, answer.id)
    assert row.content == "部分回答" and row.deleted_at is not None


def test_cancel_and_context_update_skip_deleted_message(db_session):
    """收尾跳过已删行的兜底：pending 删不掉，但状态可能先被别处标成已删，写入侧仍得让路。"""
    conversation = _conversation(db_session)
    pending = _message(db_session, conversation.id, "assistant", "", status="pending")
    pending.deleted_at = utcnow()
    db_session.commit()

    persistence.cancel_pending_assistant_message(pending.id, "中断")
    persistence.update_message_context(pending.id, {"usage": {"used": 1}})
    db_session.expire_all()
    row = db_session.get(ChatMessage, pending.id)
    assert row.status == "pending" and row.content == ""
    assert (row.context or {}).get("usage") is None


# ===== 6. 回收站：能看、能恢复 =====


def test_deleted_message_is_listed_in_trash_with_title_and_subtitle(db_session):
    conversation = _conversation(db_session, "会话标题甲")
    user, _answer = _seed_turn(db_session, conversation, "很长的问题" * 10, "回答")
    delete_messages(db_session, conversation.id, [user.id])

    items = trash.list_trashed(db_session, key="chat_message")
    row = next(item for item in items if item["id"] == user.id)
    assert row["type"] == "chat_message"
    assert row["title"] == ("很长的问题" * 10)[:40]
    assert row["subtitle"] == "会话标题甲"
    # 计数也能看到它（不被 ORM 的软删除过滤吞掉）
    assert trash.counts(db_session)["chat_message"] == 1


def test_restore_brings_the_message_back(db_session):
    conversation = _conversation(db_session)
    user, _answer = _seed_turn(db_session, conversation, "请恢复我", "答")
    delete_messages(db_session, conversation.id, [user.id])
    assert read_conversation(conversation.id, db_session).messages_total == 1

    # 关键：清掉身份映射，模拟"另一个请求/进程来恢复"——回收站必须在**查库**之后
    # 仍能拿到已软删的行（ORM 的统一过滤会把 Session.get 也挡掉，restore 自己放行）。
    db_session.expunge_all()
    assert trash.restore(db_session, "chat_message", user.id) is True

    db_session.expire_all()
    assert read_conversation(conversation.id, db_session).messages_total == 2
    assert [
        item["content"] for item in persistence.history_snapshot(db_session, conversation.id)
    ] == [
        "请恢复我",
        "答",
    ]
    assert trash.list_trashed(db_session, key="chat_message") == []


def test_purge_really_removes_the_row(db_session):
    conversation = _conversation(db_session)
    user, _answer = _seed_turn(db_session, conversation)
    delete_messages(db_session, conversation.id, [user.id])

    db_session.expunge_all()
    assert trash.purge(db_session, "chat_message", user.id) is True
    db_session.expire_all()
    assert db_session.get(ChatMessage, user.id) is None


# ===== 7. 重新生成读不到已删消息 =====


def test_regenerate_rejects_deleted_message(db_session, client):
    conversation = _conversation(db_session)
    _user, answer = _seed_turn(db_session, conversation)
    delete_messages(db_session, conversation.id, [answer.id])

    response = client.post(
        f"/api/assistant/conversations/{conversation.id}/messages/{answer.id}/regenerate",
        json={},
    )
    assert response.status_code == 404


def test_api_delete_returns_409_while_generating(db_session, client):
    conversation = _conversation(db_session)
    pending = _message(db_session, conversation.id, "assistant", "", status="pending")

    response = client.delete(
        f"/api/assistant/conversations/{conversation.id}/messages/{pending.id}",
        params={"surface": "page"},
    )
    assert response.status_code == 409

    db_session.expire_all()
    assert db_session.get(ChatMessage, pending.id).deleted_at is None
