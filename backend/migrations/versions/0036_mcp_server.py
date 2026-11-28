# SPDX-License-Identifier: Apache-2.0
"""0036：MCP 服务器注册表（台账 #28）——``mcp_server`` 表。

全仓此前没有任何 MCP 客户端，也没有存"用户配置过哪些 MCP 服务器"的地方。本迁移只做
一件事：建表。列定义与 ``models/mcp_server.py`` 逐字一致（``tests/test_model_migration_index_parity.py``
会双向比对名称、类型与可空性）。

三条不变量：

- **幂等**：表已存在时跳过（迁移会跑在"只有部分业务表"的库上）；
- **``name`` 唯一索引**：重名会让"把工具调用路由到哪台服务器"变成随机行为；
- **升级/降级都能跑**：降级只删这张表，不动任何既有表。

``enabled`` / ``read_only`` 的服务端默认值在**建表**时声明为 false/true 的字面量，
但真正的默认值由模型层给（``default=False`` / ``default=True``）——两条路径都要能
插入出一行"默认禁用、只读"的记录。``read_only`` 的建表默认值是 1（True），因为它
是安全侧默认值：漏填时宁可少下发工具。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0036_mcp_server"
down_revision: str | Sequence[str] | None = "0035_knowledge_reviewed_at"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TABLE = "mcp_server"
_NAME_INDEX = f"ix_{_TABLE}_name"


def _table_names() -> set[str]:
    return set(sa.inspect(op.get_bind()).get_table_names())


def upgrade() -> None:
    """建 MCP 服务器表（已存在则跳过）。"""
    if _TABLE in _table_names():
        return
    op.create_table(
        _TABLE,
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(length=64), nullable=False),
        sa.Column("transport", sa.String(length=8), nullable=False, server_default="http"),
        sa.Column("url", sa.String(length=512), nullable=False, server_default=""),
        sa.Column("command", sa.String(length=256), nullable=False, server_default=""),
        sa.Column("args_json", sa.Text(), nullable=False, server_default="[]"),
        sa.Column("env_json", sa.Text(), nullable=False, server_default="{}"),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.text("0")),
        sa.Column("read_only", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("allowed_tools_json", sa.Text(), nullable=False, server_default="[]"),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("last_ok_at", sa.DateTime(), nullable=True),
        sa.Column("last_error", sa.Text(), nullable=False, server_default=""),
    )
    # 唯一约束与 ``unique=True`` 在模型侧声明的索引同名：SQLAlchemy 对 ``unique=True``
    # 的列自动建的是 UNIQUE 索引 ``ix_<table>_<column>``，这里显式建同名的那一条。
    op.create_index(_NAME_INDEX, _TABLE, ["name"], unique=True)


def downgrade() -> None:
    """删表（连带它的索引）；表不存在则跳过。"""
    if _TABLE not in _table_names():
        return
    op.drop_index(_NAME_INDEX, table_name=_TABLE)
    op.drop_table(_TABLE)
