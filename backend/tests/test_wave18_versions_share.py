# SPDX-License-Identifier: Apache-2.0
"""W18 版本恢复与分享包回归：pre_restore 来源、覆盖前备份、原子提交、去重与标题脱敏。"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

import pytest
from app.models.resume import ResumeRecord
from app.models.versions import (
    VERSION_SOURCE_ASSISTANT,
    VERSION_SOURCE_PRE_RESTORE,
    ResumeVersion,
)
from app.services.assistant_tools import document_support
from app.services.resume.document_versions import layout_snapshot, params_sha256, restore_version
from app.services.share_package import _HTML_FILE, _MANIFEST_FILE, _SNAPSHOT_FILE
from sqlalchemy.orm import Session


def _make_resume(
    client,
    *,
    name: str = "林测试",
    phone: str = "13800001234",
    email: str = "lin@example.com",
    summary: str = "版本A",
) -> int:
    response = client.post(
        "/api/resumes/manual",
        json={
            "title": "W18 版本简历",
            "content": {
                "name": name,
                "phone": phone,
                "email": email,
                "summary": summary,
                "experience": [
                    {
                        "company": "星辰科技有限公司",
                        "role": "后端工程师",
                        "description": ["负责检索"],
                    }
                ],
            },
        },
    )
    assert response.status_code in (200, 201), response.text
    return int(response.json()["id"])


def _revision(client, resume_id: int) -> int:
    return int(client.get(f"/api/resumes/{resume_id}").json()["revision"])


def _set_content(db_session: Session, rid: int, content: dict) -> None:
    db_session.expire_all()
    record = db_session.get(ResumeRecord, rid)
    assert record is not None
    record.content = content
    db_session.commit()


def test_restore_backup_uses_pre_restore_source_and_pre_update_snapshots(
    client, db_session: Session
):
    rid = _make_resume(client, name="王版本", phone="13900000000", email="w@example.com")
    record = db_session.get(ResumeRecord, rid)
    assert record is not None
    record.context_snapshot = {"stage": "target-version-context"}
    record.format_config = {"page_padding": 10}
    db_session.commit()

    created = client.post(f"/api/resumes/{rid}/versions", json={"name": "目标版本"})
    assert created.status_code == 201, created.text
    vid = int(created.json()["id"])

    db_session.expire_all()
    record = db_session.get(ResumeRecord, rid)
    assert record is not None
    record.content = {"name": "王版本", "summary": "版本B（覆盖前正文）"}
    record.format_config = {"page_padding": 22}
    record.context_snapshot = {"stage": "current-before-restore"}
    db_session.commit()
    expected_pre_layout = layout_snapshot(db_session, record)
    expected_pre_params = params_sha256(expected_pre_layout)
    expected_pre_content = json.loads(json.dumps(record.content))

    restored = client.post(
        f"/api/resumes/{rid}/versions/{vid}/restore",
        json={"expected_revision": _revision(client, rid)},
    )
    assert restored.status_code == 200, restored.text
    assert restored.json()["version"]["source"] == "restore"

    db_session.expire_all()
    versions = (
        db_session.query(ResumeVersion)
        .filter(ResumeVersion.resume_id == rid)
        .order_by(ResumeVersion.id.desc())
        .all()
    )
    backups = [item for item in versions if item.name.startswith("恢复前自动备份")]
    assert len(backups) == 1
    backup = backups[0]
    assert backup.source == VERSION_SOURCE_PRE_RESTORE != "assistant"
    assert backup.source == "pre_restore"
    assert backup.content == expected_pre_content
    assert backup.render_context == expected_pre_layout
    assert backup.params_sha256 == expected_pre_params
    assert backup.context_snapshot == {"stage": "current-before-restore"}
    target = db_session.get(ResumeVersion, vid)
    assert target is not None and target.context_snapshot == {"stage": "target-version-context"}
    assert backup.context_snapshot != target.context_snapshot


def test_restore_roundtrip_backup_can_restore_pre_content(client, db_session: Session):
    rid = _make_resume(client, name="周回滚", summary="版本A")
    created = client.post(f"/api/resumes/{rid}/versions", json={"name": "目标版本"})
    assert created.status_code == 201, created.text
    vid = int(created.json()["id"])
    _set_content(db_session, rid, {"name": "周回滚", "summary": "被覆盖前 B"})
    ok = client.post(
        f"/api/resumes/{rid}/versions/{vid}/restore",
        json={"expected_revision": _revision(client, rid)},
    )
    assert ok.status_code == 200, ok.text
    db_session.expire_all()
    backup = (
        db_session.query(ResumeVersion)
        .filter_by(resume_id=rid, source=VERSION_SOURCE_PRE_RESTORE)
        .one()
    )
    back = client.post(
        f"/api/resumes/{rid}/versions/{backup.id}/restore",
        json={"expected_revision": _revision(client, rid)},
    )
    assert back.status_code == 200, back.text
    content = client.get(f"/api/resumes/{rid}").json()["content"]
    assert "被覆盖前 B" in json.dumps(content, ensure_ascii=False)


def test_restore_rolls_back_atomically_when_backup_insert_fails(
    client, db_session: Session, monkeypatch
):
    rid = _make_resume(client, name="孙原子", summary="版本A")
    created = client.post(f"/api/resumes/{rid}/versions", json={"name": "目标版本"})
    assert created.status_code == 201, created.text
    vid = int(created.json()["id"])
    _set_content(db_session, rid, {"name": "孙原子", "summary": "覆盖前正文 B"})
    db_session.expire_all()
    record = db_session.get(ResumeRecord, rid)
    assert record is not None
    before_revision = int(record.revision or 0)
    before_content = json.loads(json.dumps(record.content))
    before_params = layout_snapshot(db_session, record)
    before_count = db_session.query(ResumeVersion).filter_by(resume_id=rid).count()

    original_add = Session.add
    added = {"count": 0}

    def flaky_add(self, instance, *args, **kwargs):
        if isinstance(instance, ResumeVersion):
            added["count"] += 1
            if added["count"] == 2:
                raise RuntimeError("模拟版本记录插入阶段异常")
        return original_add(self, instance, *args, **kwargs)

    monkeypatch.setattr(Session, "add", flaky_add)
    with pytest.raises(RuntimeError, match="模拟版本记录插入阶段异常"):
        restore_version(db_session, record, vid, expected_revision=before_revision)
    monkeypatch.setattr(Session, "add", original_add)

    db_session.expire_all()
    after = db_session.get(ResumeRecord, rid)
    assert after is not None
    assert int(after.revision or 0) == before_revision
    assert after.content == before_content
    assert layout_snapshot(db_session, after) == before_params
    assert db_session.query(ResumeVersion).filter_by(resume_id=rid).count() == before_count


def test_restore_backup_does_not_displace_batch_task_undo_point(client, db_session: Session):
    rid = _make_resume(client, name="赵撤销")
    record = db_session.get(ResumeRecord, rid)
    assert record is not None
    undo = document_support.create_undo_version(db_session, record, "助手批量改写（后台任务）")
    db_session.commit()
    undo_id = undo.id
    assert undo.source == VERSION_SOURCE_ASSISTANT

    created = client.post(f"/api/resumes/{rid}/versions", json={"name": "恢复目标"})
    assert created.status_code == 201, created.text
    vid = int(created.json()["id"])
    _set_content(db_session, rid, {"name": "赵撤销", "summary": "恢复前改动后的正文 B"})
    restored = client.post(
        f"/api/resumes/{rid}/versions/{vid}/restore",
        json={"expected_revision": _revision(client, rid)},
    )
    assert restored.status_code == 200, restored.text

    db_session.expire_all()
    latest_undo = (
        db_session.query(ResumeVersion)
        .filter(
            ResumeVersion.resume_id == rid,
            ResumeVersion.source == VERSION_SOURCE_ASSISTANT,
        )
        .order_by(ResumeVersion.id.desc())
        .first()
    )
    assert latest_undo is not None and latest_undo.id == undo_id
    pre_restore = db_session.query(ResumeVersion).filter_by(
        resume_id=rid, source=VERSION_SOURCE_PRE_RESTORE
    )
    assert pre_restore.count() == 1


def test_restore_backup_dedup_compares_params_hash_too(client, db_session: Session):
    rid = _make_resume(client, name="钱版式", summary="同一正文")
    created = client.post(f"/api/resumes/{rid}/versions", json={"name": "同一正文版"})
    assert created.status_code == 201, created.text

    db_session.expire_all()
    record = db_session.get(ResumeRecord, rid)
    assert record is not None
    record.format_config = {"page_padding": 30, "section_gap": 1.2}
    db_session.commit()
    expected_layout = layout_snapshot(db_session, record)
    expected_params = params_sha256(expected_layout)

    restored = client.post(
        f"/api/resumes/{rid}/versions/{created.json()['id']}/restore",
        json={"expected_revision": _revision(client, rid)},
    )
    assert restored.status_code == 200, restored.text
    db_session.expire_all()
    backups = (
        db_session.query(ResumeVersion)
        .filter_by(resume_id=rid, source=VERSION_SOURCE_PRE_RESTORE)
        .all()
    )
    assert len(backups) == 1, "正文未变但版式参数变了也必须建恢复前备份"
    assert backups[0].params_sha256 == expected_params
    assert backups[0].render_context == expected_layout


def _text_members(body: dict) -> dict[str, str]:
    texts: dict[str, str] = {}
    for item in body["files"]:
        path = Path(item["path"])
        assert "林测试" not in path.name
        raw = path.read_bytes()
        assert hashlib.sha256(raw).hexdigest() == item["sha256"]
        if path.suffix.lower() in {".json", ".md", ".html", ".txt"}:
            texts[item["name"]] = raw.decode("utf-8")
    return texts


def test_share_package_mask_name_title_is_neutral_everywhere_and_hashes_match(client):
    rid = _make_resume(client, name="林测试")
    response = client.post("/api/share-packages", json={"resume_id": rid, "permission": "comment"})
    assert response.status_code == 201, response.text
    body = response.json()
    assert "林测试" not in body["title"]
    assert "星辰科技" not in body["title"]
    assert body["redaction_config"]["mask_name"] is True
    texts = _text_members(body)
    for name in (_HTML_FILE, _SNAPSHOT_FILE, _MANIFEST_FILE, "comments.md"):
        assert name in texts, texts.keys()
    for name, content in texts.items():
        assert "林测试" not in content, f"{name} 泄漏真实姓名"
        assert "13800001234" not in content and "lin@example.com" not in content
    manifest = json.loads(texts[_MANIFEST_FILE])
    assert manifest["title"] == body["title"]
    assert "林测试" not in manifest["title"]
    snapshot = json.loads(texts[_SNAPSHOT_FILE])
    assert "***" in json.dumps(snapshot, ensure_ascii=False)
    assert "林测试" not in json.dumps(snapshot, ensure_ascii=False)
    assert "comments.md" not in body["title"]


def test_share_package_mask_name_false_keeps_original_title_behavior(client):
    rid = _make_resume(client, name="林测试")
    response = client.post(
        "/api/share-packages",
        json={
            "resume_id": rid,
            "permission": "read_only",
            "redact_options": {
                "mask_name": False,
                "mask_company": False,
                "mask_phone": True,
                "mask_email": True,
            },
        },
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["title"].startswith("林测试-分享包-")
    texts = _text_members(body)
    assert "林测试" in texts[_HTML_FILE]
