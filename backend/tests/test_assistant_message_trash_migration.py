# SPDX-License-Identifier: Apache-2.0
"""0038 助手消息软删除列：只加列 + 索引，升级/降级可往返，不回填数据。

revision 字面量不写死在测试里（``tests/migration_refs.py`` 是唯一允许写的地方）：
head 用 ``head_revision()``，降级目标用 ``prior_revision("_chat_message_deleted_at")``。
"""

from __future__ import annotations

from alembic import command
from app.database_migrations import build_alembic_config
from sqlalchemy import create_engine, inspect, text
from tests.migration_refs import alembic_version_of, head_revision, prior_revision

TABLE = "chat_message"
COLUMN = "deleted_at"
INDEX = "ix_chat_message_deleted_at"


def _columns(engine) -> set[str]:
    return {column["name"] for column in inspect(engine).get_columns(TABLE)}


def _indexes(engine) -> set[str]:
    return {index["name"] for index in inspect(engine).get_indexes(TABLE)}


def test_migration_0038_adds_and_drops_the_column(tmp_path):
    """升级：列与索引出现且不碰既有行；降级：两者消失，行还在。"""
    engine = create_engine(f"sqlite:///{(tmp_path / 'messages.db').as_posix()}")
    config = build_alembic_config(engine)
    try:
        command.upgrade(config, prior_revision("_chat_message_deleted_at"))
        assert COLUMN not in _columns(engine)
        with engine.begin() as connection:
            connection.execute(
                text(
                    "INSERT INTO chat_conversation (title, surface, pinned, favorite, archived, "
                    "group_name, memory_off, persona_id, created_at, updated_at) "
                    "VALUES ('一', 'page', 0, 0, 0, '', 0, '', "
                    "'2026-12-01 10:00:00', '2026-12-01 11:00:00')"
                )
            )
            connection.execute(
                text(
                    "INSERT INTO chat_message (conversation_id, role, content, attachments, "
                    "context, status, error, model, created_at, kind) "
                    "VALUES (1, 'user', '存量消息', '[]', '{}', 'complete', '', '', "
                    "'2026-12-01 10:00:00', 'normal')"
                )
            )

        command.upgrade(config, "head")
        assert alembic_version_of(engine) == head_revision()
        assert COLUMN in _columns(engine)
        assert INDEX in _indexes(engine)
        with engine.connect() as connection:
            row = connection.execute(
                text(f"SELECT content, {COLUMN} FROM {TABLE}")  # noqa: S608 - 固定表名/列名
            ).one()
        # 不回填：存量消息的删除时间仍然是 NULL（= 未删除）。
        assert row == ("存量消息", None)

        command.downgrade(config, prior_revision("_chat_message_deleted_at"))
        assert COLUMN not in _columns(engine)
        assert INDEX not in _indexes(engine)
        with engine.connect() as connection:
            assert connection.execute(text(f"SELECT COUNT(*) FROM {TABLE}")).scalar() == 1

        command.upgrade(config, "head")
        assert COLUMN in _columns(engine)
    finally:
        engine.dispose()


def test_migration_0038_is_noop_without_chat_message_table(tmp_path):
    """只有部分业务表的库：不报错（表不存在时整段跳过）。"""
    import importlib

    import pytest
    from alembic.migration import MigrationContext
    from alembic.operations import Operations
    from sqlalchemy.exc import OperationalError

    migration = importlib.import_module("migrations.versions.0038_chat_message_deleted_at")
    engine = create_engine(f"sqlite:///{(tmp_path / 'partial-0038.db').as_posix()}")
    try:
        with engine.begin() as connection:
            context = MigrationContext.configure(connection)
            with Operations.context(context):
                migration.upgrade()
        with engine.connect() as connection, pytest.raises(OperationalError):
            connection.execute(text(f"SELECT COUNT(*) FROM {TABLE}")).scalar()
    finally:
        engine.dispose()
