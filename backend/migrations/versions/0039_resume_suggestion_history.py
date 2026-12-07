# SPDX-License-Identifier: Apache-2.0
"""0039：岗位优化建议生成历史（Q14-B）——内部 + 外部两张历史表。

建议本身不入库（采纳走修订端点），但「上次针对哪个岗位提了哪些建议」值得回看：
两张表各自按 owner 追加一条快照，只读、不登记回收站。

结构取舍：

1. **两张表分开**：内部 ``resume_record`` 与外部 ``external_resume`` 的 owner id 会撞号，
   不共用一张无 scope 的表；
2. **FK CASCADE**：简历被彻底删除（清空回收站）时历史一起走；软删期间历史保留在库中，
   恢复简历后仍可查看；
3. **无 ``deleted_at``**：历史不进回收站，删除随简历硬删除级联；
4. **复合索引 ``(owner_id, created_at)``**：历史列表按 owner 归组、按时间倒序翻页。

升级/降级都幂等：表已存在则跳过；被引用的业务表缺失时不建表（迁移会跑在
"只有部分业务表"的库上）。降级只删这两张表，不动任何既有表。列定义与
``models/resume_suggestion_history.py`` 逐字一致（``tests/test_model_migration_index_parity.py``
双向比对索引，``tests/test_database.py`` 比对列集合）。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0039_resume_suggestion_history"
down_revision: str | Sequence[str] | None = "0038_chat_message_deleted_at"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_INTERNAL_TABLE = "resume_suggestion_history"
_EXTERNAL_TABLE = "external_resume_suggestion_history"
_INTERNAL_RESUME = "resume_record"
_EXTERNAL_RESUME = "external_resume"
_INTERNAL_INDEX = f"ix_{_INTERNAL_TABLE}_resume_id_created_at"
_EXTERNAL_INDEX = f"ix_{_EXTERNAL_TABLE}_external_resume_id_created_at"


def _table_names() -> set[str]:
    return set(sa.inspect(op.get_bind()).get_table_names())


def _create_internal_table() -> None:
    op.create_table(
        _INTERNAL_TABLE,
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "resume_id",
            sa.Integer(),
            sa.ForeignKey(f"{_INTERNAL_RESUME}.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("job_id", sa.Integer(), nullable=True),
        sa.Column("job_title", sa.String(length=128), nullable=False, server_default=""),
        sa.Column("company", sa.String(length=128), nullable=False, server_default=""),
        sa.Column("suggestions", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("chars", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("limit_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("can_adopt", sa.Boolean(), nullable=True),
        sa.Column("top_section", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.create_index(_INTERNAL_INDEX, _INTERNAL_TABLE, ["resume_id", sa.text("created_at DESC")])


def _create_external_table() -> None:
    op.create_table(
        _EXTERNAL_TABLE,
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "external_resume_id",
            sa.Integer(),
            sa.ForeignKey(f"{_EXTERNAL_RESUME}.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("job_id", sa.Integer(), nullable=True),
        sa.Column("job_title", sa.String(length=128), nullable=False, server_default=""),
        sa.Column("company", sa.String(length=128), nullable=False, server_default=""),
        sa.Column("items", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("warnings", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.create_index(
        _EXTERNAL_INDEX,
        _EXTERNAL_TABLE,
        ["external_resume_id", sa.text("created_at DESC")],
    )


def upgrade() -> None:
    """建两张历史表（已存在则跳过）；父表缺失时不建悬挂外键。"""
    tables = _table_names()
    if _INTERNAL_RESUME in tables and _INTERNAL_TABLE not in tables:
        _create_internal_table()
    if _EXTERNAL_RESUME in tables and _EXTERNAL_TABLE not in tables:
        _create_external_table()


def downgrade() -> None:
    """删两张历史表（索引随表消失）；表不存在则跳过。"""
    tables = _table_names()
    for table_name, index_name in (
        (_INTERNAL_TABLE, _INTERNAL_INDEX),
        (_EXTERNAL_TABLE, _EXTERNAL_INDEX),
    ):
        if table_name not in tables:
            continue
        existing = {index["name"] for index in sa.inspect(op.get_bind()).get_indexes(table_name)}
        if index_name in existing:
            op.drop_index(index_name, table_name=table_name)
        op.drop_table(table_name)
