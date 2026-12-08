# SPDX-License-Identifier: Apache-2.0
"""投投（求职助手）的邮件只读工具声明：search_mail / get_mail_message /
list_mail_threads / summarize_mail_actions。

注册由主 Agent 在 _registry.py 的 _TOOL_GROUPS 末尾追加 ("mail", MAIL_TOOLS)，并在
data_scope.TOOL_SCOPE 里把这四个名字映射到 scope "mail"（默认关闭）。本文件只声明，
不改注册表、不改 data_scope、不改 schemas。

四条硬约定（与任务书 2.8 对齐）：

1. **只读**：全部 ToolPermission.READ_ONLY，handler 返回 changed=False；读取不改变
   邮件已读/星标，不自动发信、不改进度、不建提醒；
2. **数据出网边界**：投投邮件范围默认关闭；范围未开时执行层拒绝（policy 与
   mail_ai.scope 双重门禁），工具也不下发；
3. **描述要教会模型边界**：搜不到 ≠ 没邮件（可能是范围收窄）；越权只给"不在范围"；
   时间节点/岗位联动只是建议，需要用户在界面确认；
4. **schema 精简**：参数只用 object schema + 少量可选参数，控制每轮固定提示成本。
"""

from __future__ import annotations

from ._types import Tool, ToolPermission
from .mail_tools import (
    _tool_get_mail_message,
    _tool_list_mail_threads,
    _tool_search_mail,
    _tool_summarize_mail_actions,
)

MAIL_TOOLS: tuple[Tool, ...] = (
    Tool(
        name="search_mail",
        description=(
            "在用户已授权的邮件范围内搜索本地邮件索引（主题/摘要/发件人/正文）。"
            "返回邮件 id、会话 id、主题、发件人、时间与求职分类；正文另用 get_mail_message 读。"
            "返回空时是“授权范围里没有匹配”，不要断言用户没有邮件；范围未开时工具会被拒绝。"
        ),
        parameters={
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "可选，关键词（公司/岗位/发件人/主题）"},
                "limit": {"type": "integer", "description": "可选，最多几封（默认 10，≤50）"},
                "account_id": {"type": "integer", "description": "可选，只搜某个邮箱账户"},
                "thread_id": {"type": "integer", "description": "可选，只搜某个邮件会话"},
                "unread_only": {
                    "type": "boolean",
                    "description": "可选，只看未读（不会改动已读状态）",
                },
            },
            "required": [],
        },
        handler=_tool_search_mail,
        permission=ToolPermission.READ_ONLY,
        service_entry="mail_ai.read.search_messages",
    ),
    Tool(
        name="get_mail_message",
        description=(
            "读一封已授权邮件的正文与元数据（主题、发件人、To/Cc、求职上下文）。"
            "附件只给文件名/大小等元数据，不读内容；只读不改已读，也不泄露范围外邮件。"
            "id 来自 search_mail 或 list_mail_threads。"
        ),
        parameters={
            "type": "object",
            "properties": {
                "message_id": {"type": "integer", "description": "邮件 id（来自 mail 搜索结果）"},
            },
            "required": ["message_id"],
        },
        handler=_tool_get_mail_message,
        permission=ToolPermission.READ_ONLY,
        service_entry="mail_ai.read.get_message",
    ),
    Tool(
        name="list_mail_threads",
        description=(
            "列出已授权范围内的邮件会话（按最近往来时间倒序），可按主题关键词或“需要回复”过滤。"
            "适合先看有哪些求职邮件来往；返回数量受授权范围限制，范围外会话不会出现。"
        ),
        parameters={
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "可选，按会话主题关键词过滤"},
                "limit": {"type": "integer", "description": "可选，最多几个会话（默认 10，≤50）"},
                "needs_reply": {"type": "boolean", "description": "可选，只看需要回复的会话"},
            },
            "required": [],
        },
        handler=_tool_list_mail_threads,
        permission=ToolPermission.READ_ONLY,
        service_entry="mail_ai.read.list_threads",
    ),
    Tool(
        name="summarize_mail_actions",
        description=(
            "汇总已授权邮件里的待办：待回复会话、面试/测评等时间节点、可与已有岗位/进度关联的建议。"
            "只读建议，不自动建提醒、不改求职进度；需要写操作时让用户在界面上确认。"
        ),
        parameters={
            "type": "object",
            "properties": {
                "limit": {
                    "type": "integer",
                    "description": "可选，每类最多几条（默认 10，≤50）",
                }
            },
            "required": [],
        },
        handler=_tool_summarize_mail_actions,
        permission=ToolPermission.READ_ONLY,
        service_entry="mail_ai.summary.summarize_actions",
    ),
)

__all__ = ["MAIL_TOOLS"]
