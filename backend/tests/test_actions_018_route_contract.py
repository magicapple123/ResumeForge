# SPDX-License-Identifier: Apache-2.0
"""ISSUE-018 P0-4：10 个新 action 的真实路由契约与 `as_route` 端到端校验。

钉住三条硬契约：
1. `spec.http.path` + method 与真实应用 `app.openapi()['paths']` 逐字相等（参数名也一致）；
2. `as_route(spec)` 挂到临时 FastAPI 后，正常请求返回 2xx 且响应过 `response_model` 校验
   （尤其 `restore_resume_version` 不得再因 data 形状不符 500）；
3. 目标对象不存在（含软删岗位）时返回 404。
"""

from __future__ import annotations

import json
from types import SimpleNamespace

import pytest
from app.database import SessionLocal, get_db
from app.main import app as real_app
from app.models.job import Job
from app.models.resume import ResumeRecord
from app.services.actions import get_action
from app.services.actions.domains import match_tools as match_domain
from app.services.actions.route_adapter import as_route
from app.services.user_files import save_from_bytes
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import TypeAdapter

ACTION_NAMES = (
    "get_job_match",
    "analyze_job_match",
    "get_question_bank",
    "get_interview_review",
    "create_interview_review",
    "create_resume_version",
    "restore_resume_version",
    "update_referral",
    "create_share_package",
    "read_user_file",
)

BANK = {
    "job_title": "后端工程师",
    "company": "甲公司",
    "groups": [
        {
            "type": "基础",
            "questions": [
                {"question": "Q1 缓存穿透？", "purpose": "基础", "answer_hint": "布隆过滤器"}
            ],
        }
    ],
}
REVIEW = {
    "job_title": "后端工程师",
    "company": "甲公司",
    "questions": ["Q1 缓存穿透？"],
    "analysis": {"question": "Q1 缓存穿透？", "framework": "分层", "key_points": ["布隆"]},
}


def _route_client(spec) -> TestClient:
    app = FastAPI()
    app.include_router(as_route(spec))

    def _override():
        db = SessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override
    return TestClient(app)


@pytest.fixture()
def world(client, db_session, monkeypatch):
    monkeypatch.setattr(
        match_domain, "get_llm_config", lambda _db: SimpleNamespace(base_url="", model="")
    )
    client.put("/api/profile", json={"name": "张三", "summary": "后端五年", "educations": []})
    db_session.expire_all()
    job = Job(title="后端工程师", company="甲公司", description="负责后端开发")
    record = ResumeRecord(title="018 契约测试简历")
    db_session.add_all([job, record])
    db_session.commit()
    db_session.refresh(job)
    db_session.refresh(record)

    bank = client.post("/api/interview/question-banks", json=BANK)
    assert bank.status_code == 201, bank.text
    review = client.post("/api/interview/reviews", json=REVIEW)
    assert review.status_code == 201, review.text
    referral = client.post(
        "/api/referrals", json={"company": "乙公司", "referrer_name": "李四", "status": "active"}
    )
    assert referral.status_code == 201, referral.text
    ver = client.post(f"/api/resumes/{record.id}/versions", json={"name": "基线版本"})
    assert ver.status_code == 201, ver.text
    fid = save_from_bytes(
        db_session,
        "文件正文：后端部署手册。".encode(),
        original_name="manual.txt",
        mime="text/plain",
        source_type="material",
        source_ref="route-contract",
    )
    return {
        "job_id": job.id,
        "resume_id": record.id,
        "bank_id": bank.json()["id"],
        "review_id": review.json()["id"],
        "referral_id": referral.json()["id"],
        "version_id": ver.json()["id"],
        "file_id": fid,
    }


def _case(name: str, w: dict) -> tuple[str, str, dict | None]:
    return {
        "get_job_match": ("GET", f"/api/jobs/{w['job_id']}/match-analysis", None),
        "analyze_job_match": ("POST", f"/api/jobs/{w['job_id']}/match-analysis", {}),
        "get_question_bank": ("GET", f"/api/interview/question-banks/{w['bank_id']}", None),
        "get_interview_review": ("GET", f"/api/interview/reviews/{w['review_id']}", None),
        "create_interview_review": ("POST", "/api/interview/reviews", dict(REVIEW)),
        "create_resume_version": (
            "POST",
            f"/api/resumes/{w['resume_id']}/versions",
            {"name": "路由建版"},
        ),
        "restore_resume_version": (
            "POST",
            f"/api/resumes/{w['resume_id']}/versions/{w['version_id']}/restore",
            {},
        ),
        "update_referral": ("PATCH", f"/api/referrals/{w['referral_id']}", {"status": "submitted"}),
        "create_share_package": ("POST", "/api/share-packages", {"resume_id": w["resume_id"]}),
        "read_user_file": ("GET", f"/api/user-files/{w['file_id']}/text", None),
    }[name]


def test_all_ten_paths_and_methods_match_real_app_openapi():
    paths = real_app.openapi()["paths"]
    for name in ACTION_NAMES:
        spec = get_action(name)
        assert spec.http is not None
        assert spec.http.path in paths, f"{name} 路径不在真实 OpenAPI：{spec.http.path}"
        assert spec.http.method.lower() in paths[spec.http.path], (
            f"{name} method {spec.http.method} 不在 {spec.http.path}: {list(paths[spec.http.path])}"
        )


@pytest.mark.parametrize("name", ACTION_NAMES)
def test_as_route_success_2xx_and_response_model(name, world):
    spec = get_action(name)
    method, url, body = _case(name, world)
    local = _route_client(spec)
    resp = local.request(method, url, json=body)
    assert resp.status_code == spec.http.status_code, (
        f"{name} 状态码不符：{resp.status_code} {resp.text[:300]}"
    )
    # 双保险：除了 FastAPI response_model 序列化本身，显式 TypeAdapter 再校验一次。
    TypeAdapter(spec.http.response_model).validate_python(resp.json())
    if name == "get_job_match":
        assert "result" in resp.json() and "job_id" in resp.json()


def test_get_detail_actions_data_matches_real_get_route(world, client):
    for name in ("get_question_bank", "get_interview_review"):
        spec = get_action(name)
        method, url, _ = _case(name, world)
        local = _route_client(spec)
        via_action = local.request(method, url)
        via_real = client.request(method, url)
        assert via_action.status_code == 200 and via_real.status_code == 200
        assert via_action.json() == via_real.json()


@pytest.mark.parametrize(
    "name",
    [n for n in ACTION_NAMES if n != "create_interview_review"],
)
def test_as_route_missing_object_returns_404(name, world):
    spec = get_action(name)
    method, _, body = _case(name, world)
    url = _missing_url(name, world)
    if name == "create_share_package":
        body = {"resume_id": 999999}
    local = _route_client(spec)
    resp = local.request(method, url, json=body)
    assert resp.status_code == 404, f"{name} 期望 404，实际 {resp.status_code} {resp.text[:200]}"


def _missing_url(name: str, w: dict) -> str:
    return {
        "get_job_match": "/api/jobs/999999/match-analysis",
        "analyze_job_match": "/api/jobs/999999/match-analysis",
        "get_question_bank": "/api/interview/question-banks/999999",
        "get_interview_review": "/api/interview/reviews/999999",
        "create_resume_version": "/api/resumes/999999/versions",
        "restore_resume_version": f"/api/resumes/{w['resume_id']}/versions/999999/restore",
        "update_referral": "/api/referrals/999999",
        "create_share_package": "/api/share-packages",  # body 的 resume_id 换成不存在
        "read_user_file": "/api/user-files/999999/text",
    }[name]


def test_soft_deleted_job_is_404_and_never_calls_provider(world, db_session, monkeypatch):
    from datetime import UTC, datetime

    from app.models.apply import JobMatchAnalysis

    called: list[object] = []
    monkeypatch.setattr(match_domain, "create_provider", lambda cfg: called.append(cfg))
    job = db_session.get(Job, world["job_id"])
    job.deleted_at = datetime.now(UTC)
    db_session.commit()

    get_spec = get_action("get_job_match")
    ana_spec = get_action("analyze_job_match")
    for local, method, url in (
        (_route_client(get_spec), "GET", f"/api/jobs/{job.id}/match-analysis"),
        (_route_client(ana_spec), "POST", f"/api/jobs/{job.id}/match-analysis"),
    ):
        r = local.request(method, url, json={} if method == "POST" else None)
        assert r.status_code == 404
    assert called == [], "软删岗位不应调用模型 provider"
    assert db_session.query(JobMatchAnalysis).filter_by(job_id=job.id).count() == 0


def test_question_bank_and_review_tool_schema_uses_friendly_name_but_accepts_both_ids(world):
    from app.services.assistant_tools import get_tool

    qb_tool = get_tool("get_question_bank")
    assert "question_bank_id" in qb_tool.parameters["properties"]
    assert "record_id" not in qb_tool.parameters["properties"]
    for args in ({"question_bank_id": world["bank_id"]}, {"record_id": world["bank_id"]}):
        assert json.loads(qb_tool.handler(SessionLocal(), args).text)["id"] == world["bank_id"]
