# SPDX-License-Identifier: Apache-2.0
"""#3 存量回填脚本：默认 dry-run、写前备份、幂等、只处理 origin=remote。"""

from __future__ import annotations

import importlib.util
import json
import sqlite3
from pathlib import Path

import pytest

_SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "backfill_mail_html_text.py"


def _load_script():
    spec = importlib.util.spec_from_file_location("backfill_mail_html_text", _SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _seed_db(path: Path) -> None:
    connection = sqlite3.connect(path)
    connection.execute(
        "CREATE TABLE mail_message ("
        "id INTEGER PRIMARY KEY, origin TEXT, snippet TEXT, body_text TEXT, body_html TEXT)"
    )
    connection.executemany(
        "INSERT INTO mail_message (id, origin, snippet, body_text, body_html) VALUES (?,?,?,?,?)",
        [
            (
                1,
                "remote",
                "<!doctype html> <!--[if mso]><![endif]--> 验证码 123456",
                "<!doctype html> 验证码 123456",
                "<!doctype html><!--[if mso | IE]><![endif]--><p>验证码 123456</p>",
            ),
            (2, "remote", "<!-- 残留 -->", "<!-- 残留 -->", ""),
            (3, "local", "<!-- 本地 -->", "<!-- 本地 -->", "<!-- 本地 --><p>本地草稿</p>"),
            (4, "remote", "已干净", "已干净", "<p>已干净</p>"),
        ],
    )
    connection.commit()
    connection.close()


def _run(module, monkeypatch, capsys, db_path: Path, *extra: str) -> tuple[int, dict]:
    monkeypatch.setattr(
        module.sys, "argv", ["backfill_mail_html_text.py", "--db", str(db_path), *extra]
    )
    code = module.main()
    lines = [line for line in capsys.readouterr().out.strip().splitlines() if line.strip()]
    return code, json.loads(lines[-1])


def _rows(path: Path) -> dict[int, tuple[str, str]]:
    connection = sqlite3.connect(path)
    try:
        return {
            int(row[0]): (row[1], row[2])
            for row in connection.execute("SELECT id, body_text, snippet FROM mail_message")
        }
    finally:
        connection.close()


def test_backfill_defaults_to_dry_run_and_requires_db(tmp_path, monkeypatch, capsys):
    module = _load_script()
    db_path = tmp_path / "copy.db"
    _seed_db(db_path)
    before = _rows(db_path)

    code, summary = _run(module, monkeypatch, capsys, db_path)
    assert code == 0
    assert summary == {"scanned": 2, "updated": 0, "skipped": 1}
    assert _rows(db_path) == before
    assert not (tmp_path / "backups").exists()

    monkeypatch.setattr(module.sys, "argv", ["backfill_mail_html_text.py"])
    with pytest.raises(SystemExit):
        module.main()


def test_backfill_apply_backs_up_updates_only_remote_and_is_idempotent(
    tmp_path, monkeypatch, capsys
):
    module = _load_script()
    db_path = tmp_path / "copy.db"
    _seed_db(db_path)
    local_before = _rows(db_path)[3]

    code, summary = _run(module, monkeypatch, capsys, db_path, "--apply")
    assert code == 0
    assert summary == {"scanned": 2, "updated": 1, "skipped": 1}

    rows = _rows(db_path)
    assert rows[1] == ("验证码 123456", "验证码 123456")
    # 缺 body_html 的 remote 行跳过、local 行不参与回填。
    assert rows[2] == ("<!-- 残留 -->", "<!-- 残留 -->")
    assert rows[3] == local_before
    backups = list((tmp_path / "backups").glob("copy-before-mail-text-backfill-*.db"))
    assert len(backups) == 1

    code, summary = _run(module, monkeypatch, capsys, db_path, "--apply")
    assert code == 0
    assert summary == {"scanned": 1, "updated": 0, "skipped": 1}
    assert _rows(db_path) == rows
    assert len(list((tmp_path / "backups").glob("*.db"))) == 1
