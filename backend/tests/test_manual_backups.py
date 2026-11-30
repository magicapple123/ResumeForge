# SPDX-License-Identifier: Apache-2.0
"""手动备份（backups/）的列表与可恢复删除（RF-25）。

删除的性质必须钉住：**移动到 backups/.trash/，绝不 unlink**；没有自动清理，
"全部删除"这类一键入口也不存在。
"""

import os
import shutil
from pathlib import Path

from app.database import engine

SNAPSHOT_NAME = "resume_forge-20260101-000000-123456.db"


def _assert_same_dir(actual: Path, expected: Path) -> None:
    """断言 ``actual`` 与 ``expected`` 指向**同一个目录**，而不是逐字符相等。

    Windows 在用户目录名超过 8 个字符时会生成 8.3 短名（CI 的
    ``C:\\Users\\runneradmin`` → ``C:\\Users\\RUNNER~1``，磁盘上的临时目录同样有
    ``RESUME~1`` 这类别名）。后端把目录 ``str()`` 出去时可能落到短名形态，于是
    ``Path(...) == expected`` 把同一个目录判成不同——本机用户名短、一直绿，只有 CI 会红。
    ``samefile`` 直接问文件系统"是不是同一个"，短名 / 长名 / 大小写差异都能正确判定，
    语义仍是"必须是这一个目录"，不比相等宽松。
    """
    assert actual.samefile(expected), f"{actual} 与 {expected} 不是同一个目录"


def _make_backups_dir() -> Path:
    backups = Path(engine.url.database).parent / "backups"
    # conftest 只清表不清文件：上一个用例留在 backups/ 里的东西要在这里重置掉。
    shutil.rmtree(backups, ignore_errors=True)
    backups.mkdir(parents=True)
    return backups


def test_manual_backups_list_only_db_files(client):
    backups = _make_backups_dir()
    (backups / SNAPSHOT_NAME).write_bytes(b"x" * 500)
    (backups / "readme.txt").write_text("不是快照")
    (backups / ".trash").mkdir(exist_ok=True)
    (backups / ".trash" / "old.db").write_bytes(b"t")

    listed = client.get("/api/backups/manual")
    assert listed.status_code == 200
    payload = listed.json()
    assert [item["name"] for item in payload["items"]] == [SNAPSHOT_NAME]
    assert payload["items"][0]["size_bytes"] == 500
    assert payload["trashed_count"] == 1
    # GitHub Windows runner 上 pytest 临时目录可能出现 8.3 短路径名，而 API 侧
    # ``Path.resolve()`` 会展开成长路径——用 realpath + normcase 做等价比较。
    assert os.path.normcase(os.path.realpath(payload["directory"])) == os.path.normcase(
        os.path.realpath(str(backups))
    )


def test_trash_manual_backup_moves_file_never_deletes(client):
    backups = _make_backups_dir()
    (backups / SNAPSHOT_NAME).write_bytes(b"x" * 500)

    resp = client.delete(f"/api/backups/manual/{SNAPSHOT_NAME}")
    assert resp.status_code == 200
    assert resp.json()["size_bytes"] == 500
    # 可恢复：内容原样出现在 .trash/，原位置不再有。
    assert (backups / ".trash" / SNAPSHOT_NAME).read_bytes() == b"x" * 500
    assert not (backups / SNAPSHOT_NAME).exists()
    assert client.get("/api/backups/manual").json()["items"] == []


def test_trash_manual_backup_rejects_missing_and_traversal(client):
    _make_backups_dir()
    assert client.delete("/api/backups/manual/missing.db").status_code == 404
    # 路径穿越：斜进别的目录的请求要么路由不匹配、要么被名字校验挡下，一律 404。
    assert client.delete("/api/backups/manual/..%2Fresume_forge.db").status_code == 404
    assert client.delete("/api/backups/manual/.trash%5Cold.db").status_code == 404


def test_trash_manual_backup_same_name_gets_timestamped_copy(client):
    backups = _make_backups_dir()
    trash = backups / ".trash"
    trash.mkdir(exist_ok=True)
    (trash / SNAPSHOT_NAME).write_bytes(b"old")
    (backups / SNAPSHOT_NAME).write_bytes(b"new")

    assert client.delete(f"/api/backups/manual/{SNAPSHOT_NAME}").status_code == 200
    # 已有的 .trash 同名文件不被覆盖：用户上次移除的还找得回来。
    assert (trash / SNAPSHOT_NAME).read_bytes() == b"old"
    assert len(list(trash.iterdir())) == 2


def test_reveal_accepts_only_backups_or_data(client, monkeypatch):
    """只允许打开两个固定目录；请求体里的任意路径必须 400。"""
    backups = _make_backups_dir()
    calls: list[Path] = []
    monkeypatch.setattr("app.api.manual_backups.open_directory", lambda path: calls.append(path))

    resp = client.post("/api/backups/manual/reveal", json={"target": "backups"})
    assert resp.status_code == 200
    _assert_same_dir(Path(resp.json()["directory"]), backups)
    assert len(calls) == 1
    _assert_same_dir(calls[0], backups)

    # 数据目录本身也允许（用户要手动替换 resume_forge.db）。
    data_dir = Path(engine.url.database).parent
    resp = client.post("/api/backups/manual/reveal", json={"target": "data"})
    assert resp.status_code == 200
    _assert_same_dir(Path(resp.json()["directory"]), data_dir)
    _assert_same_dir(calls[-1], data_dir)


def test_reveal_rejects_path_traversal_and_absolute_paths(client, monkeypatch):
    monkeypatch.setattr("app.api.manual_backups.open_directory", lambda path: None)
    for target in ["../", "/etc", "C:\\Windows", "backups/../..", ""]:
        resp = client.post("/api/backups/manual/reveal", json={"target": target})
        assert resp.status_code == 400, target


def test_reveal_creates_empty_backups_directory(client, monkeypatch):
    """从未备份过时按钮也要有反应：空目录先建出来再打开。"""
    backups = Path(engine.url.database).parent / "backups"
    shutil.rmtree(backups, ignore_errors=True)
    calls: list[Path] = []
    monkeypatch.setattr("app.api.manual_backups.open_directory", lambda path: calls.append(path))
    resp = client.post("/api/backups/manual/reveal", json={"target": "backups"})
    assert resp.status_code == 200
    assert backups.is_dir()
    assert len(calls) == 1
    _assert_same_dir(calls[0], backups)
