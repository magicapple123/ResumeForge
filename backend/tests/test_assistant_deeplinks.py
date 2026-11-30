# SPDX-License-Identifier: Apache-2.0
"""Q21：工具「前往查看」带实体 id 的深链helper与各域工具输出守卫。"""

from __future__ import annotations

import copy
import json

import pytest
from app.models.external_resume import ExternalResume
from app.models.job import Job
from app.models.material import CandidateJob
from app.models.resume import ResumeRecord
from app.models.user_file import UserFile
from app.models.versions import ResumeVersion
from app.services.assistant_tools import execute_tool
from app.services.assistant_tools.deeplinks import (
    external_resume_deeplink,
    job_deeplink,
    resume_deeplink,
)
from app.services.assistant_tools.job_tools import _tool_create_job, _tool_update_job
from app.services.resume.document_save import save_content
from app.services.resume.document_versions import create_version

CONTENT = {
    "name": "张示例",
    "job_intent": "后端工程师",
    "education": [
        {
            "school": "示例大学",
            "major": "软件工程",
            "degree": "本科",
            "start_date": "2019.09",
            "end_date": "2023.06",
            "gpa": "3.8/4.0",
        }
    ],
    "experience": [
        {
            "company": "示例科技",
            "role": "后端开发",
            "start_date": "2023.07",
            "end_date": "至今",
            "description": ["负责投递服务接口设计与稳定性建设。"],
        }
    ],
    "skills": [{"name": "Python", "level": "熟练"}],
}


def _make_job(db_session, title: str = "后端工程师") -> Job:
    job = Job(title=title, company="示例科技", description="熟悉 Python 与 FastAPI")
    db_session.add(job)
    db_session.commit()
    db_session.refresh(job)
    return job


def _make_resume(client, db_session) -> tuple[int, dict]:
    created = client.post(
        "/api/resumes/manual",
        json={"title": "深链测试简历", "content": CONTENT, "job_id": None},
    )
    assert created.status_code == 201, created.text
    resume_id = int(created.json()["id"])
    db_session.expire_all()
    record = db_session.get(ResumeRecord, resume_id)
    assert record is not None
    return resume_id, copy.deepcopy(record.content or {})


def _make_external_resume(db_session, *, name: str = "外部简历.pdf") -> int:
    file_row = UserFile(
        sha256="b" * 64,
        disk_name="missing-external.pdf",
        original_name=name,
        mime="application/pdf",
        source_type="external_resume",
    )
    db_session.add(file_row)
    db_session.flush()
    record = ExternalResume(
        file_id=file_row.id,
        original_file_id=file_row.id,
        name=name,
        text="示例外部简历正文",
        text_chars=8,
    )
    db_session.add(record)
    db_session.commit()
    db_session.refresh(record)
    return int(record.id)


@pytest.mark.parametrize(
    ("fn", "valid_expected", "fallback"),
    [
        (job_deeplink, "/jobs?job_id=42", "/jobs"),
        (resume_deeplink, "/resumes?resume_id=42", "/resumes"),
        (external_resume_deeplink, "/resumes/external?resume=42", "/resumes/external"),
    ],
)
def test_deeplink_helpers_handle_valid_and_invalid_ids(fn, valid_expected, fallback):
    assert fn(42) == valid_expected
    assert fn(" 42 ") == valid_expected
    for bad in (None, 0, -1, True, False, "", "0", "-3", "abc", 1.5):
        assert fn(bad) == fallback


def test_job_and_candidate_job_tools_emit_job_deeplinks_or_list_fallbacks(db_session):
    job = _make_job(db_session)

    assert execute_tool(db_session, "list_jobs", {}).link == "/jobs"
    assert execute_tool(db_session, "list_match_analyses", {}).link == "/jobs"
    assert execute_tool(db_session, "get_job", {"job_id": job.id}).link == f"/jobs?job_id={job.id}"

    created_res = execute_tool(db_session, "create_job", {"title": "契约岗位"})
    created_action_id = json.loads(created_res.text)["id"]
    assert created_res.link == f"/jobs?job_id={created_action_id}"
    assert (
        execute_tool(db_session, "update_job", {"job_id": created_action_id}).link
        == f"/jobs?job_id={created_action_id}"
    )
    assert (
        execute_tool(
            db_session, "update_job", {"job_id": created_action_id, "company": "更新"}
        ).link
        == f"/jobs?job_id={created_action_id}"
    )

    created_legacy = _tool_create_job(db_session, {"title": "岗位B"})
    created_id = json.loads(created_legacy.text)["id"]
    assert created_legacy.link == f"/jobs?job_id={created_id}"
    updated_legacy = _tool_update_job(db_session, {"job_id": created_id, "company": "新公司"})
    assert updated_legacy.link == f"/jobs?job_id={created_id}"

    candidate = CandidateJob(title="候选岗位", company="某厂", raw_text="JD 原文")
    db_session.add(candidate)
    db_session.commit()
    db_session.refresh(candidate)

    assert execute_tool(db_session, "list_candidate_jobs", {}).link == "/jobs"
    assert (
        execute_tool(db_session, "get_candidate_job", {"candidate_id": candidate.id}).link
        == "/jobs"
    )
    created_cand = execute_tool(
        db_session, "create_candidate_job", {"title": "新候选", "raw_text": "内容"}
    )
    assert created_cand.link == "/jobs"
    assert (
        execute_tool(
            db_session,
            "update_candidate_job",
            {"candidate_id": candidate.id, "company": "更新公司"},
        ).link
        == "/jobs"
    )

    imported = execute_tool(db_session, "import_candidate_job", {"candidate_id": candidate.id})
    imported_job_id = json.loads(imported.text)["job_id"]
    assert imported.link == f"/jobs?job_id={imported_job_id}"

    reimported = execute_tool(db_session, "import_candidate_job", {"candidate_id": candidate.id})
    assert reimported.link == f"/jobs?job_id={imported_job_id}"


def test_resume_read_and_write_tools_emit_resume_deeplinks(client, db_session):
    resume_id, content = _make_resume(client, db_session)
    expected = f"/resumes?resume_id={resume_id}"

    assert execute_tool(db_session, "list_resumes", {}).link == "/resumes"
    assert execute_tool(db_session, "list_share_packages", {}).link == "/resumes"
    assert execute_tool(db_session, "get_resume", {"resume_id": resume_id}).link == expected
    assert (
        execute_tool(db_session, "update_resume", {"resume_id": resume_id, "favorite": True}).link
        == expected
    )
    assert (
        execute_tool(
            db_session, "update_resume_layout", {"resume_id": resume_id, "template": "modern"}
        ).link
        == expected
    )

    assert execute_tool(db_session, "get_resume_status", {"resume_id": resume_id}).link == expected
    assert execute_tool(db_session, "list_versions", {"resume_id": resume_id}).link == expected
    assert execute_tool(db_session, "list_variants", {"resume_id": resume_id}).link == expected

    edu_section = next(s for s in content["sections"] if s["key"] == "education")
    entry = edu_section["entries"][0]
    gpa_item = next(item for item in entry["items"] if item.get("key") == "gpa")
    field_path = f"education.{entry['id']}.{gpa_item['id']}"
    entry_path = f"education.{entry['id']}"

    assert (
        execute_tool(db_session, "get_entry", {"resume_id": resume_id, "path": field_path}).link
        == expected
    )
    assert (
        execute_tool(
            db_session,
            "update_resume_field",
            {"resume_id": resume_id, "path": field_path, "value": "3.9/4.0"},
        ).link
        == expected
    )
    assert (
        execute_tool(
            db_session,
            "add_resume_entry",
            {
                "resume_id": resume_id,
                "section": "education",
                "entry": {"fields": {"school": "新学校"}, "body": ["补充说明"]},
            },
        ).link
        == expected
    )
    section_keys = [s["key"] for s in content["sections"]]
    assert (
        execute_tool(
            db_session,
            "reorder_sections",
            {"resume_id": resume_id, "order": list(reversed(section_keys))},
        ).link
        == expected
    )
    assert (
        execute_tool(
            db_session,
            "set_entry_layout",
            {
                "resume_id": resume_id,
                "path": entry_path,
                "layout": {"keep_together": True},
            },
        ).link
        == expected
    )


def test_quality_tools_emit_internal_and_external_resume_deeplinks(client, db_session):
    resume_id, content = _make_resume(client, db_session)
    job = _make_job(db_session)
    record = db_session.get(ResumeRecord, resume_id)
    assert record is not None
    v1 = create_version(db_session, record, name="基线版本", change_summary="初始")
    modified = copy.deepcopy(content)
    exp = next(s for s in modified["sections"] if s["key"] == "experience")
    exp["entries"][0]["items"].append(
        {
            "kind": "text",
            "id": "ob_it_extra01",
            "style": "bullet",
            "text": "补充一条量化成果",
            "hidden": False,
        }
    )
    save_content(db_session, record_id=resume_id, content=modified, expected_revision=None)
    db_session.expire_all()
    record = db_session.get(ResumeRecord, resume_id)
    assert record is not None
    v2 = create_version(db_session, record, name="新版", change_summary="新增要点")
    assert isinstance(v1, ResumeVersion) and isinstance(v2, ResumeVersion)

    expected = f"/resumes?resume_id={resume_id}"
    assert (
        execute_tool(db_session, "run_resume_quality_check", {"resume_id": resume_id}).link
        == expected
    )
    assert (
        execute_tool(
            db_session, "run_resume_quality_check", {"resume_ref": f"internal:{resume_id}"}
        ).link
        == expected
    )
    assert (
        execute_tool(db_session, "check_ats_match", {"resume_id": resume_id, "job_id": job.id}).link
        == expected
    )
    assert (
        execute_tool(db_session, "get_resume_preflight", {"resume_id": resume_id}).link == expected
    )
    assert (
        execute_tool(
            db_session,
            "compare_resume_versions",
            {"resume_id": resume_id, "from_version": v1.id, "to_version": v2.id},
        ).link
        == expected
    )

    ext_id = _make_external_resume(db_session)
    assert (
        execute_tool(
            db_session, "run_resume_quality_check", {"resume_ref": f"external:{ext_id}"}
        ).link
        == f"/resumes/external?resume={ext_id}"
    )
    assert (
        execute_tool(db_session, "run_resume_quality_check", {"resume_ref": "external:999999"}).link
        == "/resumes/external"
    )
    assert (
        execute_tool(db_session, "run_resume_quality_check", {"resume_ref": "internal:999999"}).link
        == "/resumes"
    )
    assert (
        execute_tool(db_session, "run_resume_quality_check", {"resume_ref": "bad-ref"}).link
        == "/resumes"
    )
