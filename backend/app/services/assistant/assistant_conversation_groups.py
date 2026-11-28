# SPDX-License-Identifier: Apache-2.0
"""AI 求职助手「会话分组」：组级批量写操作 + 分组注册表（#34 / L-12）。

分组在会话上仍只是一个字符串 ``group_name``；``chat_conversation_group`` 只回答
「有哪些组」，这样空组也能存在、能先建后放对话。两条组级动作都必须带 ``surface`` 与
``trash.live_only``，否则会把悬浮球会话或回收站会话一起改名。独立成文件是为了让
``assistant_conversations.py`` 保持在 500 行预算内。
"""

from sqlalchemy import func
from sqlalchemy.orm import Session

from ...models.assistant import ChatConversation
from ...models.chat_conversation_group import ChatConversationGroup
from ...models.profile import utcnow
from ...schemas.assistant import ConversationSurface
from .. import trash

GROUP_NAME_MAX = 64


def clean_group_name(name: str | None) -> str:
    """分组名的唯一清洗口径：折叠空白、截断 64；空结果表示「未分组」。"""
    return " ".join((name or "").split())[:GROUP_NAME_MAX]


def ensure_conversation_group(
    name: str,
    db: Session,
    surface: ConversationSurface = "page",
) -> ChatConversationGroup | None:
    """确保分组注册行存在（同名返回已有行，不覆盖 createdAt）。"""
    clean = clean_group_name(name)
    if not clean:
        return None
    row = (
        db.query(ChatConversationGroup)
        .filter(
            ChatConversationGroup.surface == surface,
            ChatConversationGroup.name == clean,
        )
        .first()
    )
    if row is not None:
        row.updated_at = utcnow()
        return row
    row = ChatConversationGroup(surface=surface, name=clean)
    db.add(row)
    db.flush()
    return row


def apply_conversation_group(
    conversation: ChatConversation,
    name: str | None,
    db: Session,
    surface: ConversationSurface = "page",
) -> None:
    """把会话归入分组并确保注册行存在（L-12 的唯一写入口）。"""
    conversation.group_name = clean_group_name(name)
    ensure_conversation_group(conversation.group_name, db, surface)


def list_conversation_groups(
    db: Session,
    surface: ConversationSurface = "page",
) -> list[tuple[str, int]]:
    """返回 ``[(name, count)]``：count 只数未软删的会话；空组 count=0。

    组按注册表 ``updated_at`` 倒序；前端仍会按组内最新会话再排一次。
    """
    rows = (
        db.query(ChatConversationGroup)
        .filter(ChatConversationGroup.surface == surface)
        .order_by(ChatConversationGroup.updated_at.desc(), ChatConversationGroup.id.desc())
        .all()
    )
    counts = dict(
        db.query(ChatConversation.group_name, func.count(ChatConversation.id))
        .filter(
            trash.live_only(ChatConversation),
            ChatConversation.surface == surface,
            ChatConversation.group_name != "",
        )
        .group_by(ChatConversation.group_name)
        .all()
    )
    return [(row.name, int(counts.get(row.name, 0))) for row in rows]


def get_or_create_conversation_group(
    name: str,
    db: Session,
    surface: ConversationSurface = "page",
) -> tuple[str, int]:
    """POST /groups 的落点：同名返回已有组（不 409），返回当前会话数。"""
    clean = clean_group_name(name)
    if not clean:
        raise ValueError("分组名不能为空")
    ensure_conversation_group(clean, db, surface)
    db.commit()
    count = (
        db.query(func.count(ChatConversation.id))
        .filter(
            trash.live_only(ChatConversation),
            ChatConversation.surface == surface,
            ChatConversation.group_name == clean,
        )
        .scalar()
        or 0
    )
    return clean, int(count)


def rename_conversation_group(
    from_name: str,
    to_name: str,
    db: Session,
    surface: ConversationSurface = "page",
) -> int:
    """把 ``from_name`` 名下的会话一次改成 ``to_name``（重名即合并两组）。

    返回受影响行数；``to_name`` 与原名相同视为无操作。注册表同步：目标组确保存在、
    旧组行删除——目标是空组时也会留下（合并后组仍然可见）。
    """
    from_name = clean_group_name(from_name)
    to_name = clean_group_name(to_name)
    if not from_name or not to_name or to_name == from_name:
        return 0
    query = db.query(ChatConversation).filter(
        trash.live_only(ChatConversation),
        ChatConversation.surface == surface,
        ChatConversation.group_name == from_name,
    )
    affected = query.update({ChatConversation.group_name: to_name}, synchronize_session=False)
    ensure_conversation_group(to_name, db, surface)
    old_row = (
        db.query(ChatConversationGroup)
        .filter(
            ChatConversationGroup.surface == surface,
            ChatConversationGroup.name == from_name,
        )
        .first()
    )
    if old_row is not None:
        db.delete(old_row)
    db.commit()
    return int(affected or 0)


def dissolve_conversation_group(
    name: str,
    db: Session,
    surface: ConversationSurface = "page",
) -> int:
    """解散分组：只把组内会话的 ``group_name`` 置空，**不删任何会话**；注册行一并删除。"""
    name = clean_group_name(name)
    if not name:
        return 0
    query = db.query(ChatConversation).filter(
        trash.live_only(ChatConversation),
        ChatConversation.surface == surface,
        ChatConversation.group_name == name,
    )
    affected = query.update({ChatConversation.group_name: ""}, synchronize_session=False)
    row = (
        db.query(ChatConversationGroup)
        .filter(
            ChatConversationGroup.surface == surface,
            ChatConversationGroup.name == name,
        )
        .first()
    )
    if row is not None:
        db.delete(row)
    db.commit()
    return int(affected or 0)


__all__ = [
    "apply_conversation_group",
    "clean_group_name",
    "dissolve_conversation_group",
    "ensure_conversation_group",
    "get_or_create_conversation_group",
    "list_conversation_groups",
    "rename_conversation_group",
]
