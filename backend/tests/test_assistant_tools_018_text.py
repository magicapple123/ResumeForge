# SPDX-License-Identifier: Apache-2.0
"""ISSUE-018 P0-1 回归：10 个新工具模型侧 ``text`` 非空且经执行链进入 ``result_text``。

反证目标：若 `as_tool` handler 退回只写 `text=outcome.text` 且某工具 `text` 为空，
或某工具 `run` 的 `text` 缺关键内容，本文件对应用例必须精确变红。
"""

from __future__ import annotations

import asyncio
import json

import pytest
from app.database import SessionLocal
from app.models.job import Job
from app.models.resume import ResumeRecord
from app.schemas.referral import ReferralCreate
from app.services.actions import get_action
from app.services.actions.spec import ActionOutcome, ActionSpec, permission_enum
from app.services.actions.tool_adapter import as_tool
from app.services.assistant.assistant_tool_exec import run_tool_call
from app.services.assistant_tools import get_tool
from app.services.assistant_tools.policy import ToolExecutionContext
from app.services.referral_service import create_referral
from app.services.user_files import save_from_bytes
from pydantic import BaseModel, ConfigDict

BANK_BODY = {
    "job_title": "后端开发工程师",
    "company": "示例公司",
    "resume_title": "后端简历",
    "groups": [
        {
            "type": "基础题",
            "questions": [
                {
                    "question": "请介绍缓存穿透怎么解决",
                    "purpose": "考察基础",
                    "answer_hint": "布隆过滤器",
                }
            ],
        }
    ],
    "model": "test-model",
}
REVIEW_BODY = {
    "job_title": "后端开发工程师",
    "company": "示例公司",
    "questions": ["为什么选 Redis 而不是本地缓存？"],
    "analysis": {
        "question": "为什么选 Redis 而不是本地缓存？",
        "framework": "一致性 vs 延迟",
        "key_points": ["多实例共享"],
        "follow_up": ["一致性怎么保证"],
        "pitfalls": [],
    },
    "suggestions": [],
    "model": "test-model",
}


def _ctx(*, writable: bool = False) -> ToolExecutionContext:
    return ToolExecutionContext(
        dataset_id="test",
        dataset_generation=1,
        web_search=False,
        fetch_pages=0,
        relaxed=False,
        writable=writable,
    )


def _call(name: str, arguments: dict) -> dict:
    return {
        "id": f"call_{name}",
        "type": "function",
        "function": {"name": name, "arguments": json.dumps(arguments, ensure_ascii=False)},
    }


def _seed_ten_tool_args(client, db_session) -> dict[str, dict]:
    bank = client.post("/api/interview/question-banks", json=BANK_BODY)
    assert bank.status_code == 201, bank.text
    review = client.post("/api/interview/reviews", json=REVIEW_BODY)
    assert review.status_code == 201, review.text

    client.put("/api/profile", json={"name": "张三", "summary": "五年后端经验", "educations": []})
    db_session.expire_all()
    job = Job(title="后端开发工程师", company="示例公司", description="后端接口与高并发")
    record = ResumeRecord(title="P0-1 测试简历")
    db_session.add_all([job, record])
    db_session.commit()
    db_session.refresh(job)
    db_session.refresh(record)

    referral = create_referral(
        db_session, ReferralCreate(company="内推公司", referrer_name="老王", status="active")
    )
    file_id = save_from_bytes(
        db_session,
        "附件里有完整的部署手册说明。".encode(),
        original_name="deploy.txt",
        mime="text/plain",
        source_type="material",
        source_ref="p0-1-text",
    )
    assert file_id is not None

    return {
        "get_job_match": {"job_id": job.id},
        "analyze_job_match": {"job_id": job.id, "force": True},
        "get_question_bank": {"question_bank_id": bank.json()["id"]},
        "get_interview_review": {"review_id": review.json()["id"]},
        "create_interview_review": dict(REVIEW_BODY),
        "create_resume_version": {"resume_id": record.id, "name": "存档 A"},
        "restore_resume_version": {"resume_id": record.id, "version_id": 0},
        "update_referral": {"referral_id": referral.id, "status": "submitted"},
        "create_share_package": {"resume_id": record.id, "permission": "read_only"},
        "read_user_file": {"file_id": file_id},
    }


@pytest.fixture()
def ten_args(client, db_session):
    args = _seed_ten_tool_args(client, db_session)
    # 先拍一版拿到真实 version_id 供 restore 用（通过 spec.run 直接建版本）
    create_spec = get_action("create_resume_version")
    out = create_spec.run(
        db_session,
        create_spec.input_model(resume_id=args["restore_resume_version"]["resume_id"], name="基线"),
    )
    args["restore_resume_version"]["version_id"] = out.data["id"]
    record = db_session.query(ResumeRecord).filter_by(id=out.data["resume_id"]).first()
    args["restore_resume_version"]["expected_revision"] = int(record.revision or 0)
    return args


def test_all_ten_tools_as_tool_and_registry_handler_return_nonempty_text(ten_args, db_session):
    def fresh_args(name: str) -> dict:
        payload = dict(ten_args[name])
        if name == "restore_resume_version":
            record = db_session.get(ResumeRecord, payload["resume_id"])
            db_session.refresh(record)
            payload["expected_revision"] = int(record.revision or 0)
        return payload

    for name in ten_args:
        spec = get_action(name)
        via_adapter = as_tool(spec).handler(db_session, fresh_args(name))
        via_registry = get_tool(name).handler(db_session, fresh_args(name))
        assert via_adapter.text.strip(), f"{name} as_tool text 为空"
        assert via_registry.text.strip(), f"{name} registry handler text 为空"
        assert len(via_adapter.text.strip()) > 10, name


def test_read_detail_tools_text_carries_real_questions_and_review_content(ten_args, db_session):
    qb = get_tool("get_question_bank").handler(db_session, dict(ten_args["get_question_bank"])).text
    qb_json = json.loads(qb)
    assert qb_json["groups"][0]["questions"][0]["question"] == "请介绍缓存穿透怎么解决"

    rv = (
        get_tool("get_interview_review")
        .handler(db_session, dict(ten_args["get_interview_review"]))
        .text
    )
    rv_json = json.loads(rv)
    assert "Redis" in json.dumps(rv_json["questions"], ensure_ascii=False)
    assert rv_json["analysis"]["framework"] == "一致性 vs 延迟"


def test_write_tools_text_contains_ids_and_job_match_has_no_percentage(ten_args, db_session):
    for name in (
        "create_interview_review",
        "create_resume_version",
        "restore_resume_version",
        "update_referral",
        "create_share_package",
    ):
        text = get_tool(name).handler(db_session, dict(ten_args[name])).text
        payload = json.loads(text)
        assert payload.get("id"), f"{name} text 缺 id: {text}"
    analysis_text = (
        get_tool("analyze_job_match").handler(db_session, dict(ten_args["analyze_job_match"])).text
    )
    assert analysis_text.strip()
    assert "%" not in analysis_text and "score" not in analysis_text


class _TmpInput(BaseModel):
    model_config = ConfigDict(extra="forbid")


def test_model_text_fallback_serializes_data_then_summary(db_session):
    perm = permission_enum().READ_ONLY

    def _run_data(db, payload):
        return ActionOutcome(summary="仅摘要", data={"foo": "bar数据"})

    spec = ActionSpec(
        name="tmp_fallback_probe",
        description="临时兜底探针",
        input_model=_TmpInput,
        permission=perm,
        run=_run_data,
    )
    result = as_tool(spec).handler(db_session, {})
    assert "foo" in result.text and "bar数据" in result.text

    def _run_empty(db, payload):
        return ActionOutcome(summary="只有摘要兜底", text="   ")

    spec2 = ActionSpec(
        name="tmp_fallback_summary",
        description="临时摘要兜底探针",
        input_model=_TmpInput,
        permission=perm,
        run=_run_empty,
    )
    assert as_tool(spec2).handler(db_session, {}).text == "只有摘要兜底"


def test_run_tool_call_result_text_nonempty_for_reads_and_write_proposal(ten_args):
    for name in ("get_question_bank", "get_interview_review", "read_user_file"):
        record = asyncio.run(
            run_tool_call(_call(name, ten_args[name]), None, SessionLocal, _ctx(writable=False))
        )
        assert record["ok"] is True, record
        assert record["result_text"].strip(), name
    assert (
        "缓存穿透"
        in asyncio.run(
            run_tool_call(
                _call("get_question_bank", ten_args["get_question_bank"]),
                None,
                SessionLocal,
                _ctx(),
            )
        )["result_text"]
    )

    for name in ("create_resume_version", "update_referral"):
        record = asyncio.run(
            run_tool_call(_call(name, ten_args[name]), None, SessionLocal, _ctx(writable=False))
        )
        assert record.get("proposal") is not None, name
        assert record["result_text"].strip(), name
