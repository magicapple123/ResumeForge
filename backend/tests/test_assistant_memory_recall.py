# SPDX-License-Identifier: Apache-2.0
"""#22 记忆召回：约束常驻、元问题全量召回、说明块与总量封顶。

与 ``test_assistant_memory.py`` 同源：后者守白名单/版本/API/抽取，本文件只覆盖
#22 引入的召回与注入策略。
"""

from datetime import timedelta

from app.models.assistant import ChatConversation, ChatMessage
from app.models.profile import utcnow
from app.services.assistant import memory


def _conversation(db_session, *, title: str = "测试对话") -> ChatConversation:
    conversation = ChatConversation(title=title)
    db_session.add(conversation)
    db_session.commit()
    db_session.refresh(conversation)
    return conversation


def _message(
    db_session,
    conversation: ChatConversation,
    role: str,
    content: str,
    *,
    minutes_ago: int = 0,
    status: str = "complete",
) -> ChatMessage:
    message = ChatMessage(
        conversation_id=conversation.id,
        role=role,
        content=content,
        status=status,
        created_at=utcnow() - timedelta(minutes=minutes_ago),
    )
    db_session.add(message)
    db_session.commit()
    db_session.refresh(message)
    return message


def test_constraint_memories_are_injected_every_round(db_session):
    """#22：约束类记忆常驻——与当前消息不相关也会被注入，且排在相关记忆之前。"""
    conversation = _conversation(db_session)
    memory.create_memory(db_session, kind="constraint", value="不要主动提薪资", key="c1")
    memory.create_memory(db_session, kind="city", value="杭州", key="city1")

    _message(db_session, conversation, "user", "帮我看看这个岗位")
    injected = memory.injected_memories(db_session, conversation.id)

    assert injected[0].kind == "constraint"
    # 城市记忆与本条消息不相关，不应出现在注入结果里。
    assert not any(item.kind == "city" for item in injected)


def test_memory_block_states_memory_takes_priority_over_profile(db_session):
    """记忆与个人资料冲突时，区块文案必须声明以记忆为准（#22 实测回修）。"""
    conversation = _conversation(db_session)
    memory.create_memory(db_session, kind="constraint", value="我叫果果", key="name")
    _message(db_session, conversation, "user", "我叫什么名字")

    block = memory.render_memory_block(db_session, conversation.id)
    assert "以本区块为准" in block
    # 2026-11-29 实机回修：只写"以本区块为准"仍会被 profile 块压过（模型答资料姓名），
    # 必须把优先级写进标题，并明确询问姓名时不得改用资料字段。
    assert "优先级最高" in block
    assert "不要改用个人资料里的字段" in block


def test_memory_query_words_recall_all_active_memories(db_session):
    """#22：元问题命中意图词 → 召回生效记忆，不走字面命中阈值；无关消息仍返回空。"""
    for value in ("杭州", "上海", "北京"):
        memory.create_memory(db_session, kind="city", value=value, key=value)

    recalled = memory.relevant_memories(db_session, "我叫什么？")
    assert len(recalled) == 3
    assert memory.relevant_memories(db_session, "今天天气怎么样") == []


def test_empty_memory_block_when_injection_switch_off(db_session):
    """#22：全局注入开关关闭时，连无命中说明块都不出现。"""
    conversation = _conversation(db_session)
    memory.create_memory(db_session, kind="city", value="杭州")
    _message(db_session, conversation, "user", "随便聊聊")

    memory.set_memory_injection(db_session, False)
    try:
        assert memory.render_memory_block(db_session, conversation.id) == ""
    finally:
        memory.set_memory_injection(db_session, True)


def test_empty_memory_block_when_conversation_is_temporary(db_session):
    """#22：临时会话（memory_off）不注入，也不出说明块。"""
    conversation = ChatConversation(title="临时", memory_off=True)
    db_session.add(conversation)
    db_session.commit()
    db_session.refresh(conversation)
    memory.create_memory(db_session, kind="city", value="杭州")
    _message(db_session, conversation, "user", "随便聊聊")

    assert memory.render_memory_block(db_session, conversation.id) == ""


def test_constraint_memories_respect_count_budget(db_session):
    """#22：约束常驻最多 5 条，累计 value 字数不超过 400。"""
    for index in range(7):
        memory.create_memory(
            db_session, kind="constraint", value=f"约束条款{index}", key=f"c{index}"
        )

    selected = memory.constraint_memories(db_session)
    assert len(selected) <= 5
    assert sum(len(item.value) for item in selected) <= 400


def test_injected_memories_dedupe_and_keep_total_cap(db_session):
    """#22：约束与相关按 id 去重，注入总量封顶 8 条。"""
    memory.create_memory(db_session, kind="constraint", value="约束甲", key="c1")
    for index in range(10):
        memory.create_memory(db_session, kind="city", value=f"城市{index}", key=f"city{index}")
    conversation = _conversation(db_session)
    _message(db_session, conversation, "user", "还记得我吗")

    injected = memory.injected_memories(db_session, conversation.id)
    assert len(injected) <= 8
    ids = [item.id for item in injected]
    assert len(ids) == len(set(ids))
