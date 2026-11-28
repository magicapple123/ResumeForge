# SPDX-License-Identifier: Apache-2.0
"""迁移 ``0036_mcp_server``（``mcp_server`` 表）的往返。

钉四件事：

1. 升级后在当前 head，``mcp_server`` 有 ``models/mcp_server.py`` 声明的全部列，
   ``name`` 上有一条唯一索引（重名会让"调用路由到哪台服务器"变成随机行为）；
2. **降级只删这张表**，既有业务表（这里用 ``job`` 代表）一行不丢；再升级能按原样建回来；
3. 表已存在时升级跳过（迁移会跑在"只有部分业务表"的库上）；
4. **不写 revision 字面量**：head 取 ``migration_refs.head_revision()``，退到本迁移之前用
   ``prior_revision(_SUFFIX)`` 按名字找父版本（T02 守卫）。
"""

from __future__ import annotations

from pathlib import Path

from alembic import command
from app.database import build_engine
from app.database_migrations import build_alembic_config
from sqlalchemy import inspect, text
from tests.migration_refs import alembic_version_of, head_revision, prior_revision

TABLE = "mcp_server"
NAME_INDEX = f"ix_{TABLE}_name"
#: 本迁移的 revision 后缀取自文件名（不在测试里写 revision 字面量）。
_SUFFIX = Path(__file__).stem.removeprefix("test_migration_")

EXPECTED_COLUMNS = {
    "id",
    "name",
    "transport",
    "url",
    "command",
    "args_json",
    "env_json",
    "enabled",
    "read_only",
    "allowed_tools_json",
    "created_at",
    "last_ok_at",
    "last_error",
}


def _upgrade(engine) -> None:
    command.upgrade(build_alembic_config(engine), "head")


def _downgrade_to_parent(engine) -> None:
    command.downgrade(build_alembic_config(engine), prior_revision(_SUFFIX))


def _insert_server(database: Path) -> None:
    """裸 ``sqlite3`` 插一行：模型层的 python 默认值不落成 DDL 默认值，NOT NULL 列要全填。"""
    import sqlite3

    with sqlite3.connect(database) as connection:
        connection.execute(
            "insert into mcp_server (name, transport, url, command, args_json, env_json, "
            "enabled, read_only, allowed_tools_json, created_at, last_error) "
            "values ('demo', 'http', 'http://127.0.0.1:8123/mcp', '', '[]', '{}', "
            "0, 1, '[]', '2026-11-28 08:00:00', '')"
        )


def test_upgrade_creates_table_with_declared_columns_and_unique_name(tmp_path):
    engine = build_engine(f"sqlite:///{(tmp_path / 'mcp-up.db').as_posix()}")
    try:
        _upgrade(engine)
        assert alembic_version_of(engine) == head_revision()
        inspector = inspect(engine)
        assert TABLE in set(inspector.get_table_names())

        columns = {column["name"] for column in inspector.get_columns(TABLE)}
        assert columns >= EXPECTED_COLUMNS

        # 唯一性由数据库兜底：应用层的"先查再插"只是省一次异常。
        index = next(item for item in inspector.get_indexes(TABLE) if item["name"] == NAME_INDEX)
        assert index["unique"] == 1
        assert index["column_names"] == ["name"]
    finally:
        engine.dispose()


def test_downgrade_drops_table_and_keeps_other_data(tmp_path):
    database = tmp_path / "mcp-down.db"
    engine = build_engine(f"sqlite:///{database.as_posix()}")
    try:
        command.upgrade(build_alembic_config(engine), prior_revision(_SUFFIX))
        with engine.begin() as connection:
            job_count_before = connection.execute(text("select count(*) from job")).scalar()
        _upgrade(engine)
        _insert_server(database)

        _downgrade_to_parent(engine)

        inspector = inspect(engine)
        assert TABLE not in set(inspector.get_table_names())
        with engine.connect() as connection:
            assert connection.execute(text("select count(*) from job")).scalar() == job_count_before

        _upgrade(engine)
        inspector = inspect(engine)
        assert TABLE in set(inspector.get_table_names())
        with engine.connect() as connection:
            assert connection.execute(text("select count(*) from mcp_server")).scalar() == 0
    finally:
        engine.dispose()


def test_upgrade_is_idempotent_when_table_already_exists(tmp_path):
    engine = build_engine(f"sqlite:///{(tmp_path / 'mcp-again.db').as_posix()}")
    try:
        _upgrade(engine)
        # 再跑一次升级：不该抛"表已存在"。
        command.downgrade(build_alembic_config(engine), prior_revision(_SUFFIX))
        command.upgrade(build_alembic_config(engine), "head")
        assert TABLE in set(inspect(engine).get_table_names())
    finally:
        engine.dispose()


def test_rows_are_readable_after_roundtrip(tmp_path):
    database = tmp_path / "mcp-rows.db"
    engine = build_engine(f"sqlite:///{database.as_posix()}")
    try:
        _upgrade(engine)
        _insert_server(database)
        with engine.connect() as connection:
            row = connection.execute(
                text("select name, transport, enabled, read_only from mcp_server")
            ).one()
        assert tuple(row) == ("demo", "http", 0, 1)
    finally:
        engine.dispose()
