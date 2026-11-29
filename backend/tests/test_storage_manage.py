# SPDX-License-Identifier: Apache-2.0
"""#19 存储管理：breakdown 细分清单、批量移入清理区、清空回收区、浏览器缓存清理。

四条必须守住的性质：
1. **路径红线**：只接受白名单根下的相对路径，拒绝 ``..`` / 绝对路径 / 软链逃逸，非法 400；
2. **绝不硬删**：删除端点只移动到 ``.cleanup-trash/<时间戳>/``；
3. **不碰在用数据**：datasets、附件、数据库、浏览器登录态不在删除白名单；
4. **浏览器运行中先挡**：缓存被占用时回 409「请先关闭浏览器」。

所有用例固定指向 ``tmp_path``，绝不读写真实 ``backend/data``。
"""

from __future__ import annotations

import os
from pathlib import Path

import pytest
from app.services import cleanup, cleanup_paths, storage_breakdown, storage_stats


@pytest.fixture(autouse=True)
def isolated_root(tmp_path, monkeypatch):
    """每个用例一个干净根：统计根与清理根都指到临时目录，并断言补丁生效。

    统计 / 分项 / 清理路径三处各有一个 ``_data_root``（避免模块循环导入），补丁要
    逐个打，否则移入清理区与细分清单会落到真实数据目录。
    """
    monkeypatch.setattr(cleanup, "DATA_DIR", str(tmp_path))
    monkeypatch.setattr(storage_stats, "_data_root", lambda: tmp_path)
    monkeypatch.setattr(storage_breakdown, "_data_root", lambda: tmp_path)
    monkeypatch.setattr(cleanup_paths, "_data_root", lambda: tmp_path)
    assert cleanup._data_root() == tmp_path
    return tmp_path


def _write(root: Path, relative: str, size: int = 10) -> Path:
    path = root / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"x" * size)
    return path


# ---------------------------------------------------------------------------
# breakdown 细分清单


def test_breakdown_backups_list_files_with_deletable_flag(isolated_root):
    _write(isolated_root, "backups/manual.db", 12)
    _write(isolated_root, "auto-backups/main/snap.db", 20)

    backups = storage_stats.storage_breakdown("backups")
    assert backups["category"] == "backups"
    assert [item["name"] for item in backups["items"]] == ["manual.db"]
    entry = backups["items"][0]
    assert entry["path"] == "backups/manual.db"
    assert entry["size"] == 12
    assert entry["deletable"] is True

    autos = storage_stats.storage_breakdown("auto-backups")
    assert [item["path"] for item in autos["items"]] == ["auto-backups/main/snap.db"]


def test_breakdown_browser_profile_splits_cache_from_login_data(isolated_root):
    # apply：browser-profile/chrome/Default/<cache>；缓存可清，其余内容合并为只读汇总。
    chrome = isolated_root / "browser-profile" / "chrome"
    for cache in storage_stats.BROWSER_CACHE_DIRS:
        _write(chrome, f"Default/{cache}/data.bin", 30)
    _write(chrome, "Default/Login Data", 50)

    items = storage_stats.storage_breakdown("apply-browser")["items"]
    by_name = {item["name"]: item for item in items}
    for cache in storage_stats.BROWSER_CACHE_DIRS:
        row = by_name[f"chrome · {cache}"]
        assert row["deletable"] is True
        assert row["note"] == "cache"
        assert row["path"] == f"browser-profile/chrome/Default/{cache}"
    summary = by_name["chrome · 登录数据"]
    assert summary["deletable"] is False
    assert summary["note"] == "profile"


def test_breakdown_webform_uses_default_layout(isolated_root):
    profile = isolated_root / "webform-browser-profile"
    for cache in storage_stats.BROWSER_CACHE_DIRS:
        _write(profile, f"Default/{cache}/data.bin", 20)

    items = storage_stats.storage_breakdown("webform-browser")["items"]
    caches = [item for item in items if item["note"] == "cache"]
    assert {item["path"] for item in caches} == {
        f"webform-browser-profile/Default/{cache}" for cache in storage_stats.BROWSER_CACHE_DIRS
    }


def test_breakdown_datasets_are_read_only(isolated_root):
    _write(isolated_root, "datasets/main.db", 44)
    _write(isolated_root, "datasets/main.json", 8)

    items = storage_stats.storage_breakdown("datasets")["items"]
    assert items and all(item["deletable"] is False for item in items)
    assert {item["name"] for item in items} == {"main.db", "main.json"}


def test_breakdown_unclassified_lists_largest_entries_read_only(isolated_root):
    _write(isolated_root, "stray.bin", 90)
    _write(isolated_root, "backups/keep.db", 5)

    items = storage_stats.storage_breakdown("unclassified")["items"]
    assert [item["name"] for item in items] == ["stray.bin"]
    assert all(item["deletable"] is False for item in items)


def test_breakdown_rejects_unknown_category():
    with pytest.raises(ValueError, match="未知的存储分类"):
        storage_stats.storage_breakdown("bogus")


# ---------------------------------------------------------------------------
# delete：路径校验 + 移入清理区


def test_delete_rejects_parent_traversal(isolated_root, client):
    response = client.post("/api/stats/storage/delete", json={"paths": ["../etc/passwd"]})
    assert response.status_code == 400
    assert "上级目录" in response.json()["detail"]


def test_delete_rejects_absolute_path(isolated_root, client):
    for raw in ("/etc/passwd", "C:/Windows/system.ini", "~/secret"):
        response = client.post("/api/stats/storage/delete", json={"paths": [raw]})
        assert response.status_code == 400, raw


def test_delete_rejects_paths_outside_whitelist(isolated_root, client):
    # 数据集与附件目录永远不在删除白名单内。
    for raw in ("datasets/main.db", "user_files/attachment.pdf", "resume_forge.db"):
        response = client.post("/api/stats/storage/delete", json={"paths": [raw]})
        assert response.status_code == 400, raw


def test_delete_rejects_browser_profile_non_cache(isolated_root, client):
    response = client.post(
        "/api/stats/storage/delete", json={"paths": ["browser-profile/Login Data"]}
    )
    assert response.status_code == 400


def test_delete_allows_default_layout_browser_cache(isolated_root, client):
    _write(isolated_root, "browser-profile/chrome/Default/Cache/data.bin", 12)

    response = client.post(
        "/api/stats/storage/delete",
        json={"paths": ["browser-profile/chrome/Default/Cache"]},
    )

    assert response.status_code == 200
    assert response.json()["moved"] == ["browser-profile/chrome/Default/Cache"]


def test_delete_moves_files_into_dated_trash(isolated_root):
    source = _write(isolated_root, "backups/old.db", 16)

    result = cleanup.delete_paths(["backups/old.db"])

    assert result["moved"] == ["backups/old.db"]
    assert result["failed"] == []
    assert not source.exists()
    moved = list((isolated_root / cleanup.TRASH_DIRNAME).rglob("old.db"))
    assert len(moved) == 1 and moved[0].stat().st_size == 16


def test_delete_moves_valid_one_and_reports_bad_one(isolated_root, client):
    keep = _write(isolated_root, "backups/keep.db", 10)
    response = client.post(
        "/api/stats/storage/delete",
        json={"paths": ["backups/keep.db", "../escape"]},
    )
    # 任一非法整体 400：不能半校验半移动。
    assert response.status_code == 400
    assert keep.exists()


def test_delete_symlink_escape_is_rejected(isolated_root):
    outside = isolated_root / "outside"
    outside.mkdir()
    (outside / "secret.txt").write_text("secret")
    link = isolated_root / "backups" / "evil-link"
    try:
        os.symlink(outside, link, target_is_directory=True)
    except (OSError, NotImplementedError):
        pytest.skip("当前环境不允许创建符号链接")

    with pytest.raises(ValueError, match="不在数据目录内|可清理范围"):
        cleanup.delete_paths(["backups/evil-link"])
    assert (outside / "secret.txt").exists()


# ---------------------------------------------------------------------------
# purge-trash / 缓存失效 / 浏览器缓存


def test_purge_trash_clears_the_trash_directory(isolated_root):
    _write(isolated_root, f"{cleanup.TRASH_DIRNAME}/20260101-000000/backups/old.db", 20)

    result = cleanup.purge_trash()

    assert result["removed"] >= 1
    trash = isolated_root / cleanup.TRASH_DIRNAME
    assert not any(trash.rglob("*"))


def test_delete_invalidates_storage_cache(isolated_root):
    _write(isolated_root, "backups/old.db", 10)
    storage_stats.storage_overview()
    assert storage_stats._CACHE, "前置条件：统计结果已进缓存"

    cleanup.delete_paths(["backups/old.db"])

    assert storage_stats._CACHE == {}, "删除后必须清掉统计缓存，否则界面停在旧数字"


def test_browser_cache_returns_409_when_running(isolated_root, monkeypatch, client):
    monkeypatch.setattr(cleanup, "_browser_running", lambda kind, db: True)

    response = client.post("/api/stats/storage/browser-cache", json={"kind": "apply"})
    assert response.status_code == 409
    assert "请先关闭浏览器" in response.json()["detail"]


def test_browser_cache_rejects_unknown_kind(isolated_root, client):
    response = client.post("/api/stats/storage/browser-cache", json={"kind": "bogus"})
    assert response.status_code == 400


def test_browser_cache_clears_four_cache_dirs_only(isolated_root, monkeypatch):
    monkeypatch.setattr(cleanup, "_browser_running", lambda kind, db: False)
    profile = isolated_root / "webform-browser-profile"
    for cache in storage_stats.BROWSER_CACHE_DIRS:
        _write(profile, f"{cache}/data.bin", 30)
    _write(profile, "Login Data", 50)

    result = cleanup.clear_browser_cache("webform")

    assert set(result["cleared"]) == set(storage_stats.BROWSER_CACHE_DIRS)
    for cache in storage_stats.BROWSER_CACHE_DIRS:
        assert not (profile / cache).exists()
    # 登录态原样保留。
    assert (profile / "Login Data").exists()


def test_browser_running_uses_real_manager_modules(monkeypatch):
    """#19 回归：`_browser_running` 必须能导入真实的两个浏览器管理器。

    2026-11-29 实机：写成 `from ..apply` / `from ..webform`（解析到不存在的
    `app.apply` / `app.webform`），异常被 catch 吞掉后永远返回 False——浏览器在
    运行时也照样删缓存，409 验不出来。这里直接钉住"真实模块可被 patch"。
    """

    class _Running:
        def is_running(self) -> bool:
            return True

    monkeypatch.setattr("app.services.webform.browser.get_browser_manager", lambda db: _Running())
    monkeypatch.setattr(
        "app.services.apply._site_browser.get_browser_manager", lambda db: _Running()
    )

    assert cleanup._browser_running("webform", object()) is True
    assert cleanup._browser_running("apply", object()) is True
