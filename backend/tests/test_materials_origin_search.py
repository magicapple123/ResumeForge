# SPDX-License-Identifier: Apache-2.0
"""工作流 I（#42/#43/#44）后端行为测试。

覆盖：
- #42 附件溯源 origin 随新建/详情往返；来源有新版报 stale、可更新为最新版；
  外部简历收进资料箱带 origin 快照；来源删除降级为 missing。
- #43 副本引用计数 refs：被资料引用的副本 refs=1；来源类型常量 ↔ 前端标签 key 守卫。
- #44 搜索覆盖附件正文；排序三档；列表摘要带首件 file_id / origin。
"""

from __future__ import annotations

import re
from pathlib import Path

from app.models.external_resume import ExternalResume
from app.services.user_files import USER_FILE_SOURCE_TYPES

FRONTEND_PANEL = (
    Path(__file__).resolve().parents[2] / "frontend/src/features/materials/UserFilesPanel.tsx"
)

UNIQUE_MARKER = "platypus-marker-9f3a"


def _create_material(client, *, title: str, files: list[dict] | None = None, **extra):
    payload = {"title": title, "files": files or [], **extra}
    response = client.post("/api/materials", json=payload)
    assert response.status_code == 201, response.text
    return response.json()


def _upload_text_attachment(client, name: str, text: str):
    response = client.post(
        "/api/materials/attachments",
        files={"file": (name, text.encode("utf-8"), "text/plain")},
    )
    assert response.status_code == 200, response.text
    return response.json()


# ===== #44：搜索覆盖附件正文 =====


def test_keyword_matches_attachment_text(client):
    attachment = _upload_text_attachment(client, "笔记.txt", f"另一行 {UNIQUE_MARKER} 正文")
    _create_material(
        client,
        title="附件搜索样本",
        files=[
            {
                "name": attachment["name"],
                "mime_type": attachment["mime_type"],
                "size_bytes": attachment["size_bytes"],
                "text": attachment["text"],
                "data_url": attachment["data_url"],
                "file_id": attachment["file_id"],
            }
        ],
    )

    body = client.get("/api/materials/page", params={"keyword": UNIQUE_MARKER}).json()
    assert body["total"] == 1
    assert body["items"][0]["title"] == "附件搜索样本"


def test_keyword_without_marker_finds_nothing(client):
    _create_material(client, title="不相干的一条", content="没有标记词")
    body = client.get("/api/materials/page", params={"keyword": UNIQUE_MARKER}).json()
    assert body["total"] == 0


# ===== #44：排序三档 =====


def test_sort_title_orders_alphabetically(client):
    _create_material(client, title="Beta 材料")
    _create_material(client, title="Alpha 材料")
    _create_material(client, title="Gamma 材料")

    body = client.get("/api/materials/page", params={"sort": "title"}).json()
    titles = [item["title"] for item in body["items"]]
    assert titles == sorted(titles)
    assert titles[0] == "Alpha 材料"


def test_sort_created_and_updated_accept_known_keys(client):
    created = _create_material(client, title="排序档位 A")
    updated = _create_material(client, title="排序档位 B")
    for sort_key in ("updated", "created", "title"):
        body = client.get("/api/materials/page", params={"sort": sort_key}).json()
        assert body["total"] >= 2
    # 未知档位回落默认（最近更新），不报错。
    body = client.get("/api/materials/page", params={"sort": "bogus"}).json()
    assert {item["id"] for item in body["items"]} >= {created["id"], updated["id"]}


# ===== #44：摘要带首件 file_id / origin =====


def test_summary_file_carries_file_id_and_origin(client):
    attachment = _upload_text_attachment(client, "证书.txt", "摘要字段样本")
    created = _create_material(
        client,
        title="摘要字段样本",
        files=[
            {
                "name": attachment["name"],
                "mime_type": attachment["mime_type"],
                "size_bytes": attachment["size_bytes"],
                "text": attachment["text"],
                "data_url": attachment["data_url"],
                "file_id": attachment["file_id"],
                "origin": {
                    "kind": "external_resume",
                    "id": 1,
                    "file_id": attachment["file_id"],
                    "saved_at": "2026-11-27T00:00:00",
                },
            }
        ],
    )
    body = client.get("/api/materials/page").json()
    row = next(item for item in body["items"] if item["id"] == created["id"])
    summary_file = row["files"][0]
    assert summary_file["file_id"] == attachment["file_id"]
    assert summary_file["origin"]["kind"] == "external_resume"
    # 摘要不带提取文字与 data_url（RF-25 口径不变）。
    assert "text" not in summary_file
    assert "data_url" not in summary_file


# ===== #42：origin 溯源 =====


def _upload_external_resume(client, content: str = "外部简历正文内容"):
    response = client.post(
        "/api/external-resumes",
        files={"file": ("resume.txt", content.encode("utf-8"), "text/plain")},
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_from_external_resume_attaches_origin(client):
    resume = _upload_external_resume(client)
    created = client.post(
        "/api/materials/from-external-resume",
        json={"external_resume_id": resume["id"]},
    )
    assert created.status_code == 201, created.text
    material = created.json()
    file_entry = material["files"][0]
    assert file_entry["file_id"] == resume["file_id"]
    assert file_entry["origin"]["kind"] == "external_resume"
    assert file_entry["origin"]["id"] == resume["id"]
    assert file_entry["origin"]["file_id"] == resume["file_id"]


def test_detail_reports_stale_when_source_has_newer_version(client, db_session):
    resume = _upload_external_resume(client)
    created = client.post(
        "/api/materials/from-external-resume",
        json={"external_resume_id": resume["id"]},
    ).json()

    # 模拟来源出了新版本：直接把外部简历行的 file_id 换成另一份副本（测试内构造）。
    other = _upload_text_attachment(client, "新版本.txt", "新版本正文")
    row = db_session.get(ExternalResume, resume["id"])
    row.file_id = other["file_id"]
    db_session.commit()

    detail = client.get(f"/api/materials/{created['id']}").json()
    state = detail["files"][0]["origin_state"]
    assert state["state"] == "stale"
    assert state["latest_file_id"] == other["file_id"]

    refreshed = client.post(f"/api/materials/{created['id']}/files/0/refresh-origin")
    assert refreshed.status_code == 200, refreshed.text
    assert refreshed.json()["updated"] is True

    detail = client.get(f"/api/materials/{created['id']}").json()
    assert detail["files"][0]["file_id"] == other["file_id"]
    assert detail["files"][0]["origin_state"]["state"] == "current"


def test_detail_reports_missing_when_source_deleted(client, db_session):
    resume = _upload_external_resume(client)
    created = client.post(
        "/api/materials/from-external-resume",
        json={"external_resume_id": resume["id"]},
    ).json()

    row = db_session.get(ExternalResume, resume["id"])
    db_session.delete(row)
    db_session.commit()

    detail = client.get(f"/api/materials/{created['id']}").json()
    assert detail["files"][0]["origin_state"]["state"] == "missing"


def test_from_external_unknown_resume_returns_404(client):
    response = client.post(
        "/api/materials/from-external-resume",
        json={"external_resume_id": 999_999},
    )
    assert response.status_code == 404


# ===== #43：引用计数 refs =====


def test_file_copy_refs_count_material_references(client):
    attachment = _upload_text_attachment(client, "被引用.txt", "引用计数样本")
    _create_material(
        client,
        title="引用计数样本",
        files=[
            {
                "name": attachment["name"],
                "mime_type": attachment["mime_type"],
                "size_bytes": attachment["size_bytes"],
                "text": attachment["text"],
                "data_url": attachment["data_url"],
                "file_id": attachment["file_id"],
            }
        ],
    )

    files = client.get("/api/user-files", params={"source_type": "material"}).json()
    row = next(item for item in files["items"] if item["id"] == attachment["file_id"])
    assert row["refs"] == 1


# ===== #43：来源类型常量 ↔ 前端标签 key 守卫 =====


def test_source_types_mirror_frontend_label_keys():
    """后端 USER_FILE_SOURCE_TYPES 与前端 SOURCE_LABEL_KEYS 必须双向一致。

    新增来源类型只在后端登记、前端漏了标签，界面会回退成裸协议值；反过来前端多一个
    前端多一个 key、后端没产出，就是死标签。守卫把两侧钉成同一份清单。
    """
    source = FRONTEND_PANEL.read_text(encoding="utf-8")
    block = re.search(r"SOURCE_LABEL_KEYS[^=]*=\s*\{(.*?)\}", source, re.S)
    assert block is not None, "前端没有 SOURCE_LABEL_KEYS"
    frontend_keys = set(re.findall(r"^\s*([a-z_]+):", block.group(1), re.M))
    backend_types = set(USER_FILE_SOURCE_TYPES)
    assert frontend_keys == backend_types, (
        f"前端多出: {sorted(frontend_keys - backend_types)}; "
        f"后端多出: {sorted(backend_types - frontend_keys)}"
    )
