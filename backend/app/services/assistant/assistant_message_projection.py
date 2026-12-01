# SPDX-License-Identifier: Apache-2.0
"""助手消息响应投影（Q15）：默认剥离 `tool_calls[*].result_text` 并标 `has_result_text`。

不建新表、不做数据库迁移：`result_text` 早已落库在 `ChatMessage.context["tool_calls"]` 中。
默认列表/详情返回只留轻量字段与 `has_result_text: True` 标志（指示前端「技术细节」抽屉
存在可按需拉取的输出）；传 `?with_tool_results=1` 时返回已省略照片编码的 `result_text`。

**绝不原地修改 ORM 对象的 `row.context`**——始终构造新的 dict/list 副本传给
`ChatMessageOut`，避免在同一 SQLAlchemy 会话后续提交时意外覆写库内原始 `result_text`。
"""

from __future__ import annotations

import copy
from collections.abc import Sequence
from typing import Any

from ...models.assistant import ChatMessage
from ...schemas.assistant import ChatMessageOut
from ..assistant_resume_photo import omit_photo_data


def project_message_context(context: Any, *, with_tool_results: bool = False) -> dict[str, Any]:
    """返回消息 context 的安全投影副本；绝不就地修改输入对象。"""
    if not isinstance(context, dict):
        return {}
    projected = copy.deepcopy(context)
    tool_calls = projected.get("tool_calls")
    if isinstance(tool_calls, list):
        for call in tool_calls:
            if not isinstance(call, dict):
                continue
            if with_tool_results:
                result = call.get("result_text")
                if call.get("name") == "get_resume" and isinstance(result, str):
                    call["result_text"] = omit_photo_data(result)
                continue
            raw_result = call.pop("result_text", None)
            if isinstance(raw_result, str) and raw_result:
                call["has_result_text"] = True
            else:
                call.pop("has_result_text", None)
    return projected


def project_chat_message(row: ChatMessage, *, with_tool_results: bool = False) -> ChatMessageOut:
    """将 ORM `ChatMessage` 投影为 `ChatMessageOut`（绝不修改 `row.context`）。"""
    message = ChatMessageOut.model_validate(row)
    if isinstance(row.context, dict) and isinstance(row.context.get("tool_calls"), list):
        return message.model_copy(
            update={
                "context": project_message_context(row.context, with_tool_results=with_tool_results)
            }
        )
    return message


def project_chat_messages(
    rows: Sequence[ChatMessage], *, with_tool_results: bool = False
) -> list[ChatMessageOut]:
    """批量投影消息列表，供会话详情与加载更早复用。"""
    return [project_chat_message(row, with_tool_results=with_tool_results) for row in rows]


__all__ = ["project_chat_message", "project_chat_messages", "project_message_context"]
