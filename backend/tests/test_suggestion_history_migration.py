# SPDX-License-Identifier: Apache-2.0
"""0039 建议历史两表：升级/降级往返、列/FK/CASCADE 与索引 DESC 方向。

revision 引用 ``tests/migration_refs.py``，测试内不写 ``00xx`` 字面量。
"""

from __future__ import annotations

from alembic import command
from app.database_migrations import build_alembic_config
from sqlalchemy import create_engine, inspect, text
from tests.migration_refs import alembic_version_of, head_revision, prior_revision

INTERNAL = "resume_suggestion_history"
EXTERNAL = "external_resume_suggestion_history"
INTERNAL_INDEX = "ix_resume_suggestion_history_resume_id_created_at"
EXTERNAL_INDEX = "ix_external_resume_suggestion_history_external_resume_id_created_at"


def test_migration_history_tables_round_trip(tmp_path):
    """升级：两表/列/FK CASCADE/索引 DESC 就位；降级父版本：两表消失；再升级回来。"""
    engine = create_engine(f"sqlite:///{(tmp_path / 'suggestion-history.db').as_posix()}")
    config = build_alembic_config(engine)
    try:
        command.upgrade(config, prior_revision("_resume_suggestion_history"))
        names = set(inspect(engine).get_table_names())
        assert INTERNAL not in names and EXTERNAL not in names

        command.upgrade(config, "head")
        assert alembic_version_of(engine) == head_revision()
        names = set(inspect(engine).get_table_names())
        assert INTERNAL in names and EXTERNAL in names

        internal_cols = {c["name"] for c in inspect(engine).get_columns(INTERNAL)}
        assert internal_cols == {
            "id",
            "resume_id",
            "job_id",
            "job_title",
            "company",
            "suggestions",
            "chars",
            "limit_count",
            "can_adopt",
            "top_section",
            "created_at",
        }
        external_cols = {c["name"] for c in inspect(engine).get_columns(EXTERNAL)}
        assert external_cols == {
            "id",
            "external_resume_id",
            "job_id",
            "job_title",
            "company",
            "items",
            "warnings",
            "created_at",
        }
        internal_fk = inspect(engine).get_foreign_keys(INTERNAL)
        assert internal_fk[0]["referred_table"] == "resume_record"
        assert internal_fk[0]["options"]["ondelete"] == "CASCADE"
        external_fk = inspect(engine).get_foreign_keys(EXTERNAL)
        assert external_fk[0]["referred_table"] == "external_resume"
        assert external_fk[0]["options"]["ondelete"] == "CASCADE"

        # 索引第二列按规格为 created_at DESC。
        with engine.connect() as conn:
            for index_name in (INTERNAL_INDEX, EXTERNAL_INDEX):
                index_sql = conn.execute(
                    text("SELECT sql FROM sqlite_master WHERE name = :name"),
                    {"name": index_name},
                ).scalar()
                assert index_sql is not None
                assert "created_at DESC" in index_sql

        command.downgrade(config, prior_revision("_resume_suggestion_history"))
        names = set(inspect(engine).get_table_names())
        assert INTERNAL not in names and EXTERNAL not in names

        command.upgrade(config, "head")
        names = set(inspect(engine).get_table_names())
        assert INTERNAL in names and EXTERNAL in names
    finally:
        engine.dispose()
