# SPDX-License-Identifier: Apache-2.0
"""0037：助手会话「分组注册表」——``chat_conversation_group`` 表（L-12）。

在此之前「分组」只是 ``chat_conversation.group_name`` 的派生视图：没有会话就组不成组，
因此用户无法先建一个空分组。本迁移建表并从既有会话回填一次。

三条不变量：

- **幂等**：表已存在时跳过（迁移会跑在"只有部分业务表"的库上）；会话表不存在时也不报错；
- **空名跳过**：``group_name`` 为空/纯空白的会话不产生分组；
- **升级/降级都能跑**：降级只删这张表，不改任何会话数据。

回填**只取未软删的会话**：软删的行仍在表里，把它们的组名回填进来会复活用户已经解散过的组。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0037_conversation_group"
down_revision: str | Sequence[str] | None = "0036_mcp_server"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TABLE = "chat_conversation_group"
_SURFACE_INDEX = f"ix_{_TABLE}_surface"
_UPDATED_INDEX = f"ix_{_TABLE}_updated_at"
_UNIQUE = "uq_chat_conversation_group_surface_name"
_SOURCE_TABLE = "chat_conversation"


def _table_names() -> set[str]:
    return set(sa.inspect(op.get_bind()).get_table_names())


def upgrade() -> None:
    """建分组注册表（已存在则跳过），并从既有会话回填空组。"""
    if _TABLE not in _table_names():
        op.create_table(
            _TABLE,
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("surface", sa.String(length=16), nullable=False, server_default="page"),
            sa.Column("name", sa.String(length=64), nullable=False),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.Column("updated_at", sa.DateTime(), nullable=False),
            sa.UniqueConstraint("surface", "name", name=_UNIQUE),
        )
        op.create_index(_SURFACE_INDEX, _TABLE, ["surface"])
        op.create_index(_UPDATED_INDEX, _TABLE, ["updated_at"])

    if _SOURCE_TABLE not in _table_names():
        return
    # INSERT OR IGNORE：迁移可能重跑在已有部分分组行的库上，不能因唯一约束整段失败。
    # MIN/MAX 用会话时间，让组的时间线与组内最早/最新会话一致。
    op.execute(
        f"""
        INSERT OR IGNORE INTO {_TABLE} (surface, name, created_at, updated_at)
        SELECT surface, group_name, MIN(created_at), MAX(updated_at)
        FROM {_SOURCE_TABLE}
        WHERE deleted_at IS NULL AND TRIM(group_name) <> ''
        GROUP BY surface, group_name
        """
    )


def downgrade() -> None:
    """删表（连带索引）；表不存在则跳过。"""
    if _TABLE not in _table_names():
        return
    op.drop_index(_UPDATED_INDEX, table_name=_TABLE)
    op.drop_index(_SURFACE_INDEX, table_name=_TABLE)
    op.drop_table(_TABLE)
