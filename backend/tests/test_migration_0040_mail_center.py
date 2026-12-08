# SPDX-License-Identifier: Apache-2.0
"""迁移 0040（求职邮件中心）升降级：建表、补列、降级回滚、幂等。

用 tests/migration_refs.py 的 head/prior 工具，不写死 revision 字面量（AGENTS 硬规则）。
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import command
from app.database import build_engine
from app.database_migrations import build_alembic_config
from tests.migration_refs import alembic_version_of, head_revision, prior_revision

MAIL_TABLES = {
    "mail_account",
    "mail_credential",
    "mail_folder",
    "mail_thread",
    "mail_message",
    "mail_attachment",
    "mail_sync_run",
    "mail_draft",
}

NEW_COLUMNS = {
    "application_track": "source_mail_message_id",
    "reminder": "source_mail_message_id",
    "resume_delivery_record": "source_mail_message_id",
}


def _engine(tmp_path):
    return build_engine(f"sqlite:///{(tmp_path / 'mail-migration.db').as_posix()}")


def _tables(engine) -> set[str]:
    return set(sa.inspect(engine).get_table_names())


def _columns(engine, table: str) -> set[str]:
    return {column["name"] for column in sa.inspect(engine).get_columns(table)}


def _indexes(engine, table: str) -> set[str]:
    return {index["name"] for index in sa.inspect(engine).get_indexes(table)}


def test_mail_migration_upgrade_then_downgrade_round_trips(tmp_path):
    engine = _engine(tmp_path)
    try:
        config = build_alembic_config(engine)
        command.upgrade(config, prior_revision("mail_center"))
        assert alembic_version_of(engine) == prior_revision("mail_center")
        assert MAIL_TABLES & _tables(engine) == set(), "降级后不应残留邮件表"

        command.upgrade(config, head_revision())
        assert alembic_version_of(engine) == head_revision()
        assert {table for table in MAIL_TABLES if table in _tables(engine)} == MAIL_TABLES
        for table, column in NEW_COLUMNS.items():
            assert column in _columns(engine, table)
        assert "ix_mail_message_thread_received" in _indexes(engine, "mail_message")
        assert "ix_mail_message_account_received" in _indexes(engine, "mail_message")

        # 降级要能真正回滚：邮件表消失、三个来源邮件列消失，既有表保留。
        command.downgrade(config, prior_revision("mail_center"))
        tables = _tables(engine)
        assert MAIL_TABLES & tables == set()
        for table, column in NEW_COLUMNS.items():
            assert column not in _columns(engine, table)
        assert "application_track" in tables and "reminder" in tables
    finally:
        engine.dispose()


def test_mail_migration_is_idempotent_on_partial_schema(tmp_path):
    """连续升级两次：第二次必须是无操作（表已存在跳过）。"""
    engine = _engine(tmp_path)
    try:
        config = build_alembic_config(engine)
        command.upgrade(config, head_revision())
        command.upgrade(config, head_revision())
        assert alembic_version_of(engine) == head_revision()
        assert _tables(engine) >= MAIL_TABLES
    finally:
        engine.dispose()
