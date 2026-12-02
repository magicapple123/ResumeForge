# SPDX-License-Identifier: Apache-2.0
"""#7 参考来源归属：导出文件里的「参考来源」跟在**助手回答**那一段后面。

历史会话把 `sources` 写在用户消息的 context 上（`assistant_stream_run` 的来源分支），
新会话助手消息自己也带一份。导出侧的规矩是"助手优先、用户兜底"，且用户段不再单独
输出来源——否则读者看到的是"提问下面挂着一串链接，回答里什么都没有"。
"""

import json

from app.models.assistant import ChatConversation, ChatMessage
from app.services.conversation_export import conversation_to_json, conversation_to_markdown


def _conversation(db) -> ChatConversation:
    conversation = ChatConversation(title="来源归属", surface="page")
    db.add(conversation)
    db.commit()
    return conversation


def _message(db, conversation_id: int, role: str, content: str, context=None) -> ChatMessage:
    message = ChatMessage(
        conversation_id=conversation_id,
        role=role,
        content=content,
        attachments=[],
        context=context or {},
        status="complete",
    )
    db.add(message)
    db.commit()
    return message


def _section(markdown: str, role_label: str) -> str:
    """取出某一段（`## 角色 · 时间` 到下一个 `## ` 之间）的正文。"""
    parts = markdown.split("\n## ")
    for part in parts:
        if part.startswith(role_label):
            return part
    raise AssertionError(f"导出的 Markdown 里没有 {role_label} 段")


def test_markdown_puts_sources_under_assistant_answer(db_session):
    conversation = _conversation(db_session)
    _message(db_session, conversation.id, "user", "帮我找岗位")
    _message(
        db_session,
        conversation.id,
        "assistant",
        "参考 [来源1] 的说法。",
        {
            "source_map": [{"number": 1, "url": "https://example.com/a"}],
            "sources": [{"title": "示例 A", "url": "https://example.com/a"}],
        },
    )

    markdown = conversation_to_markdown(conversation, list(conversation.messages))

    assert "参考来源：" in _section(markdown, "求职助手")
    assert "参考来源：" not in _section(markdown, "我")


def test_markdown_falls_back_to_the_preceding_user_sources(db_session):
    """旧会话：来源只写在用户消息上，导出时仍然要落在回答那一段。"""
    conversation = _conversation(db_session)
    _message(
        db_session,
        conversation.id,
        "user",
        "帮我找岗位",
        {"sources": [{"title": "示例 A", "url": "https://example.com/a"}]},
    )
    _message(db_session, conversation.id, "assistant", "找到了。")

    markdown = conversation_to_markdown(conversation, list(conversation.messages))

    assert "[示例 A](https://example.com/a)" in _section(markdown, "求职助手")
    assert "参考来源：" not in _section(markdown, "我")


def test_markdown_dedupes_repeated_urls_across_answers(db_session):
    conversation = _conversation(db_session)
    shared = [{"title": "示例 A", "url": "https://example.com/a"}]
    extra = [{"title": "示例 B", "url": "https://example.com/b"}]
    _message(db_session, conversation.id, "user", "问题一")
    _message(db_session, conversation.id, "assistant", "回答一", {"sources": shared})
    _message(db_session, conversation.id, "user", "问题二")
    _message(db_session, conversation.id, "assistant", "回答二", {"sources": shared + extra})

    markdown = conversation_to_markdown(conversation, list(conversation.messages))

    assert markdown.count("https://example.com/a") == 1
    assert markdown.count("https://example.com/b") == 1


def test_json_export_attributes_sources_to_the_assistant_message(db_session):
    conversation = _conversation(db_session)
    _message(
        db_session,
        conversation.id,
        "user",
        "帮我找岗位",
        {"sources": [{"title": "示例 A", "url": "https://example.com/a"}]},
    )
    _message(db_session, conversation.id, "assistant", "找到了。")

    payload = json.loads(conversation_to_json(conversation, list(conversation.messages)))

    assert payload["messages"][0]["sources"] == []
    assert payload["messages"][1]["sources"] == [
        {"title": "示例 A", "url": "https://example.com/a"}
    ]
