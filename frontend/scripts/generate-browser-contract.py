#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Generate the browser build's frozen desktop contract + empty v7 database.

Run from the repository root with the backend virtualenv:

    backend/.venv/Scripts/python.exe frontend/scripts/generate-browser-contract.py

The browser build must not import the FastAPI backend at runtime. This script snapshots
the desktop schema revision, application tables, credential-stripping prefixes and the
built-in profile field catalog so the browser stays schema-compatible with backups.
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import sqlite3
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FRONTEND = ROOT / "frontend"
CONTRACT_PATH = FRONTEND / "src" / "browser" / "generated" / "desktopContract.json"
EMPTY_DB_PATH = FRONTEND / "public" / "browser" / "empty-v7.db"


def main() -> int:
    tmp = Path(tempfile.mkdtemp(prefix="rf-browser-contract-"))
    os.environ["RF_DATA_DIR"] = str(tmp)
    os.environ["PYTHONUTF8"] = "1"
    sys.path.insert(0, str(ROOT / "backend"))
    from alembic import command
    from app.config import get_settings
    from app.database import build_engine, database_url_for
    from app.database_migrations import _APPLICATION_TABLES, build_alembic_config
    from app.services.credentials.backup_whitelist import secret_app_setting_prefixes
    from app.services.data_backup import paths as backup_paths
    from app.services.data_backup.asset_categories import ASSET_CATEGORIES
    from app.services.profile.definition_catalog import BUILTIN_SECTION_KEYS, SECTION_BY_KEY

    db_path = tmp / "resume_forge.db"
    engine = build_engine(database_url_for(db_path))
    try:
        command.upgrade(build_alembic_config(engine), "head")
    finally:
        engine.dispose()
    # A clean migrated database contains no user data. Strip transient sidecars.
    for suffix in ("-wal", "-shm", "-journal"):
        Path(str(db_path) + suffix).unlink(missing_ok=True)
    with sqlite3.connect(db_path) as conn:
        conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        conn.execute("VACUUM")
    revision = None
    with sqlite3.connect(db_path) as conn:
        row = conn.execute("SELECT version_num FROM alembic_version").fetchone()
        revision = str(row[0]) if row else None
        epoch = conn.execute("SELECT epoch FROM app_schema_epoch").fetchone()[0]
    assert revision, "migrated database has no alembic revision"
    sections = []
    for key in BUILTIN_SECTION_KEYS:
        s = SECTION_BY_KEY[key]
        sections.append(
            {
                "key": s.key,
                "name": s.name,
                "form": s.form,
                "order": s.order,
                "carrierFieldId": s.carrier_field_id,
                "materialOnly": s.material_only,
                "fields": [
                    {
                        "fieldId": f.field_id,
                        "key": f.key,
                        "label": f.label,
                        "fieldType": f.field_type,
                        "order": f.order,
                        "private": f.private,
                        "enumSuggestions": list(f.enum_suggestions),
                    }
                    for f in s.fields
                ],
            }
        )
    contract = {
        "appName": get_settings().app_name,
        "appVersion": get_settings().app_version,
        "desktopBackupFormatVersion": backup_paths.BACKUP_FORMAT_VERSION,
        "collectionFormatVersion": backup_paths.BACKUP_FORMAT_NESTED_COLLECTION,
        "maxArchiveMembers": 20000,
        "maxManifestBytes": 4 * 1024 * 1024,
        "maxUncompressedBytes": 4096 * 1024 * 1024,
        "schemaEpoch": int(epoch),
        "schemaRevision": revision,
        "tables": list(_APPLICATION_TABLES),
        "assetCategories": list(ASSET_CATEGORIES),
        "secretAppSettingPrefixes": list(secret_app_setting_prefixes()),
        "llmConfigKey": "llm_config",
        "apiKeyMask": "********",
        "defaultDatasetName": "主数据",
        "importedSourceLabel": "导入",
        "mailCredentialTable": "mail_credential",
        "mailAccountTable": "mail_account",
        "mailReauthStatus": "reauth_required",
        "mailReauthReason": "备份不包含邮箱授权信息，恢复后请重新授权",
        "profileSections": sections,
        "generatedAt": __import__("datetime")
        .datetime.now(__import__("datetime").UTC)
        .isoformat(timespec="seconds"),
    }
    CONTRACT_PATH.parent.mkdir(parents=True, exist_ok=True)
    CONTRACT_PATH.write_text(
        json.dumps(contract, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    EMPTY_DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(db_path, EMPTY_DB_PATH)
    sha = hashlib.sha256(EMPTY_DB_PATH.read_bytes()).hexdigest()
    print(
        f"contract={CONTRACT_PATH.relative_to(ROOT)} tables={len(contract['tables'])} revision={revision}"
    )
    print(
        f"empty_db={EMPTY_DB_PATH.relative_to(ROOT)} size={EMPTY_DB_PATH.stat().st_size} sha256={sha}"
    )
    shutil.rmtree(tmp, ignore_errors=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
