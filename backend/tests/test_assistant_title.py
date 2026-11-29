# SPDX-License-Identifier: Apache-2.0
"""#1 会话标题语义总结（`services/assistant/assistant_title.py`）。

守的性质：
1. 占位仍是"首条消息 36 字截断"——总结失败/超时/断流时行为与改造前逐字一致；
2. 首轮结束后标题被一句总结替换，且 `title` 事件**早于** `done`；
3. 用户手工改过的名字**绝不**被自动总结覆盖（CAS）；
4. 带欢迎语的会话（标题是「开始使用求职助手」）也能被命名；
5. 模型输出不可信：多行、拒绝口吻、带前缀/引号/句末标点都要清洗或放弃。

`normalize_title` 是纯函数，直接参数化断言；端到端用例用假 provider（不联网）。
"""

import pytest
from app.services.assistant.assistant_title import (
    TITLE_MAX_CHARS,
    apply_generated_title,
    normalize_title,
)
from app.services.llm.base import BaseLLMProvider
from tests.test_assistant import _configure_llm, _create_conversation, _events


class _TitleProvider(BaseLLMProvider):
    """答案走流式、标题走一次性 ``chat`` 的假 provider。

    dispatch 会为标题**另建一个实例**（不能复用答案 provider），所以状态挂在类上，
    测试按需在用例体内改写，避免实例之间互相看不见。
    """

    chat_reply = "简历投递胜算评估"
    chat_error: Exception | None = None
    chat_calls = 0
    chat_messages: list[dict] | None = None

    def __init__(self, _config=None):  # 假 provider 不使用配置
        pass

    async def chat(self, messages, *, thinking: bool = True):
        type(self).chat_calls += 1
        type(self).chat_messages = list(messages)
        if type(self).chat_error is not None:
            raise type(self).chat_error
        return type(self).chat_reply

    async def stream_chat(self, messages):
        yield "建议"
        yield "内容"


def _install_provider(monkeypatch) -> type[_TitleProvider]:
    _TitleProvider.chat_reply = "简历投递胜算评估"
    _TitleProvider.chat_error = None
    _TitleProvider.chat_calls = 0
    _TitleProvider.chat_messages = None
    monkeypatch.setattr("app.api.assistant.create_provider", lambda _config: _TitleProvider())
    return _TitleProvider


LONG_QUESTION = "请帮我分析这个岗位是否适合我的经历并给出具体改进建议" * 3


def _send(client, conversation_id: int, content: str) -> list[dict]:
    response = client.post(
        f"/api/assistant/conversations/{conversation_id}/messages",
        json={"content": content},
    )
    assert response.status_code == 200
    return _events(response)


def _title_of(client, conversation_id: int) -> str:
    return client.get(f"/api/assistant/conversations/{conversation_id}").json()["title"]


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("简历投递胜算评估", "简历投递胜算评估"),
        # 「标题：」前缀 + 书名号 + 句末标点
        ("标题：《简历投递胜算评估》。", "简历投递胜算评估"),
        ("Title: Salary negotiation", "Salary negotiation"),
        # 引号两端都剥，内部空格压成一个
        ('"Offer   涨薪谈判"', "Offer 涨薪谈判"),
        # 首个非空行才算；前面空行不影响
        ("\n\n生涯规划讨论", "生涯规划讨论"),
        # 多行输出（在自说自话）→ 放弃
        ("简历投递胜算评估\n这条消息问的是投递成功率", ""),
        # 拒绝口吻 → 放弃
        ("抱歉，我无法从这条消息里提取标题", ""),
        ("Sorry, I cannot summarize this.", ""),
        # 纯寒暄 / 客套 → 放弃（回退首条消息截断占位）
        ("寒暄开场", ""),
        ("闲聊", ""),
        ("问候", ""),
        ("打招呼", ""),
        ("Small talk", ""),
        ("hello", ""),
        # 拒绝词被包成短语时同样放弃（模型实测输出过「开场寒暄与闲聊」）
        ("开场寒暄与闲聊", ""),
        # 空 / 只有标点 → 放弃
        ("", ""),
        ("   ", ""),
        ("。。。", ""),
        # 超长截到上限
        ("一" * 40, "一" * TITLE_MAX_CHARS),
    ],
)
def test_normalize_title(raw, expected):
    assert normalize_title(raw) == expected


def test_first_message_title_is_summarized_before_done(client, monkeypatch):
    _configure_llm(client)
    provider = _install_provider(monkeypatch)
    conversation = _create_conversation(client)

    events = _send(client, conversation["id"], LONG_QUESTION)
    kinds = [event["type"] for event in events]

    # 开流时仍是截断占位（立刻可见，与改造前一致）。
    start = events[0]
    assert start["type"] == "start"
    assert start["conversation_title"].endswith("…")
    assert len(start["conversation_title"]) == 37

    # 收尾后标题被一句总结替换，且 title 事件早于 done。
    assert "title" in kinds, f"没有下发 title 事件：{kinds}"
    title_event = events[kinds.index("title")]
    assert title_event["title"] == "简历投递胜算评估"
    assert kinds.index("title") < kinds.index("done")
    assert _title_of(client, conversation["id"]) == "简历投递胜算评估"

    # 只调一次标题模型，且输入里带着首条消息正文。
    assert provider.chat_calls == 1
    assert provider.chat_messages is not None
    assert LONG_QUESTION[:80] in provider.chat_messages[-1]["content"]


def test_title_failure_keeps_truncated_placeholder(client, monkeypatch):
    _configure_llm(client)
    provider = _install_provider(monkeypatch)
    provider.chat_error = RuntimeError("模型挂了")
    conversation = _create_conversation(client)

    events = _send(client, conversation["id"], LONG_QUESTION)
    kinds = [event["type"] for event in events]

    # 失败必须安静回落：没有 title 事件，但流照常 done。
    assert "title" not in kinds
    assert "done" in kinds
    placeholder = events[0]["conversation_title"]
    assert placeholder.endswith("…")
    assert _title_of(client, conversation["id"]) == placeholder


def test_smalltalk_title_falls_back_to_placeholder(client, monkeypatch):
    """模型只回了客套寒暄词：不能把它当标题，安静回落到截断占位。"""
    _configure_llm(client)
    provider = _install_provider(monkeypatch)
    provider.chat_reply = "寒暄开场"
    conversation = _create_conversation(client)

    events = _send(client, conversation["id"], LONG_QUESTION)
    kinds = [event["type"] for event in events]

    assert "title" not in kinds
    assert "done" in kinds
    placeholder = events[0]["conversation_title"]
    assert _title_of(client, conversation["id"]) == placeholder


def test_manual_rename_is_not_overwritten(client, monkeypatch):
    _configure_llm(client)
    provider = _install_provider(monkeypatch)
    conversation = _create_conversation(client)
    renamed = client.patch(
        f"/api/assistant/conversations/{conversation['id']}", json={"title": "我自己的名字"}
    )
    assert renamed.status_code == 200

    events = _send(client, conversation["id"], LONG_QUESTION)

    assert "title" not in [event["type"] for event in events]
    # 连标题模型都不该调（标题已不是占位）。
    assert provider.chat_calls == 0
    assert _title_of(client, conversation["id"]) == "我自己的名字"


def test_welcome_conversation_gets_named_on_first_message(client, monkeypatch):
    """存量欢迎会话（有一条 assistant 欢迎语）也要能被命名，不再永远叫默认标题。"""
    _configure_llm(client)
    _install_provider(monkeypatch)
    created = client.post("/api/assistant/conversations", json={"welcome": True})
    assert created.status_code == 201
    conversation = created.json()
    assert conversation["title"] == "开始使用求职助手"

    events = _send(client, conversation["id"], LONG_QUESTION)

    assert "title" in [event["type"] for event in events]
    assert _title_of(client, conversation["id"]) == "简历投递胜算评估"


def test_second_message_does_not_retitle(client, monkeypatch):
    _configure_llm(client)
    provider = _install_provider(monkeypatch)
    conversation = _create_conversation(client)

    _send(client, conversation["id"], LONG_QUESTION)
    assert provider.chat_calls == 1
    provider.chat_reply = "换一个标题"

    events = _send(client, conversation["id"], "再补充一点：我做过增长实验")
    assert "title" not in [event["type"] for event in events]
    # 只有首轮会做总结。
    assert provider.chat_calls == 1
    assert _title_of(client, conversation["id"]) == "简历投递胜算评估"


def test_apply_generated_title_is_compare_and_swap(client, db_session):
    from app.models.assistant import ChatConversation

    conversation = ChatConversation(title="新对话", surface="page")
    db_session.add(conversation)
    db_session.commit()
    db_session.refresh(conversation)

    class _Factory:
        """与 `run_sync` 里传的 session factory 同形（`with factory() as db`）。"""

        def __call__(self):
            return _SessionCtx(db_session)

    assert apply_generated_title(conversation.id, "投递策略", "新对话", _Factory()) is True
    db_session.expire_all()
    assert db_session.get(ChatConversation, conversation.id).title == "投递策略"

    # 占位已被换掉：第二次（占位不一致）必须放弃，绝不覆盖。
    assert apply_generated_title(conversation.id, "另一个标题", "新对话", _Factory()) is False
    db_session.expire_all()
    assert db_session.get(ChatConversation, conversation.id).title == "投递策略"


class _SessionCtx:
    """把测试 Session 包成上下文管理器：退出时**不关闭**（外层 fixture 还要用）。"""

    def __init__(self, session):
        self._session = session

    def __enter__(self):
        return self._session

    def __exit__(self, *_exc):
        return False
