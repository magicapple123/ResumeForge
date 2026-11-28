# SPDX-License-Identifier: Apache-2.0
"""0037_conversation_group：建表、回填与升级/降级往返（L-12）。

revision 字面量不写死：head 用 head_revision()，降级用
prior_revision("_conversation_group") 按名字找父版本。
"""

from __future__ import annotations

from alembic import command
from app.database_migrations import build_alembic_config
from sqlalchemy import create_engine, inspect, text
from tests.migration_refs import alembic_version_of, head_revision, prior_revision

TABLE = "chat_conversation_group"


def _columns(engine) -> set[str]:
    return {column["name"] for column in inspect(engine).get_columns(TABLE)}


def test_migration_0037_round_trip_backfills_and_skips_blank(tmp_path):
    """升级：建表 + 回填未软删会话的组名（空名跳过）；降级：表消失。"""
    engine = create_engine(f"sqlite:///{(tmp_path / 'groups.db').as_posix()}")
    config = build_alembic_config(engine)
    try:
        command.upgrade(config, prior_revision("_conversation_group"))
        with engine.begin() as connection:
            connection.execute(
                text(
                    "INSERT INTO chat_conversation "
                    "(title, surface, pinned, favorite, archived, group_name, memory_off, "
                    " persona_id, created_at, updated_at) "
                    "VALUES ('一', 'page', 0, 0, 0, '字节', 0, '', "
                    "'2026-11-20 10:00:00', '2026-11-20 11:00:00')"
                )
            )
            connection.execute(
                text(
                    "INSERT INTO chat_conversation "
                    "(title, surface, pinned, favorite, archived, group_name, memory_off, "
                    " persona_id, created_at, updated_at) "
                    "VALUES ('二', 'page', 0, 0, 0, '   ', 0, '', "
                    "'2026-11-20 10:00:00', '2026-11-20 11:00:00')"
                )
            )
            connection.execute(
                text(
                    "INSERT INTO chat_conversation "
                    "(title, surface, pinned, favorite, archived, group_name, memory_off, "
                    " persona_id, created_at, updated_at) "
                    "VALUES ('三', 'page', 0, 0, 0, '字节', 0, '', "
                    "'2026-11-21 10:00:00', '2026-11-21 12:00:00')"
                )
            )

        command.upgrade(config, "head")
        assert alembic_version_of(engine) == head_revision()
        assert "surface" in _columns(engine)
        with engine.connect() as connection:
            rows = connection.execute(
                text(f"SELECT name, COUNT(*) FROM {TABLE} GROUP BY name")
            ).all()
        # 两个「字节」合并成一行；纯空白不建组。
        assert rows == [("字节", 1)]

        command.downgrade(config, prior_revision("_conversation_group"))
        assert alembic_version_of(engine) != head_revision()
        assert TABLE not in set(inspect(engine).get_table_names())

        command.upgrade(config, "head")
        assert TABLE in set(inspect(engine).get_table_names())
    finally:
        engine.dispose()


def test_migration_0037_is_noop_without_conversation_table(tmp_path):
    """会话表不存在的库：不报错，只建空注册表。"""
    import importlib

    from alembic.migration import MigrationContext
    from alembic.operations import Operations

    migration = importlib.import_module("migrations.versions.0037_conversation_group")
    engine = create_engine(f"sqlite:///{(tmp_path / 'partial-0037.db').as_posix()}")
    try:
        with engine.begin() as connection:
            context = MigrationContext.configure(connection)
            with Operations.context(context):
                migration.upgrade()
        assert TABLE in set(inspect(engine).get_table_names())
        migration_engine = engine

        with migration_engine.begin() as connection:
            context = MigrationContext.configure(connection)
            with Operations.context(context):
                migration.downgrade()
        assert TABLE not in set(inspect(engine).get_table_names())
    finally:
        engine.dispose()
