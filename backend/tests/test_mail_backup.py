# SPDX-License-Identifier: Apache-2.0
"""邮件中心备份语义：授权凭据绝不进入普通备份，恢复后账户必须重新授权。

两条路径都验：
1. 快照级的 _strip_mail_credentials（删除 + 状态标记 + 最终闸）；
2. 完整导出包（含用户显式勾选 include_api_keys 的格式 3）——邮箱凭据仍然被剥离，
   因为它不属于「模型 API Key」这个选项的语义。
"""

from __future__ import annotations

import json
import sqlite3
import zipfile
from contextlib import closing
from pathlib import Path

from app.database import engine, session_engine
from app.database_migrations import backup_sqlite_database
from app.models.mail_account import MAIL_ACCOUNT_REAUTH_REQUIRED, MailAccount, MailCredential
from app.services.data_backup import DATABASE_MEMBER, create_backup_archive
from app.services.data_backup.api_keys import (
    _assert_no_mail_credentials,
    _strip_mail_credentials,
)

SECRET_CANARY = "mail-auth-code-canary-0123456789abcdef"
ACCESS_CANARY = "mail-access-token-canary-0123456789abcdef"


def _seed_account(db_session) -> int:
    account = MailAccount(
        dataset_key="main",
        provider="qq",
        email_address="jobseeker@qq.example.test",
        display_name="求职者小周",
        auth_type="password",
        status="active",
        settings={"imap_host": "imap.example.test", "imap_port": 993},
    )
    db_session.add(account)
    db_session.commit()
    credential = MailCredential(
        dataset_key="main",
        account_id=account.id,
        auth_type="password",
        secret_ciphertext=SECRET_CANARY,
        storage="dpapi",
        access_token_ciphertext=ACCESS_CANARY,
    )
    db_session.add(credential)
    db_session.commit()
    return account.id


def _read_archive_db(archive_path: Path, tmp_path: Path) -> Path:
    extracted = tmp_path / "archive-mail-check.db"
    with zipfile.ZipFile(archive_path) as archive:
        extracted.write_bytes(archive.read(DATABASE_MEMBER))
    return extracted


def test_strip_mail_credentials_removes_secret_and_marks_reauth(tmp_path, db_session):
    account_id = _seed_account(db_session)
    snapshot = backup_sqlite_database(session_engine(db_session), output_dir=tmp_path)
    assert snapshot is not None
    _strip_mail_credentials(snapshot)
    _assert_no_mail_credentials(snapshot)

    with closing(sqlite3.connect(snapshot)) as connection:
        credential_count = connection.execute("SELECT COUNT(*) FROM mail_credential").fetchone()[0]
        status, reason = connection.execute(
            "SELECT status, status_reason FROM mail_account WHERE id = ?", (account_id,)
        ).fetchone()
    assert credential_count == 0, "备份副本里不允许留下任何邮箱凭据行"
    assert status == MAIL_ACCOUNT_REAUTH_REQUIRED
    assert "重新授权" in reason


def test_full_backup_never_ships_mail_credentials_even_with_api_keys(tmp_path, db_session):
    _seed_account(db_session)
    # include_api_keys 只表示"带上模型 API Key"，不表示"带上邮箱授权"。
    archive = create_backup_archive(engine, tmp_path / "staging", include_api_keys=True)
    database = _read_archive_db(archive, tmp_path)
    raw_bytes = database.read_bytes()
    assert SECRET_CANARY.encode() not in raw_bytes, "授权码不得出现在备份包内的数据库里"
    assert ACCESS_CANARY.encode() not in raw_bytes, "OAuth 访问令牌不得出现在备份包里"

    with closing(sqlite3.connect(database)) as connection:
        tables = {
            row[0]
            for row in connection.execute("SELECT name FROM sqlite_master WHERE type='table'")
        }
        assert "mail_credential" in tables
        assert connection.execute("SELECT COUNT(*) FROM mail_credential").fetchone()[0] == 0
        rows = connection.execute("SELECT status, status_reason FROM mail_account").fetchall()
    assert rows and all(status == MAIL_ACCOUNT_REAUTH_REQUIRED for status, _ in rows)
    assert all("重新授权" in reason for _, reason in rows)


def test_ordinary_backup_manifest_still_declares_no_api_keys(tmp_path, db_session):
    _seed_account(db_session)
    archive = create_backup_archive(engine, tmp_path / "staging")
    with zipfile.ZipFile(archive) as bundle:
        manifest = json.loads(bundle.read("manifest.json"))
    assert manifest["api_key_included"] is False
    # 新表随包走（表清单自动从模型注册表推导）。
    assert "mail_message" in manifest["tables"] and "mail_account" in manifest["tables"]
