# SPDX-License-Identifier: Apache-2.0
"""0040：求职邮件中心——账户/凭据/文件夹、会话/邮件/附件、同步批次/草稿，以及
求职进度、提醒、投递记录上的来源邮件列。

结构取舍：

1. **凭据单独一张表**（mail_credential）：普通备份按表名整表剥离，避免把可用的
   授权码 / OAuth 刷新令牌打进备份包；账户表只留"授权是否可用"的状态。
2. **墓碑而不是删除**：mail_message.remote_deleted_at 标记服务器上已不存在的邮件，
   已确认的求职进度 / 提醒 / 投递记录得以继续保留并标注「原邮件已删除」。
3. **来源邮件列刻意不加外键**：邮件被外部删除后，进度 / 提醒 / 投递记录必须保留；
   外键置空后界面就说不清"原邮件是哪封"。读侧按 id 查墓碑。
4. **同步批次可信标记**：只有完整可信快照才允许删除对账（见 services/mail/sync）。
5. 复合索引支撑列表页：会话时间线 (thread_id, received_at) 与按账户收信时间
   (account_id, received_at)。

升级幂等：表已存在跳过、列已存在跳过；父表缺失时不建悬挂外键。降级逐表删除并
在 SQLite 上用 batch_alter_table 去掉新增列，索引随表/列消失。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0040_mail_center"
down_revision: str | Sequence[str] | None = "0039_resume_suggestion_history"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_ACCOUNT = "mail_account"
_CREDENTIAL = "mail_credential"
_FOLDER = "mail_folder"
_THREAD = "mail_thread"
_MESSAGE = "mail_message"
_ATTACHMENT = "mail_attachment"
_SYNC_RUN = "mail_sync_run"
_DRAFT = "mail_draft"

_TABLES: tuple[str, ...] = (
    _ACCOUNT,
    _CREDENTIAL,
    _FOLDER,
    _THREAD,
    _MESSAGE,
    _ATTACHMENT,
    _SYNC_RUN,
    _DRAFT,
)

# 新增列：(表, 列名, 列定义, 索引名)。列名与模型逐字一致，index=True 的列补同名索引。
_NEW_COLUMNS: tuple[tuple[str, str, sa.Column, str], ...] = (
    (
        "application_track",
        "source_mail_message_id",
        sa.Column("source_mail_message_id", sa.Integer(), nullable=True),
        "ix_application_track_source_mail_message_id",
    ),
    (
        "reminder",
        "source_mail_message_id",
        sa.Column("source_mail_message_id", sa.Integer(), nullable=True),
        "ix_reminder_source_mail_message_id",
    ),
    (
        "resume_delivery_record",
        "source_mail_message_id",
        sa.Column("source_mail_message_id", sa.Integer(), nullable=True),
        "ix_resume_delivery_record_source_mail_message_id",
    ),
    (
        "resume_delivery_record",
        "source_mail_thread_id",
        sa.Column("source_mail_thread_id", sa.Integer(), nullable=True),
        "",
    ),
    (
        "resume_delivery_record",
        "mail_account_id",
        sa.Column("mail_account_id", sa.Integer(), nullable=True),
        "",
    ),
)


def _table_names() -> set[str]:
    return set(sa.inspect(op.get_bind()).get_table_names())


def _column_names(table: str) -> set[str]:
    inspector = sa.inspect(op.get_bind())
    if table not in set(inspector.get_table_names()):
        return set()
    return {column["name"] for column in inspector.get_columns(table)}


def _index_names(table: str) -> set[str]:
    inspector = sa.inspect(op.get_bind())
    if table not in set(inspector.get_table_names()):
        return set()
    return {index["name"] for index in inspector.get_indexes(table)}


def _create_account() -> None:
    op.create_table(
        _ACCOUNT,
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("dataset_key", sa.String(length=32), nullable=False, server_default="main"),
        sa.Column("provider", sa.String(length=16), nullable=False, server_default="imap"),
        sa.Column("email_address", sa.String(length=320), nullable=False, server_default=""),
        sa.Column("display_name", sa.String(length=120), nullable=False, server_default=""),
        sa.Column("label", sa.String(length=120), nullable=False, server_default=""),
        sa.Column("auth_type", sa.String(length=16), nullable=False, server_default="password"),
        sa.Column("status", sa.String(length=24), nullable=False, server_default="active"),
        sa.Column("status_reason", sa.String(length=500), nullable=False, server_default=""),
        sa.Column("settings", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("capabilities", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("sync_options", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("last_sync_at", sa.DateTime(), nullable=True),
        sa.Column("last_sync_error", sa.Text(), nullable=False, server_default=""),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("dataset_key", "email_address", name="uq_mail_account_dataset_address"),
    )
    op.create_index("ix_mail_account_dataset_key", _ACCOUNT, ["dataset_key"])
    op.create_index("ix_mail_account_status", _ACCOUNT, ["status"])


def _create_credential() -> None:
    op.create_table(
        _CREDENTIAL,
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("dataset_key", sa.String(length=32), nullable=False, server_default="main"),
        sa.Column(
            "account_id",
            sa.Integer(),
            sa.ForeignKey("mail_account.id", ondelete="CASCADE"),
            nullable=False,
            unique=True,
        ),
        sa.Column("auth_type", sa.String(length=16), nullable=False, server_default="password"),
        sa.Column("secret_ref", sa.String(length=500), nullable=False, server_default=""),
        sa.Column("secret_ciphertext", sa.Text(), nullable=False, server_default=""),
        sa.Column("storage", sa.String(length=24), nullable=False, server_default="dpapi"),
        sa.Column("access_token_ref", sa.String(length=500), nullable=False, server_default=""),
        sa.Column("access_token_ciphertext", sa.Text(), nullable=False, server_default=""),
        sa.Column("access_expires_at", sa.DateTime(), nullable=True),
        sa.Column("last_refresh_at", sa.DateTime(), nullable=True),
        sa.Column("refresh_error", sa.String(length=500), nullable=False, server_default=""),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_mail_credential_dataset_key", _CREDENTIAL, ["dataset_key"])


def _create_folder() -> None:
    op.create_table(
        _FOLDER,
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("dataset_key", sa.String(length=32), nullable=False, server_default="main"),
        sa.Column(
            "account_id",
            sa.Integer(),
            sa.ForeignKey("mail_account.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("remote_name", sa.String(length=255), nullable=False, server_default=""),
        sa.Column("display_name", sa.String(length=255), nullable=False, server_default=""),
        sa.Column("role", sa.String(length=16), nullable=False, server_default="custom"),
        sa.Column("uidvalidity", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("uidnext", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("last_uid", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("last_complete_uid", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("message_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("unread_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("last_sync_at", sa.DateTime(), nullable=True),
        sa.Column("last_error", sa.Text(), nullable=False, server_default=""),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("account_id", "remote_name", name="uq_mail_folder_account_name"),
    )
    op.create_index("ix_mail_folder_dataset_key", _FOLDER, ["dataset_key"])
    op.create_index("ix_mail_folder_account_id", _FOLDER, ["account_id"])
    op.create_index("ix_mail_folder_role", _FOLDER, ["role"])


def _create_thread() -> None:
    op.create_table(
        _THREAD,
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("dataset_key", sa.String(length=32), nullable=False, server_default="main"),
        sa.Column(
            "account_id",
            sa.Integer(),
            sa.ForeignKey("mail_account.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("subject_key", sa.String(length=500), nullable=False, server_default=""),
        sa.Column("subject", sa.String(length=500), nullable=False, server_default=""),
        sa.Column("participants", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("first_message_at", sa.DateTime(), nullable=True),
        sa.Column("last_message_at", sa.DateTime(), nullable=True),
        sa.Column("message_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("unread_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("has_attachment", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("has_outbound", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("last_direction", sa.String(length=8), nullable=False, server_default="inbound"),
        sa.Column("last_inbound_at", sa.DateTime(), nullable=True),
        sa.Column("last_outbound_at", sa.DateTime(), nullable=True),
        sa.Column("needs_reply", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("starred", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("category", sa.String(length=24), nullable=False, server_default="other"),
        sa.Column("job_related", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("job_view", sa.String(length=16), nullable=False, server_default="auto"),
        sa.Column(
            "job_related_source", sa.String(length=16), nullable=False, server_default="none"
        ),
        sa.Column("classification", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("suggested_status", sa.String(length=32), nullable=False, server_default=""),
        sa.Column("suggested_track_id", sa.Integer(), nullable=True),
        sa.Column("suggested_at", sa.DateTime(), nullable=True),
        sa.Column("recognition_confirmed_at", sa.DateTime(), nullable=True),
        sa.Column("linked_job_id", sa.Integer(), sa.ForeignKey("job.id", ondelete="SET NULL")),
        sa.Column(
            "linked_track_id",
            sa.Integer(),
            sa.ForeignKey("application_track.id", ondelete="SET NULL"),
        ),
        sa.Column("link_source", sa.String(length=16), nullable=False, server_default="none"),
        sa.Column(
            "linked_resume_id",
            sa.Integer(),
            sa.ForeignKey("resume_record.id", ondelete="SET NULL"),
        ),
        sa.Column(
            "linked_external_resume_id",
            sa.Integer(),
            sa.ForeignKey("external_resume.id", ondelete="SET NULL"),
        ),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
    )
    for name, columns in (
        ("ix_mail_thread_dataset_key", ["dataset_key"]),
        ("ix_mail_thread_account_id", ["account_id"]),
        ("ix_mail_thread_subject_key", ["subject_key"]),
        ("ix_mail_thread_last_message_at", ["last_message_at"]),
        ("ix_mail_thread_needs_reply", ["needs_reply"]),
        ("ix_mail_thread_starred", ["starred"]),
        ("ix_mail_thread_category", ["category"]),
        ("ix_mail_thread_job_related", ["job_related"]),
        ("ix_mail_thread_linked_job_id", ["linked_job_id"]),
        ("ix_mail_thread_linked_track_id", ["linked_track_id"]),
    ):
        op.create_index(name, _THREAD, columns)


def _create_message() -> None:
    op.create_table(
        _MESSAGE,
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("dataset_key", sa.String(length=32), nullable=False, server_default="main"),
        sa.Column(
            "account_id",
            sa.Integer(),
            sa.ForeignKey("mail_account.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "folder_id",
            sa.Integer(),
            sa.ForeignKey("mail_folder.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "thread_id",
            sa.Integer(),
            sa.ForeignKey("mail_thread.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("remote_uid", sa.Integer(), nullable=True),
        sa.Column("remote_uidvalidity", sa.Integer(), nullable=True),
        sa.Column("message_id", sa.String(length=500), nullable=False, server_default=""),
        sa.Column("in_reply_to", sa.String(length=500), nullable=False, server_default=""),
        sa.Column("references", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("subject", sa.String(length=500), nullable=False, server_default=""),
        sa.Column("from_name", sa.String(length=200), nullable=False, server_default=""),
        sa.Column("from_address", sa.String(length=320), nullable=False, server_default=""),
        sa.Column("to_list", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("cc_list", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("bcc_list", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("reply_to_list", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("sent_at", sa.DateTime(), nullable=True),
        sa.Column("received_at", sa.DateTime(), nullable=False),
        sa.Column("snippet", sa.String(length=500), nullable=False, server_default=""),
        sa.Column("body_text", sa.Text(), nullable=False, server_default=""),
        sa.Column("body_html", sa.Text(), nullable=False, server_default=""),
        sa.Column("has_attachment", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("is_read", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("is_starred", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("is_draft", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("is_sent", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("size_bytes", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("origin", sa.String(length=16), nullable=False, server_default="remote"),
        sa.Column("remote_deleted_at", sa.DateTime(), nullable=True),
        sa.Column("last_seen_run_id", sa.Integer(), nullable=True),
        sa.Column("recognition", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("job_related", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("folder_id", "remote_uid", name="uq_mail_message_folder_uid"),
    )
    for name, columns in (
        ("ix_mail_message_dataset_key", ["dataset_key"]),
        ("ix_mail_message_account_id", ["account_id"]),
        ("ix_mail_message_folder_id", ["folder_id"]),
        ("ix_mail_message_thread_id", ["thread_id"]),
        ("ix_mail_message_message_id", ["message_id"]),
        ("ix_mail_message_received_at", ["received_at"]),
        ("ix_mail_message_is_read", ["is_read"]),
        ("ix_mail_message_is_starred", ["is_starred"]),
        ("ix_mail_message_is_sent", ["is_sent"]),
        ("ix_mail_message_thread_received", ["thread_id", "received_at"]),
        ("ix_mail_message_account_received", ["account_id", "received_at"]),
    ):
        op.create_index(name, _MESSAGE, columns)


def _create_attachment() -> None:
    op.create_table(
        _ATTACHMENT,
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("dataset_key", sa.String(length=32), nullable=False, server_default="main"),
        sa.Column(
            "message_id",
            sa.Integer(),
            sa.ForeignKey("mail_message.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("filename", sa.String(length=255), nullable=False, server_default=""),
        sa.Column(
            "content_type",
            sa.String(length=128),
            nullable=False,
            server_default="application/octet-stream",
        ),
        sa.Column("size_bytes", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("content_id", sa.String(length=255), nullable=False, server_default=""),
        sa.Column("is_inline", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("source", sa.String(length=20), nullable=False, server_default="remote"),
        sa.Column("source_ref", sa.String(length=500), nullable=False, server_default=""),
        sa.Column("user_file_id", sa.Integer(), sa.ForeignKey("user_file.id", ondelete="SET NULL")),
        sa.Column(
            "resume_id", sa.Integer(), sa.ForeignKey("resume_record.id", ondelete="SET NULL")
        ),
        sa.Column(
            "external_resume_id",
            sa.Integer(),
            sa.ForeignKey("external_resume.id", ondelete="SET NULL"),
        ),
        sa.Column("cache_rel_path", sa.String(length=500), nullable=False, server_default=""),
        sa.Column("status", sa.String(length=16), nullable=False, server_default="pending"),
        sa.Column("checksum", sa.String(length=64), nullable=False, server_default=""),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_mail_attachment_dataset_key", _ATTACHMENT, ["dataset_key"])
    op.create_index("ix_mail_attachment_message_id", _ATTACHMENT, ["message_id"])


def _create_sync_run() -> None:
    op.create_table(
        _SYNC_RUN,
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("dataset_key", sa.String(length=32), nullable=False, server_default="main"),
        sa.Column(
            "account_id",
            sa.Integer(),
            sa.ForeignKey("mail_account.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("trigger", sa.String(length=16), nullable=False, server_default="manual"),
        sa.Column("mode", sa.String(length=16), nullable=False, server_default="incremental"),
        sa.Column("status", sa.String(length=16), nullable=False, server_default="running"),
        sa.Column("trusted", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("started_at", sa.DateTime(), nullable=False),
        sa.Column("finished_at", sa.DateTime(), nullable=True),
        sa.Column("fetched_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("updated_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("deleted_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("folder_results", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("error", sa.Text(), nullable=False, server_default=""),
    )
    op.create_index("ix_mail_sync_run_dataset_key", _SYNC_RUN, ["dataset_key"])
    op.create_index("ix_mail_sync_run_account_id", _SYNC_RUN, ["account_id"])
    op.create_index("ix_mail_sync_run_status", _SYNC_RUN, ["status"])


def _create_draft() -> None:
    op.create_table(
        _DRAFT,
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("dataset_key", sa.String(length=32), nullable=False, server_default="main"),
        sa.Column(
            "account_id",
            sa.Integer(),
            sa.ForeignKey("mail_account.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("kind", sa.String(length=16), nullable=False, server_default="compose"),
        sa.Column("status", sa.String(length=16), nullable=False, server_default="local"),
        sa.Column("thread_id", sa.Integer(), nullable=True),
        sa.Column("in_reply_to_message_id", sa.Integer(), nullable=True),
        sa.Column("payload", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("ai_context", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("error", sa.Text(), nullable=False, server_default=""),
        sa.Column("remote_uid", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_mail_draft_dataset_key", _DRAFT, ["dataset_key"])
    op.create_index("ix_mail_draft_account_id", _DRAFT, ["account_id"])
    op.create_index("ix_mail_draft_status", _DRAFT, ["status"])
    op.create_index("ix_mail_draft_thread_id", _DRAFT, ["thread_id"])


def _create_tables() -> None:
    tables = _table_names()
    if _ACCOUNT not in tables:
        _create_account()
    if _ACCOUNT in _table_names() and _CREDENTIAL not in _table_names():
        _create_credential()
    if _ACCOUNT in _table_names() and _FOLDER not in _table_names():
        _create_folder()
    tables = _table_names()
    if _ACCOUNT in tables and _FOLDER in tables and _THREAD not in tables:
        _create_thread()
    tables = _table_names()
    if _ACCOUNT in tables and _FOLDER in tables and _THREAD in tables and _MESSAGE not in tables:
        _create_message()
    tables = _table_names()
    if _MESSAGE in tables and _ATTACHMENT not in tables:
        _create_attachment()
    if _ACCOUNT in _table_names() and _SYNC_RUN not in _table_names():
        _create_sync_run()
    if _ACCOUNT in _table_names() and _DRAFT not in _table_names():
        _create_draft()


def _add_source_columns() -> None:
    tables = _table_names()
    for table, column_name, column, index_name in _NEW_COLUMNS:
        if table not in tables:
            continue
        columns = _column_names(table)
        if column_name in columns:
            continue
        op.add_column(table, column)
        if index_name:
            op.create_index(index_name, table, [column_name])


def upgrade() -> None:
    """建邮件中心全部表并补三张业务表的来源邮件列；已存在则跳过。"""
    _create_tables()
    _add_source_columns()


def downgrade() -> None:
    """删来源邮件列与邮件中心全部表（索引随表消失）；不存在则跳过。"""
    bind_is_sqlite = op.get_bind().dialect.name == "sqlite"
    tables = _table_names()
    for table, column_name, _column, index_name in reversed(_NEW_COLUMNS):
        if table not in tables or column_name not in _column_names(table):
            continue
        if index_name:
            indexes = _index_names(table)
            if index_name in indexes:
                op.drop_index(index_name, table_name=table)
        # SQLite 3.35+ 支持原生 DROP COLUMN，且不会像 batch_alter_table 那样反射整表：
        # 部分业务表的库（例如 external_resume 已被删掉、application_track 仍引用它）里，
        # 反射会因找不到被引用的表而抛 NoSuchTableError —— 迁移必须能跳过。
        if bind_is_sqlite:
            quote = op.get_bind().dialect.identifier_preparer.quote
            op.execute(f"ALTER TABLE {quote(table)} DROP COLUMN {quote(column_name)}")
        else:
            with op.batch_alter_table(table) as batch:
                batch.drop_column(column_name)
    tables = _table_names()
    for table_name in (
        _ATTACHMENT,
        _MESSAGE,
        _DRAFT,
        _THREAD,
        _SYNC_RUN,
        _CREDENTIAL,
        _FOLDER,
        _ACCOUNT,
    ):
        if table_name in tables:
            op.drop_table(table_name)
