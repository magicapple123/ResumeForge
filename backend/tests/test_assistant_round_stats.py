# SPDX-License-Identifier: Apache-2.0
"""#33 收尾落库补「这一轮花了多少」：``duration_ms`` 与 ``tool_calls_count``。

两个字段都写在 ``ChatMessage.context``（JSON 列，零迁移），因此这里的断言全部走
"落库 → 重新读一遍"的路径：读回形状才是界面与历史消息真正看到的东西。
"""

from __future__ import annotations

from datetime import timedelta

from app.models.assistant import ChatConversation, ChatMessage
from app.models.profile import utcnow
from app.services.assistant.assistant_persistence import (
    elapsed_ms_since,
    finish_assistant_message,
)


def _message(db_session, *, context: dict | None = None, created_at=None) -> ChatMessage:
    conversation = ChatConversation(title="轮次统计")
    db_session.add(conversation)
    db_session.commit()
    message = ChatMessage(
        conversation_id=conversation.id,
        role="assistant",
        content="",
        context=context or {},
    )
    if created_at is not None:
        message.created_at = created_at
    db_session.add(message)
    db_session.commit()
    return message


def test_finish_writes_duration_and_tool_call_count(db_session):
    message = _message(
        db_session,
        context={"tool_calls": [{"name": "a"}, {"name": "b"}, {"name": "c"}]},
        created_at=utcnow() - timedelta(seconds=2),
    )

    saved = finish_assistant_message(message.id, content="回复", status="complete")
    assert saved is not None

    db_session.expire_all()
    reloaded = db_session.get(ChatMessage, message.id)
    assert reloaded is not None
    assert reloaded.context["tool_calls_count"] == 3
    # 造的消息创建于 2 秒前：时长应当落在 [2000, 2000+余量] 区间，不是 0 也不是负数。
    assert 2_000 <= reloaded.context["duration_ms"] < 60_000
    # 工具记录本身不被收尾动作冲掉（回看历史仍要能点开每一次调用）。
    assert len(reloaded.context["tool_calls"]) == 3


def test_tool_calls_count_is_zero_when_nothing_was_called(db_session):
    message = _message(db_session, context={"reasoning": "想了一下"})

    finish_assistant_message(message.id, content="回复", status="complete")

    db_session.expire_all()
    reloaded = db_session.get(ChatMessage, message.id)
    assert reloaded is not None
    # 没调工具是"确实是零"：写 0，界面据此不显示次数（而不是显示"0 次"）。
    assert reloaded.context["tool_calls_count"] == 0
    # 既有的思考过程必须还在——context 是整体替换语义，合并写回是这里唯一的安全做法。
    assert reloaded.context["reasoning"] == "想了一下"


def test_usage_and_round_stats_are_merged_together(db_session):
    message = _message(db_session, context={"reasoning": "想了一下"})
    usage = {"model": "m1", "prompt_tokens": 5, "completion_tokens": 7, "total_tokens": 12}

    finish_assistant_message(message.id, content="回复", status="complete", usage=usage)

    db_session.expire_all()
    reloaded = db_session.get(ChatMessage, message.id)
    assert reloaded is not None
    assert reloaded.context["usage"] == usage
    assert reloaded.context["reasoning"] == "想了一下"
    assert "duration_ms" in reloaded.context
    assert "tool_calls_count" in reloaded.context


def test_elapsed_ms_never_negative(db_session):
    # 时钟回拨 / 未来时间戳：算出来是负数时按 0 收口，不写一个负时长给界面。
    assert elapsed_ms_since(utcnow() + timedelta(minutes=5)) == 0
    assert elapsed_ms_since(None) is None
    # 脏数据（不是时间）算不出来就当没有，而不是让收尾抛错。
    assert elapsed_ms_since("2026-11-28") is None
