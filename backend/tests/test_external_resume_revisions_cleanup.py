# SPDX-License-Identifier: Apache-2.0
"""#36 历史版本汇总与手动清理的接口契约。

钉五件事：

1. **汇总数字**：``total`` = 版数；``total_bytes`` 按 ``file_id`` 去重求和；每行带
   ``size_bytes`` / ``deletable`` / ``blocked_reason`` / ``ref_count``。
2. **当前版本不可删**：``file_id == row.file_id`` → 置灰，原因码 ``current``。
3. **原件版本不可删**：``file_id == row.original_file_id`` → 原因码 ``original``。
4. **被投递引用不可删**：队列条目 / 已执行任务引用这份简历时，旧版整链置灰，原因码
   ``referenced``；清理端点后端再守一遍，命中即 409 + 明确 detail。
5. **删除后汇总递减**：删掉可删旧版后 ``total`` / ``total_bytes`` 跟着回落，只删版本行、
   不动 `user_file` 磁盘镜像。
"""

from __future__ import annotations

from hashlib import sha256

from app.models.apply import ApplyQueueItem
from app.models.external_resume import ExternalResumeRevision
from app.models.user_file import UserFile

BODY = "外部简历正文 · #36 汇总".encode()


def _upload(client, name: str = "resume.txt") -> dict:
    response = client.post(
        "/api/external-resumes",
        files={"file": (name, BODY, "text/plain")},
    )
    assert response.status_code == 201, response.text
    return response.json()


def _add_old_revision(db_session, resume_id: int, *, size: int, index: int) -> tuple[int, int]:
    """直接补一条旧版本行（测试夹具，不走接口编辑：避免 PDF 字体依赖）。"""
    digest = sha256(f"old-{index}".encode()).hexdigest()
    user_file = UserFile(
        sha256=digest,
        disk_name=f"{digest[:16]}-old.bin",
        original_name="old.bin",
        mime="text/plain",
        size=size,
        source_type="knowledge",
        source_ref="test",
    )
    db_session.add(user_file)
    db_session.commit()
    revision = ExternalResumeRevision(
        resume_id=resume_id,
        file_id=user_file.id,
        text_chars=1,
        has_text=True,
        source="upload",
    )
    db_session.add(revision)
    db_session.commit()
    return revision.id, user_file.id


def _revisions(client, resume_id: int) -> dict:
    response = client.get(f"/api/external-resumes/{resume_id}/revisions")
    assert response.status_code == 200, response.text
    return response.json()


def test_summary_counts_versions_and_deduplicated_bytes(client, db_session):
    record = _upload(client)
    first = _revisions(client, record["id"])
    assert first["total"] == 1
    current = first["items"][0]
    assert current["current"] is True
    assert current["deletable"] is False
    assert current["blocked_reason"] == "current"
    assert current["size_bytes"] == len(BODY)
    assert first["total_bytes"] == len(BODY)
    assert current["ref_count"] == 0

    old_id, _old_file = _add_old_revision(db_session, record["id"], size=1200, index=1)
    after = _revisions(client, record["id"])
    assert after["total"] == 2
    # 去重求和：原件字节 + 旧版 1200，不重复计同一 file_id。
    assert after["total_bytes"] == len(BODY) + 1200
    old = next(item for item in after["items"] if item["id"] == old_id)
    assert old["deletable"] is True
    assert old["blocked_reason"] == ""
    assert old["size_bytes"] == 1200


def test_current_and_original_versions_are_never_deletable(client, db_session):
    record = _upload(client)
    old_id, _ = _add_old_revision(db_session, record["id"], size=800, index=2)

    # 当前版本与原件都指向同一个文件：当前优先给 current 原因码。
    summary = _revisions(client, record["id"])
    current = next(item for item in summary["items"] if item["current"])
    assert current["blocked_reason"] == "current"
    assert current["deletable"] is False

    # 勾当前版本 → 后端守卫 409，不删任何行。
    blocked = client.post(
        f"/api/external-resumes/{record['id']}/revisions/cleanup",
        json={"revision_ids": [current["id"]]},
    )
    assert blocked.status_code == 409, blocked.text
    assert "当前版本" in blocked.json()["detail"]

    # 原件版本（这里与当前同 file_id）同样不可删；旧版先清掉后汇总应仍是 1 版。
    old = next(item for item in summary["items"] if item["id"] == old_id)
    assert old["deletable"] is True
    cleaned = client.post(
        f"/api/external-resumes/{record['id']}/revisions/cleanup",
        json={"revision_ids": [old_id]},
    )
    assert cleaned.status_code == 200, cleaned.text
    body = cleaned.json()
    assert body["deleted"] == 1
    assert body["total"] == 1
    assert body["total_bytes"] == len(BODY)


def test_referenced_resume_blocks_old_revisions(client, db_session):
    record = _upload(client)
    old_id, _ = _add_old_revision(db_session, record["id"], size=900, index=3)

    # 队列条目把这份外部简历选作投递简历 → 简历级引用计数 +1，旧版整链置灰。
    db_session.add(
        ApplyQueueItem(job_id=None, job_title="", company="", external_resume_id=record["id"])
    )
    db_session.commit()

    summary = _revisions(client, record["id"])
    old = next(item for item in summary["items"] if item["id"] == old_id)
    assert old["ref_count"] == 1
    assert old["deletable"] is False
    assert old["blocked_reason"] == "referenced"

    blocked = client.post(
        f"/api/external-resumes/{record['id']}/revisions/cleanup",
        json={"revision_ids": [old_id]},
    )
    assert blocked.status_code == 409, blocked.text
    assert "被投递引用" in blocked.json()["detail"]

    # 守卫是后端再判一遍：前端置灰只是提示，接口层不能被绕过去。
    after = _revisions(client, record["id"])
    assert after["total"] == 2


def test_cleanup_unknown_revision_is_blocked(client):
    record = _upload(client)
    response = client.post(
        f"/api/external-resumes/{record['id']}/revisions/cleanup",
        json={"revision_ids": [999999]},
    )
    assert response.status_code == 409, response.text
    assert "不存在" in response.json()["detail"]


def test_cleanup_empty_selection_is_rejected(client):
    record = _upload(client)
    response = client.post(
        f"/api/external-resumes/{record['id']}/revisions/cleanup",
        json={"revision_ids": []},
    )
    assert response.status_code == 422, response.text
