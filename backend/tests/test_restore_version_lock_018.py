# SPDX-License-Identifier: Apache-2.0
"""ISSUE-018 P0-3 / P0-4：restore_resume_version 乐观锁与 VersionRestoreOut data 契约。

反证目标：
- 若 handler 把 expected_revision=None 透传给 _conditional_update，CAS 反证/并发覆盖测试红；
- 若提案参数快照不锁 expected_revision，「存储参数含锁定 revision」断言红；
- 若 _execute_handler 把 ActionError(conflict) 映射成 422，「ActionError→409」测试红；
- 若 restore 的 data 退回扁平 version_brief，VersionRestoreOut 校验与 as_route 测试红。
"""

from __future__ import annotations

import asyncio
import json

import pytest
from app.database import SessionLocal, get_db
from app.models.assistant import AssistantWriteProposal
from app.runtime import dataset_scope
from app.schemas.versions import VersionRestoreOut
from app.services.actions import as_route, get_action
from app.services.assistant.assistant_tool_exec import run_tool_call
from app.services.assistant_tools.policy import ToolExecutionContext
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import TypeAdapter


def _ctx() -> ToolExecutionContext:
    """W18 QA-6：数据集身份取当前真实 scope（不再硬编码 generation=1）。

    进程内数据集切换/引擎重绑会让 generation 前进；硬编码 1 会让提案绑到旧代次，
    随后 approve 误报 409「数据集已切换，本提案失效」（-n 4 混跑时取决于同 worker
    之前跑过哪些用例而偶发）。
    """
    return ToolExecutionContext(
        dataset_id=dataset_scope.current_dataset_id(),
        dataset_generation=dataset_scope.current_generation(),
        web_search=False,
        fetch_pages=0,
        relaxed=False,
        writable=False,
    )


def _tool_call(args: dict) -> dict:
    return {
        "id": "call_restore_lock",
        "type": "function",
        "function": {"name": "restore_resume_version", "arguments": json.dumps(args)},
    }


def _create_resume_with_two_versions(client, db_session) -> tuple[int, int, dict]:
    content_a = {"name": "张三", "summary": "版本A的个人总结", "education": [], "experience": []}
    created = client.post(
        "/api/resumes/manual", json={"title": "恢复锁测试简历", "content": content_a}
    )
    assert created.status_code == 201, created.text
    rid = created.json()["id"]
    va = client.post(f"/api/resumes/{rid}/versions", json={"name": "版本A"})
    assert va.status_code == 201, va.text

    # 修改正文到「未入任何版本的最新草稿 B」
    before_b = client.get(f"/api/resumes/{rid}").json()
    content_b = {**content_a, "summary": "版本B的新草稿内容"}
    saved_b = client.put(
        f"/api/resumes/{rid}/content",
        json={"content": content_b, "expected_revision": before_b["revision"]},
    )
    assert saved_b.status_code in (200, 201), saved_b.text
    db_session.expire_all()
    return rid, va.json()["id"], content_b


def test_proposal_locks_expected_revision_into_stored_arguments_and_data_matches_schema(
    client, db_session
):
    rid, vid, _ = _create_resume_with_two_versions(client, db_session)
    current = client.get(f"/api/resumes/{rid}").json()
    spec = get_action("restore_resume_version")
    outcome = spec.run(
        db_session,
        spec.input_model(resume_id=rid, version_id=vid, expected_revision=current["revision"]),
    )
    # data 必须严格满足 VersionRestoreOut（version/resume/revision），且能过 response_model
    TypeAdapter(VersionRestoreOut).validate_python(outcome.data)
    assert outcome.data["revision"] == current["revision"] + 1
    assert outcome.data["version"]["id"] == record_id(outcome)

    # 模型省略 expected_revision 走真实 run_tool_call 提案 → 存储参数锁入当前 revision
    fresh_rid, fresh_vid, _ = _create_resume_with_two_versions(client, db_session)
    rev_now = client.get(f"/api/resumes/{fresh_rid}").json()["revision"]
    record = asyncio.run(
        run_tool_call(
            _tool_call({"resume_id": fresh_rid, "version_id": fresh_vid}),
            None,
            SessionLocal,
            _ctx(),
        )
    )
    assert record["ok"] is True and record.get("proposal")
    pid = record["proposal"]["proposal_id"]
    row = db_session.query(AssistantWriteProposal).filter_by(proposal_id=pid).one()
    assert row.arguments["expected_revision"] == rev_now, "提案参数未锁定预览时 revision"


def record_id(outcome) -> int:
    # data["version"]["id"] 是新 restore 版本 id
    return outcome.data["version"]["id"]


def test_concurrent_edit_between_preview_and_approve_returns_409_without_overwrite(
    client, db_session
):

    rid, vid, content_b = _create_resume_with_two_versions(client, db_session)
    record = asyncio.run(
        run_tool_call(_tool_call({"resume_id": rid, "version_id": vid}), None, SessionLocal, _ctx())
    )
    pid = record["proposal"]["proposal_id"]

    # 另一窗口/会话把正文改到 R+1
    cur = client.get(f"/api/resumes/{rid}").json()
    concurrent_summary = "并发窗口刚保存的新内容"
    r = client.put(
        f"/api/resumes/{rid}/content",
        json={
            "content": {**content_b, "summary": concurrent_summary},
            "expected_revision": cur["revision"],
        },
    )
    assert r.status_code in (200, 201), r.text

    approved = client.post(f"/api/assistant/write-proposals/{pid}/approve")
    assert approved.status_code == 409, approved.text
    after = client.get(f"/api/resumes/{rid}").json()
    assert after["revision"] == r.json()["revision"]
    # 正文没有被旧版本覆盖
    assert "并发窗口刚保存的新内容" in json.dumps(after["content"], ensure_ascii=False)


def test_action_conflict_maps_to_409_not_422_even_if_precheck_passes(
    client, db_session, monkeypatch
):
    """handler 自身 CAS 冲突 ActionError(code='conflict') 必须映射 HTTP 409 原样提示。"""

    rid, vid, content_b = _create_resume_with_two_versions(client, db_session)
    record = asyncio.run(
        run_tool_call(_tool_call({"resume_id": rid, "version_id": vid}), None, SessionLocal, _ctx())
    )
    pid = record["proposal"]["proposal_id"]
    cur = client.get(f"/api/resumes/{rid}").json()
    r = client.put(
        f"/api/resumes/{rid}/content",
        json={
            "content": {**content_b, "summary": "再次并发修改"},
            "expected_revision": cur["revision"],
        },
    )
    assert r.status_code in (200, 201)

    # 只隔离提案前置指纹重算（本用例专测 handler CAS ActionError 的路由映射分支）
    monkeypatch.setattr(
        "app.services.assistant.proposal_approval.ensure_target_unchanged", lambda *a, **k: None
    )
    approved = client.post(f"/api/assistant/write-proposals/{pid}/approve")
    assert approved.status_code == 409, approved.text
    assert "已有更新版本" in str(approved.json().get("detail", ""))
    assert "再次并发修改" in json.dumps(
        client.get(f"/api/resumes/{rid}").json()["content"], ensure_ascii=False
    )


def test_normal_restore_without_concurrent_edit_succeeds_and_keeps_recoverable_backup(
    client, db_session
):

    rid, vid, _ = _create_resume_with_two_versions(client, db_session)
    record = asyncio.run(
        run_tool_call(_tool_call({"resume_id": rid, "version_id": vid}), None, SessionLocal, _ctx())
    )
    pid = record["proposal"]["proposal_id"]
    approved = client.post(f"/api/assistant/write-proposals/{pid}/approve")
    assert approved.status_code == 200, approved.text
    after = client.get(f"/api/resumes/{rid}").json()
    assert "版本A的个人总结" in json.dumps(after["content"], ensure_ascii=False)

    items = client.get(f"/api/resumes/{rid}/versions").json()["items"]
    assert any(item["name"].startswith("恢复前自动备份") for item in items)
    assert any(item["source"] == "restore" for item in items)


def test_direct_handler_without_expected_revision_never_uses_null_condition(
    db_session, monkeypatch
):
    """直接调工具 handler 且模型省略 expected_revision：内部也必须走非 None 条件写。"""
    from app.services.actions.domains import resume_document as mod

    captured: list[object] = []
    fake_record = type("R", (), {"revision": 7, "id": 5, "title": "T"})()
    monkeypatch.setattr(mod, "live_resume_or_raise", lambda db, rid: fake_record)

    from app.services.resume.document_versions import VersionNotFound as RealVersionNotFound

    class FakeVersions:
        VersionNotFound = RealVersionNotFound

        @staticmethod
        def version_brief(v):
            return {"id": 9, "resume_id": 5, "name": "n"}

        @staticmethod
        def restore_version(db, record, vid, *, expected_revision):
            captured.append(expected_revision)
            raise RuntimeError("stop after capturing expected_revision")

    monkeypatch.setattr(mod, "versions", FakeVersions())
    spec = mod.resume_document_actions()["restore_resume_version"]
    with pytest.raises(RuntimeError, match="stop after"):
        spec.run(db_session, spec.input_model(resume_id=5, version_id=9))
    assert captured == [7], f"expected_revision 不应为 None，实际 {captured}"


def test_as_route_restore_success_and_404_and_response_model(client, db_session):
    rid, vid, _ = _create_resume_with_two_versions(client, db_session)
    spec = get_action("restore_resume_version")
    app = FastAPI()
    app.include_router(as_route(spec))

    def _override():
        session = SessionLocal()
        try:
            yield session
        finally:
            session.close()

    app.dependency_overrides[get_db] = _override
    local = TestClient(app)
    ok = local.post(
        f"/api/resumes/{rid}/versions/{vid}/restore",
        json={"expected_revision": client.get(f"/api/resumes/{rid}").json()["revision"]},
    )
    assert ok.status_code == 200, ok.text
    TypeAdapter(VersionRestoreOut).validate_python(ok.json())
    missing = local.post("/api/resumes/999999/versions/999999/restore", json={})
    assert missing.status_code == 404
