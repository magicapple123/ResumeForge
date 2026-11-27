# SPDX-License-Identifier: Apache-2.0
"""0034：知识库问答卡字段（#46）——template / question / evidence。

现状：knowledge_entry 已有 reason/company/job_id/summary/key_points（0014）。#46 需要把
「面试问答」类条目变成可翻面自测的问答卡：题干进 ``question``，卡片形态进 ``template``，
答案复用既有 ``content`` 正文；``evidence`` 存来源快照（``[{kind, id}]``），存活校验归 #47。

三条不变量：
- 三列对旧行都有服务端默认值（空串 / 空数组），升级不改变已有条目的显示；
- 不新增表、不改既有列；
- 降级只删这三列，表与正文原样保留；列不存在时跳过。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0034_knowledge_card_fields"
down_revision: str | Sequence[str] | None = "0033_apply_queue_item_external_resume"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TABLE = "knowledge_entry"
_TEMPLATE = "template"
_QUESTION = "question"
_EVIDENCE = "evidence"


def _table_names() -> set[str]:
    return set(sa.inspect(op.get_bind()).get_table_names())


def _column_names(table: str) -> set[str]:
    return {column["name"] for column in sa.inspect(op.get_bind()).get_columns(table)}


def _add_column_if_missing(table: str, column: sa.Column) -> None:
    """加一列；列已存在则跳过（幂等：create_all 建过的库 / 重跑迁移都不会炸）。"""
    if table not in _table_names():
        return
    if column.name in _column_names(table):
        return
    op.add_column(table, column)


def upgrade() -> None:
    """加问答卡三列；已存在则跳过。"""
    if _TABLE not in _table_names():
        return
    _add_column_if_missing(
        _TABLE, sa.Column(_TEMPLATE, sa.String(length=32), nullable=False, server_default="")
    )
    _add_column_if_missing(
        _TABLE, sa.Column(_QUESTION, sa.String(length=300), nullable=False, server_default="")
    )
    _add_column_if_missing(
        _TABLE, sa.Column(_EVIDENCE, sa.JSON(), nullable=False, server_default="[]")
    )


def downgrade() -> None:
    """删三列；表/列不存在则跳过。"""
    if _TABLE not in _table_names():
        return
    for column in (_EVIDENCE, _QUESTION, _TEMPLATE):
        if column in _column_names(_TABLE):
            op.drop_column(_TABLE, column)
