# SPDX-License-Identifier: Apache-2.0
"""迁移 0042（job.queue_only 仅投递队列标记列）升降级回滚。

revision 一律走 tests/migration_refs.py，不在测试里写死 0042 字面量。
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import command
from app.database import build_engine
from app.database_migrations import build_alembic_config
from tests.migration_refs import alembic_version_of, head_revision, prior_revision

_TABLE = "job"
_COLUMN = "queue_only"


def test_queue_only_column_round_trips(tmp_path):
    engine = build_engine(f"sqlite:///{(tmp_path / 'job-queue-only.db').as_posix()}")
    try:
        config = build_alembic_config(engine)
        command.upgrade(config, head_revision())
        assert alembic_version_of(engine) == head_revision()
        columns = {column["name"] for column in sa.inspect(engine).get_columns(_TABLE)}
        assert _COLUMN in columns

        inspector = sa.inspect(engine)
        job = next(col for col in inspector.get_columns(_TABLE) if col["name"] == _COLUMN)
        assert job["nullable"] is False

        command.downgrade(config, prior_revision("job_queue_only"))
        assert alembic_version_of(engine) == prior_revision("job_queue_only")
        assert _COLUMN not in {column["name"] for column in sa.inspect(engine).get_columns(_TABLE)}

        # 再升回 head，确认幂等可重入。
        command.upgrade(config, head_revision())
        assert _COLUMN in {column["name"] for column in sa.inspect(engine).get_columns(_TABLE)}
    finally:
        engine.dispose()
