# SPDX-License-Identifier: Apache-2.0
"""AI 求职助手「会话分组」的组级批量写操作（#34）。

分组没有实体表：组名存在每条会话的 ``group_name`` 上，因此重命名/解散都是
一条跨行 UPDATE。两条都必须带 ``surface`` 与 ``trash.live_only``，否则会把
悬浮球会话或回收站会话一起改名。独立成文件是为了让
``assistant_conversations.py`` 保持在 500 行预算内。
"""

from sqlalchemy.orm import Session

from ...models.assistant import ChatConversation
from ...schemas.assistant import ConversationSurface
from .. import trash


def rename_conversation_group(
    from_name: str,
    to_name: str,
    db: Session,
    surface: ConversationSurface = "page",
) -> int:
    """把 ``from_name`` 名下的会话一次改成 ``to_name``（重名即合并两组）。

    返回受影响行数；``to_name`` 与原名相同视为无操作。
    """
    if to_name == from_name:
        return 0
    query = db.query(ChatConversation).filter(
        trash.live_only(ChatConversation),
        ChatConversation.surface == surface,
        ChatConversation.group_name == from_name,
    )
    affected = query.update({ChatConversation.group_name: to_name}, synchronize_session=False)
    db.commit()
    return int(affected or 0)


def dissolve_conversation_group(
    name: str,
    db: Session,
    surface: ConversationSurface = "page",
) -> int:
    """解散分组：只把组内会话的 ``group_name`` 置空，**不删任何会话**。"""
    query = db.query(ChatConversation).filter(
        trash.live_only(ChatConversation),
        ChatConversation.surface == surface,
        ChatConversation.group_name == name,
    )
    affected = query.update({ChatConversation.group_name: ""}, synchronize_session=False)
    db.commit()
    return int(affected or 0)


__all__ = [
    "dissolve_conversation_group",
    "rename_conversation_group",
]
