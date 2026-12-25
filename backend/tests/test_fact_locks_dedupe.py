# SPDX-License-Identifier: Apache-2.0
"""ISSUE-009 P1-8：事实锁按「目标位置」去重（旧手选类型锁 + 新省略 kind 只留一条）。"""

from __future__ import annotations

import json

from app.models.provenance import ResumeFactLock
from app.schemas.setting import LLMConfig
from tests.document_test_support import entries_of
from tests.test_fact_locks import _content, _create_resume, _resume_record

_LOCKS_URL = "/api/provenance/resumes/{resume_id}/fact-locks"


def _post_lock(client, resume_id: int, **body) -> dict:
    response = client.post(_LOCKS_URL.format(resume_id=resume_id), json=body)
    assert response.status_code == 201, response.text
    return response.json()


def _locks(client, resume_id: int) -> list[dict]:
    return client.get(_LOCKS_URL.format(resume_id=resume_id)).json()["locks"]


def _text_item_path(content: dict, section: str, entry_index: int = 0) -> tuple[str, str]:
    entry = entries_of(content, section)[entry_index]
    item = next(item for item in entry["items"] if item.get("kind") == "text")
    return f"{section}.{entry['id']}.{item['id']}", item["text"]


def test_omitting_kind_reuses_legacy_typed_lock_and_unlocks_cleanly(client, monkeypatch):
    resume_id = _create_resume(client)
    content = _resume_record(client, resume_id)["content"]
    summary_path, summary_text = _text_item_path(content, "summary")
    # 旧版界面：同一句手选 kind="time" 建锁；新版状态行：同句省略 kind（后端按路径推断）。
    first = _post_lock(client, resume_id, kind="time", path=summary_path, label="旧手选类型锁")
    second = _post_lock(client, resume_id, path=summary_path, label=summary_text[:16])

    assert second["id"] == first["id"], "同位置重复锁定必须复用原锁而不是插第二条"
    locks = _locks(client, resume_id)
    assert [lock["id"] for lock in locks] == [first["id"]]
    assert locks[0]["kind"] == second["kind"] == "number"
    assert locks[0]["label"] == summary_text[:16]
    assert locks[0]["locked_value"] == summary_text

    # 点一次解除即完全解锁：DB 归零。
    deleted = client.delete(f"{_LOCKS_URL.format(resume_id=resume_id)}/{second['id']}")
    assert deleted.status_code == 204, deleted.text
    assert _locks(client, resume_id) == []

    # 解锁后 AI 改写同句不再 409。
    before = _resume_record(client, resume_id)
    payload = {
        "summary": "改写后的总结",
        "experience": [
            {
                "company": "示例科技有限公司",
                "role": "后端实习生",
                "description": ["负责合成数据接口"],
            }
        ],
    }

    class _Provider:
        async def chat(self, messages, *, thinking: bool = True):
            return json.dumps(payload, ensure_ascii=False)

    provider = _Provider()
    monkeypatch.setattr(
        "app.api.resumes.get_llm_config",
        lambda db: LLMConfig(
            base_url="https://synthetic.invalid/v1", api_key="", model="synthetic-model"
        ),
    )
    monkeypatch.setattr("app.api.resumes.create_provider", lambda config: provider)
    revised = client.post(
        f"/api/resumes/{resume_id}/revise",
        json={"instructions": "改写总结", "base_revision": before["revision"]},
    )
    assert revised.status_code == 200, revised.text


def test_distinct_points_under_same_section_keep_separate_locks(client):
    content = _content()
    content["experience"].append(
        {
            "id": "expobj0002",
            "company": "另一家示例公司",
            "role": "数据实习生",
            "description": ["整理评测样本"],
        }
    )
    resume_id = _create_resume(client, content)
    doc = _resume_record(client, resume_id)["content"]
    first_path, _ = _text_item_path(doc, "experience", 0)
    second_path, _ = _text_item_path(doc, "experience", 1)

    first = _post_lock(client, resume_id, path=first_path, label="第一条")
    second = _post_lock(client, resume_id, path=second_path, label="第二条")

    assert first["id"] != second["id"]
    assert first["point_id"] != second["point_id"]
    assert len(_locks(client, resume_id)) == 2


def test_create_cleans_historical_duplicate_rows_at_same_position(client, db_session):
    resume_id = _create_resume(client)
    content = _resume_record(client, resume_id)["content"]
    summary_path, _ = _text_item_path(content, "summary")
    first = _post_lock(client, resume_id, kind="time", path=summary_path, label="第一条")
    # 模拟旧版按 lock_kind 去重留下的同位置重复行（不同 kind 的第二条）。
    row = db_session.get(ResumeFactLock, first["id"])
    duplicate = ResumeFactLock(
        resume_id=row.resume_id,
        object_id=row.object_id,
        point_id=row.point_id,
        path=row.path,
        relative_path=row.relative_path,
        field=row.field,
        lock_kind="number",
        locked_value=row.locked_value,
        label="历史重复行",
    )
    db_session.add(duplicate)
    db_session.commit()

    again = _post_lock(client, resume_id, path=summary_path, label="重新锁")
    assert again["id"] == first["id"]
    locks = _locks(client, resume_id)
    assert [lock["id"] for lock in locks] == [first["id"]]
    assert locks[0]["kind"] == "number"
    assert locks[0]["label"] == "重新锁"
