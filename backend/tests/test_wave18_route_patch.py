# SPDX-License-Identifier: Apache-2.0
"""W18 路由契约回归：analyze_job_match Query、别名规范化、path 优先、404 字符串与软删岗位。"""

from __future__ import annotations

from datetime import datetime
from typing import Any

import pytest
from app.database import SessionLocal, get_db
from app.main import app as real_app
from app.models.job import Job
from app.services.actions import ActionError, get_action, route_adapter
from app.services.actions.route_adapter import as_route
from app.services.assistant_tools import get_tool
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

ACTION_PATHS: dict[str, tuple[str, str]] = {
    "get_job_match": ("/api/jobs/{job_id}/match-analysis", "get"),
    "analyze_job_match": ("/api/jobs/{job_id}/match-analysis", "post"),
    "get_question_bank": ("/api/interview/question-banks/{record_id}", "get"),
    "get_interview_review": ("/api/interview/reviews/{record_id}", "get"),
    "create_interview_review": ("/api/interview/reviews", "post"),
    "create_resume_version": ("/api/resumes/{resume_id}/versions", "post"),
    "restore_resume_version": (
        "/api/resumes/{resume_id}/versions/{version_id}/restore",
        "post",
    ),
    "update_referral": ("/api/referrals/{referral_id}", "patch"),
    "create_share_package": ("/api/share-packages", "post"),
    "read_user_file": ("/api/user-files/{file_id}/text", "get"),
}


def _override_get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _local_client(spec) -> TestClient:
    app = FastAPI()
    app.include_router(as_route(spec))
    app.dependency_overrides[get_db] = _override_get_db
    return TestClient(app)


def _resolve(schema: dict[str, Any], components: dict[str, Any]) -> dict[str, Any]:
    if "$ref" in schema:
        name = str(schema["$ref"]).rsplit("/", 1)[-1]
        return _resolve(components.get(name, {}), components)
    return schema


def _body_required(op: dict[str, Any], components: dict[str, Any]) -> set[str]:
    body = op.get("requestBody")
    if not body:
        return set()
    schema = body["content"]["application/json"]["schema"]
    schema = _resolve(schema, components)
    return set(schema.get("required") or [])


def _make_job(db: Session, *, deleted: bool = False) -> Job:
    job = Job(title="W18 岗位", company="W18 公司", description="负责后端开发")
    if deleted:
        job.deleted_at = datetime.now()
    db.add(job)
    db.commit()
    db.refresh(job)
    return job


def test_analyze_job_match_query_parameters_reach_handler(db_session: Session, monkeypatch):
    job = _make_job(db_session)
    spec = get_action("analyze_job_match")
    seen: list[Any] = []
    real_validate = route_adapter.validate_input

    def spy(sp, raw):
        payload = real_validate(sp, raw)
        seen.append(payload)
        raise ActionError("invalid_request", "测试在进入 handler 前截断")

    monkeypatch.setattr(route_adapter, "validate_input", spy)
    client = _local_client(spec)
    url = f"/api/jobs/{job.id}/match-analysis"
    response = client.post(url, params={"force": "true", "resume_id": "123"})
    assert response.status_code == 400, response.text
    payload = seen[-1]
    assert payload.job_id == job.id
    assert payload.force is True
    assert payload.resume_id == 123

    # body 里同名键被剔除，仍以 URL query 为准（真实 FastAPI 只从 Query 读）。
    seen.clear()
    response = client.post(
        url,
        params={"force": "true", "resume_id": "123"},
        json={"force": False, "resume_id": 9},
    )
    assert response.status_code == 400, response.text
    assert seen[-1].force is True and seen[-1].resume_id == 123

    seen.clear()
    bad = client.post(url, params={"force": "not-a-bool"})
    assert bad.status_code == 422, bad.text
    assert bad.json()["detail"]["code"] == "invalid_input"
    assert seen == []


def test_analyze_job_match_openapi_declares_query_parameters_and_no_body():
    app = FastAPI()
    app.include_router(as_route(get_action("analyze_job_match")))
    operation = app.openapi()["paths"]["/api/jobs/{job_id}/match-analysis"]["post"]
    params = {(item["name"], item["in"]) for item in operation.get("parameters", [])}
    assert params == {("job_id", "path"), ("force", "query"), ("resume_id", "query")}
    assert "requestBody" not in operation
    force = next(item for item in operation["parameters"] if item["name"] == "force")
    assert force["required"] is False


def test_as_route_openapi_path_parameter_uses_contract_field_name_and_type():
    for name, record_param in (
        ("get_question_bank", "question_bank_id"),
        ("get_interview_review", "review_id"),
    ):
        spec = get_action(name)
        app = FastAPI()
        app.include_router(as_route(spec))
        path, method = ACTION_PATHS[name]
        operation = app.openapi()["paths"][path][method]
        names = {item["name"] for item in operation.get("parameters", [])}
        assert record_param not in names, f"{name} 不应出现伪造别名参数 {record_param}"
        path_param = next(item for item in operation["parameters"] if item["in"] == "path")
        assert path_param["name"] == "record_id" and path_param["required"] is True
        assert path_param["schema"]["type"] == "integer"
    match = FastAPI()
    match.include_router(as_route(get_action("get_job_match")))
    op = match.openapi()["paths"]["/api/jobs/{job_id}/match-analysis"]["get"]
    job_param = next(item for item in op["parameters"] if item["in"] == "path")
    assert job_param["name"] == "job_id" and job_param["schema"]["type"] == "integer"


def test_all_ten_actions_parameter_sources_match_real_app_openapi():
    real = real_app.openapi()
    components = real.get("components", {}).get("schemas", {})
    for name, (path, method) in ACTION_PATHS.items():
        spec = get_action(name)
        app = FastAPI()
        app.include_router(as_route(spec))
        local_op = app.openapi()["paths"][path][method]
        real_op = real["paths"][path][method]
        real_params = {(item["name"], item["in"]) for item in real_op.get("parameters", [])}
        local_params = {(item["name"], item["in"]) for item in local_op.get("parameters", [])}
        assert local_params <= real_params, (
            f"{name} 参数来源与真实路由不一致：{local_params} vs {real_params}"
        )
        for param_name in spec.input_model.model_fields:
            real_ins = {
                item["in"] for item in real_op.get("parameters", []) if item["name"] == param_name
            }
            if real_ins:
                local_ins = {
                    item["in"]
                    for item in local_op.get("parameters", [])
                    if item["name"] == param_name
                }
                assert local_ins == real_ins, (
                    f"{name}.{param_name} 来源错位：{local_ins} vs {real_ins}"
                )
        assert _body_required(local_op, {}) == _body_required(real_op, components), (
            f"{name} 必填 body 属性与真实路由不一致"
        )


def test_dual_alias_same_value_merges_and_different_value_is_clear_422(client, db_session: Session):
    bank = client.post(
        "/api/interview/question-banks",
        json={"job_title": "后端", "company": "甲", "groups": []},
    )
    assert bank.status_code == 201, bank.text
    bid = int(bank.json()["id"])
    tool = get_tool("get_question_bank")
    same = tool.handler(db_session, {"question_bank_id": bid, "record_id": bid})
    assert '"id":' in same.text or f'"id":{bid}' in same.text
    assert f'"id":{bid}' in same.text
    with pytest.raises(ActionError) as info:
        tool.handler(db_session, {"question_bank_id": bid, "record_id": bid + 1})
    assert info.value.code == "invalid_request"
    assert "不能同时" in info.value.message or "只能" in info.value.message


def test_as_route_path_parameter_beats_query_and_404_detail_is_string(client):
    bank = client.post(
        "/api/interview/question-banks",
        json={"job_title": "后端", "company": "甲", "groups": []},
    )
    assert bank.status_code == 201, bank.text
    bid = int(bank.json()["id"])
    local = _local_client(get_action("get_question_bank"))
    url = f"/api/interview/question-banks/{bid}?record_id=999999"
    via_action = local.get(url)
    via_real = client.get(url)
    assert via_action.status_code == 200, via_action.text
    assert via_action.json()["id"] == bid
    assert via_real.status_code == 200 and via_real.json()["id"] == bid

    missing_local = local.get("/api/interview/question-banks/999999")
    missing_real = client.get("/api/interview/question-banks/999999")
    assert missing_local.status_code == 404 and missing_real.status_code == 404
    local_detail = missing_local.json()["detail"]
    real_detail = missing_real.json()["detail"]
    assert isinstance(local_detail, str) and local_detail
    assert isinstance(real_detail, str) and real_detail


def test_soft_deleted_job_excluded_from_legacy_match_routes_without_model_calls(
    client, db_session: Session, monkeypatch
):
    import app.api.job_match as job_match_api

    calls: list[str] = []
    monkeypatch.setattr(
        job_match_api, "create_provider", lambda *_a, **_k: calls.append("provider")
    )
    monkeypatch.setattr(job_match_api, "get_llm_config", lambda *_a, **_k: calls.append("config"))
    monkeypatch.setattr(
        job_match_api, "analyze_text_level", lambda *_a, **_k: calls.append("text_level")
    )
    job = _make_job(db_session, deleted=True)
    assert client.get(f"/api/jobs/{job.id}/match-analysis").status_code == 404
    assert client.post(f"/api/jobs/{job.id}/match-analysis").status_code == 404
    assert (
        client.post(
            f"/api/jobs/{job.id}/match-analysis-text-level",
            json={"external_resume_id": 1},
        ).status_code
        == 404
    )
    assert calls == []

    live = _make_job(db_session)
    alive = client.get(f"/api/jobs/{live.id}/match-analysis")
    assert alive.status_code == 200, alive.text
