# SPDX-License-Identifier: Apache-2.0
"""迁移 0041（mail_message.body_render_version 正文版本列）升降级回滚。

revision 一律走 tests/migration_refs.py，不在测试里写死 0041 字面量。
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import command
from app.database import build_engine
from app.database_migrations import build_alembic_config
from tests.migration_refs import alembic_version_of, head_revision, prior_revision

_MESSAGE = "mail_message"
_COLUMN = "body_render_version"


def _engine(tmp_path):
    return build_engine(f"sqlite:///{(tmp_path / 'mail-body-version.db').as_posix()}")


def _columns(engine, table: str) -> set[str]:
    return {column["name"] for column in sa.inspect(engine).get_columns(table)}


def test_body_render_version_column_round_trips(tmp_path):
    engine = _engine(tmp_path)
    try:
        config = build_alembic_config(engine)
        command.upgrade(config, head_revision())
        assert alembic_version_of(engine) == head_revision()
        columns = _columns(engine, _MESSAGE)
        assert _COLUMN in columns

        inspector = sa.inspect(engine)
        message = next(col for col in inspector.get_columns(_MESSAGE) if col["name"] == _COLUMN)
        assert message["nullable"] is False

        command.downgrade(config, prior_revision("mail_body_render_version"))
        assert alembic_version_of(engine) == prior_revision("mail_body_render_version")
        assert _COLUMN not in _columns(engine, _MESSAGE)
    finally:
        engine.dispose()
