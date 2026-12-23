# SPDX-License-Identifier: Apache-2.0
"""0042：job 增加 queue_only 「仅投递队列、不进岗位广场」标记（ISSUE-005）。

底层仍建 job 行，但置真后岗位广场的列表、筛选、搜索、统计、收藏、导出与助手/首页计数全部
不可见；投递队列、投递记录、匹配分析、JD 抽屉照常使用。升级幂等：列已存在跳过；表缺失时不
建悬挂列。降级逐列删除（SQLite 走 DROP COLUMN，非 SQLite 走 batch）。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0042_job_queue_only"
down_revision: str | Sequence[str] | None = "0041_mail_body_render_version"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TABLE = "job"
_COLUMN = "queue_only"


def _table_names() -> set[str]:
    return set(sa.inspect(op.get_bind()).get_table_names())


def _column_names(table: str) -> set[str]:
    inspector = sa.inspect(op.get_bind())
    if table not in set(inspector.get_table_names()):
        return set()
    return {column["name"] for column in inspector.get_columns(table)}


def upgrade() -> None:
    if _TABLE not in _table_names() or _COLUMN in _column_names(_TABLE):
        return
    op.add_column(
        _TABLE,
        sa.Column(
            _COLUMN,
            sa.Boolean(),
            nullable=False,
            server_default="0",
        ),
    )


def downgrade() -> None:
    if _TABLE not in _table_names() or _COLUMN not in _column_names(_TABLE):
        return
    if op.get_bind().dialect.name == "sqlite":
        quote = op.get_bind().dialect.identifier_preparer.quote
        op.execute(f"ALTER TABLE {quote(_TABLE)} DROP COLUMN {quote(_COLUMN)}")
    else:
        with op.batch_alter_table(_TABLE) as batch:
            batch.drop_column(_COLUMN)
