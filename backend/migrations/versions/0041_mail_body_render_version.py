# SPDX-License-Identifier: Apache-2.0
"""0041：mail_message 增加 body_render_version 正文清洗/渲染版本列（#4）。

存量邮件在旧版本清洗下入库；打开详情时版本落后即按需重拉重洗并升版本。
升级幂等：列已存在跳过；表缺失时不建悬挂列。降级逐列删除。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0041_mail_body_render_version"
down_revision: str | Sequence[str] | None = "0040_mail_center"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_MESSAGE = "mail_message"
_COLUMN = "body_render_version"


def _table_names() -> set[str]:
    return set(sa.inspect(op.get_bind()).get_table_names())


def _column_names(table: str) -> set[str]:
    inspector = sa.inspect(op.get_bind())
    if table not in set(inspector.get_table_names()):
        return set()
    return {column["name"] for column in inspector.get_columns(table)}


def upgrade() -> None:
    if _MESSAGE not in _table_names() or _COLUMN in _column_names(_MESSAGE):
        return
    op.add_column(
        _MESSAGE,
        sa.Column(
            _COLUMN,
            sa.Integer(),
            nullable=False,
            server_default="0",
        ),
    )


def downgrade() -> None:
    if _MESSAGE not in _table_names() or _COLUMN not in _column_names(_MESSAGE):
        return
    if op.get_bind().dialect.name == "sqlite":
        quote = op.get_bind().dialect.identifier_preparer.quote
        op.execute(f"ALTER TABLE {quote(_MESSAGE)} DROP COLUMN {quote(_COLUMN)}")
    else:
        with op.batch_alter_table(_MESSAGE) as batch:
            batch.drop_column(_COLUMN)
