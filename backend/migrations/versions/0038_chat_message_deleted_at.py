# SPDX-License-Identifier: Apache-2.0
"""0038：助手消息软删除列 ``chat_message.deleted_at``（#12）。

删除消息从"物理删除"改为"移入回收站"。本迁移只做结构变更：

- **只加列 + 索引**：``deleted_at`` NULL = 未删除，与升级前的语义完全一致，因此**不回填**
  任何数据（也不碰 ``quoted_message_id``）；
- **幂等**：表/列/索引已存在时逐项跳过，迁移可以重跑在部分完成的库上；
- **降级可跑**：删索引再删列，其他数据不变（降级会丢掉"哪些消息在回收站里"这件事，
  这是不可避免的——列没了就没有地方记）。

读取侧的过滤不在这里做：ORM 统一在 ``models/assistant.py`` 的 ``do_orm_execute`` 加
``deleted_at IS NULL``。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0038_chat_message_deleted_at"
down_revision: str | Sequence[str] | None = "0037_conversation_group"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TABLE = "chat_message"
_COLUMN = "deleted_at"
_INDEX = f"ix_{_TABLE}_{_COLUMN}"


def _table_names() -> set[str]:
    return set(sa.inspect(op.get_bind()).get_table_names())


def _columns() -> set[str]:
    return {column["name"] for column in sa.inspect(op.get_bind()).get_columns(_TABLE)}


def _indexes() -> set[str]:
    return {index["name"] for index in sa.inspect(op.get_bind()).get_indexes(_TABLE)}


def upgrade() -> None:
    """加软删除列与索引（已存在则跳过）；不回填数据。"""
    if _TABLE not in _table_names():
        return
    if _COLUMN not in _columns():
        with op.batch_alter_table(_TABLE) as batch:
            batch.add_column(sa.Column(_COLUMN, sa.DateTime(), nullable=True))
    if _INDEX not in _indexes():
        op.create_index(_INDEX, _TABLE, [_COLUMN])


def downgrade() -> None:
    """删索引与列（缺项则跳过），回到"删除即物理删除"的结构。"""
    if _TABLE not in _table_names():
        return
    if _INDEX in _indexes():
        op.drop_index(_INDEX, table_name=_TABLE)
    if _COLUMN in _columns():
        with op.batch_alter_table(_TABLE) as batch:
            batch.drop_column(_COLUMN)
