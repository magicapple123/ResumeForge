# SPDX-License-Identifier: Apache-2.0
"""0035：知识库复习队列时间戳（#47）——last_reviewed_at。

``evidence`` 三列已由 0034 建好，本迁移只加复习确认时间：NULL 表示还没复习过，
到期判定（NULL 或超过间隔）在服务层。旧行该列默认 NULL，不改变既有显示。

不变量：
- 可空列，不加服务端默认值；
- 不新增表、不改既有列；
- 降级只删这一列，表与正文原样保留；列不存在时跳过。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0035_knowledge_reviewed_at"
down_revision: str | Sequence[str] | None = "0034_knowledge_card_fields"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TABLE = "knowledge_entry"
_COLUMN = "last_reviewed_at"


def _table_names() -> set[str]:
    return set(sa.inspect(op.get_bind()).get_table_names())


def _column_names(table: str) -> set[str]:
    return {column["name"] for column in sa.inspect(op.get_bind()).get_columns(table)}


def upgrade() -> None:
    """加复习时间列；已存在则跳过。"""
    if _TABLE not in _table_names():
        return
    if _COLUMN in _column_names(_TABLE):
        return
    op.add_column(_TABLE, sa.Column(_COLUMN, sa.DateTime(), nullable=True))


def downgrade() -> None:
    """删复习时间列；表/列不存在则跳过。"""
    if _TABLE not in _table_names():
        return
    if _COLUMN in _column_names(_TABLE):
        op.drop_column(_TABLE, _COLUMN)
