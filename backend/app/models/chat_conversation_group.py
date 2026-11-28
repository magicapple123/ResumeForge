# SPDX-License-Identifier: Apache-2.0
"""助手会话「分组注册表」（L-12 / 迁移 0037）。

在此之前分组只是每条会话 ``group_name`` 上的派生视图：一个没有会话的分组根本不存在，
用户也无法先建一个空分组再往里放对话。本表只存「有哪些组」：

- **不存 count**：条数永远实时从 ``chat_conversation`` 数（软删不算）；
- **不建外键**：会话仍保留字符串 ``group_name``，解散组 = 清空会话上的名字 + 删注册行；
- ``(surface, name)`` 唯一：重名即合并，而不是出现两个同名组。
"""

from datetime import datetime

from sqlalchemy import DateTime, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from ..database import Base
from .profile import utcnow


class ChatConversationGroup(Base):
    __tablename__ = "chat_conversation_group"
    __table_args__ = (
        UniqueConstraint("surface", "name", name="uq_chat_conversation_group_surface_name"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # 与 ChatConversation.surface 同一取值域：主助手 / 浮球各自独立。
    surface: Mapped[str] = mapped_column(
        String(16), default="page", nullable=False, server_default="page", index=True
    )
    name: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    # 组排序与「最近活跃」都看它：组内会话变化时由服务层刷新。
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


__all__ = ["ChatConversationGroup"]
