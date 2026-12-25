# SPDX-License-Identifier: Apache-2.0
"""ISSUE-018 新增 10 个助手工具的契约与功能测试。

只读 4 个：get_job_match / get_question_bank / get_interview_review / read_user_file；
写入 6 个：analyze_job_match / create_interview_review / create_resume_version /
restore_resume_version / update_referral / create_share_package。

口径：
- 元数据：权限级别、preview 有无、service_entry 与注册表一致；
- 只读工具：命中已有记录返回数据，缺失对象报 ``not_found``；
- 写入工具：preview 可生成且非空，直接 run（契约层执行口径）能落库；缺失对象报
  ``not_found``；版本恢复在 revision 不匹配时报 ``conflict``。
提案卡/未确认不落库由 policy 层既有守卫覆盖，本文件不重复验证。
"""

from __future__ import annotations

import asyncio

import pytest
from app.models.job import Job
from app.models.resume import ResumeRecord
from app.schemas.referral import ReferralCreate
from app.services.actions import ActionError, get_action
from app.services.actions.domains.match_tools import match_tools_actions
from app.services.actions.domains.question_banks import question_bank_actions
from app.services.actions.domains.referrals import referral_actions
from app.services.actions.domains.resume_document import resume_document_actions
from app.services.actions.domains.reviews import review_actions
from app.services.actions.domains.share_packages import share_package_actions
from app.services.actions.domains.user_files import user_file_actions
from app.services.assistant_tools import get_tool
from app.services.assistant_tools._types import ToolPermission
from app.services.referral_service import create_referral
from app.services.user_files import save_from_bytes

READ_ONLY_TOOLS = (
    "get_job_match",
    "get_question_bank",
    "get_interview_review",
    "read_user_file",
)

WRITE_TOOLS = (
    "analyze_job_match",
    "create_interview_review",
    "create_resume_version",
    "restore_resume_version",
    "update_referral",
    "create_share_package",
)

ALL_TOOLS = (*READ_ONLY_TOOLS, *WRITE_TOOLS)

REVIEW_PAYLOAD = {
    "job_title": "后端开发工程师",
    "company": "示例公司",
    "resume_title": "后端简历",
    "questions": ["这个项目难点怎么解决？"],
    "analysis": {
        "question": "这个项目难点怎么解决？",
        "framework": "先讲背景再讲取舍",
        "key_points": ["说明约束"],
        "follow_up": ["指标怎么算"],
        "pitfalls": ["只讲过程"],
    },
    "suggestions": [
        {"priority": "high", "section": "项目经历", "issue": "不够量化", "suggestion": "补充指标"}
    ],
    "model": "test-model",
}

BANK_PAYLOAD = {
    "job_title": "后端开发工程师",
    "company": "示例公司",
    "resume_title": "后端简历",
    "groups": [
        {
            "type": "基础题",
            "questions": [
                {"question": "请自我介绍", "purpose": "考察表达", "answer_hint": "按 STAR"}
            ],
        }
    ],
    "model": "test-model",
}


def _spec(name: str):
    return get_action(name)


# ----------------------------- 元数据 -----------------------------


def test_ten_tools_registered_with_expected_permission():
    for name in READ_ONLY_TOOLS:
        spec = _spec(name)
        tool = get_tool(name)
        assert spec is not None and tool is not None, name
        assert spec.permission is ToolPermission.READ_ONLY, name
        assert tool.permission is ToolPermission.READ_ONLY, name
        assert spec.preview is None, f"{name} 只读工具不应挂 preview"
        assert spec.service_entry, name
    for name in WRITE_TOOLS:
        spec = _spec(name)
        tool = get_tool(name)
        assert spec is not None and tool is not None, name
        assert spec.permission is ToolPermission.REVERSIBLE_WRITE, name
        assert tool.permission is ToolPermission.REVERSIBLE_WRITE, name
        assert spec.preview is not None, f"{name} 写工具必须有 preview"
        assert spec.service_entry, name


def test_domain_builders_return_the_registered_specs():
    builders = (
        match_tools_actions,
        question_bank_actions,
        review_actions,
        referral_actions,
        resume_document_actions,
        share_package_actions,
        user_file_actions,
    )
    for builder in builders:
        for spec in builder().values():
            assert get_action(spec.name) is spec, spec.name


# ----------------------------- 只读工具 -----------------------------


def test_get_question_bank_reads_seeded_record(client, db_session):
    created = client.post("/api/interview/question-banks", json=BANK_PAYLOAD)
    assert created.status_code == 201, created.text
    bank_id = created.json()["id"]

    spec = _spec("get_question_bank")
    outcome = spec.run(db_session, spec.input_model(question_bank_id=bank_id))
    assert outcome.data["id"] == bank_id
    assert outcome.changed is False

    with pytest.raises(ActionError) as info:
        spec.run(db_session, spec.input_model(question_bank_id=999999))
    assert info.value.code == "not_found"


def test_get_interview_review_reads_seeded_record(client, db_session):
    created = client.post("/api/interview/reviews", json=REVIEW_PAYLOAD)
    assert created.status_code == 201, created.text
    review_id = created.json()["id"]

    spec = _spec("get_interview_review")
    outcome = spec.run(db_session, spec.input_model(review_id=review_id))
    assert outcome.data["id"] == review_id
    assert outcome.changed is False

    with pytest.raises(ActionError) as info:
        spec.run(db_session, spec.input_model(review_id=999999))
    assert info.value.code == "not_found"


def test_read_user_file_reads_text_and_missing_404(db_session):
    file_id = save_from_bytes(
        db_session,
        "简历里写着负责后端服务。".encode(),
        original_name="note.txt",
        mime="text/plain",
        source_type="material",
        source_ref="t3-018",
    )
    assert file_id is not None

    spec = _spec("read_user_file")
    outcome = spec.run(db_session, spec.input_model(file_id=file_id))
    assert "后端服务" in outcome.data["text"]
    assert outcome.changed is False

    with pytest.raises(ActionError) as info:
        spec.run(db_session, spec.input_model(file_id=999999))
    assert info.value.code == "not_found"


def test_get_job_match_missing_and_no_record(db_session):
    job = Job(title="后端开发工程师", company="示例公司", description="负责高并发服务")
    db_session.add(job)
    db_session.commit()
    db_session.refresh(job)

    spec = _spec("get_job_match")
    outcome = spec.run(db_session, spec.input_model(job_id=job.id))
    assert outcome.changed is False
    assert "还没有匹配分析" in outcome.summary

    with pytest.raises(ActionError) as info:
        spec.run(db_session, spec.input_model(job_id=999999))
    assert info.value.code == "not_found"


def test_analyze_match_preview_and_missing_job_404(db_session):
    spec = _spec("analyze_job_match")
    payload = spec.input_model(job_id=999999)
    # 不存在/软删岗位的写前预览也必须在执行前以 not_found 拒绝（与 404 路由语义一致），
    # 不再给出一张指向不存在岗位的确认卡。
    with pytest.raises(ActionError) as preview_info:
        spec.preview(db_session, payload)
    assert preview_info.value.code == "not_found"

    with pytest.raises(ActionError) as info:
        spec.run(db_session, payload)
    assert info.value.code == "not_found"


def test_analyze_match_local_rule_persists_qualitative_only(client, db_session, monkeypatch):
    from types import SimpleNamespace

    from app.services.actions.domains import match_tools as match_domain
    from app.services.apply._match import latest_match

    client.put(
        "/api/profile",
        json={"name": "张三", "summary": "三年后端开发经验", "educations": []},
    )
    db_session.expire_all()

    job = Job(title="后端开发工程师", company="示例公司", description="负责高并发服务与接口设计")
    db_session.add(job)
    db_session.commit()
    db_session.refresh(job)

    monkeypatch.setattr(
        match_domain,
        "get_llm_config",
        lambda _db: SimpleNamespace(base_url="", model=""),
    )

    spec = _spec("analyze_job_match")
    outcome = spec.run(db_session, spec.input_model(job_id=job.id))
    assert outcome.changed is True
    # 本地降级只给定性结论：不出现百分比/分数字段。
    assert "%" not in outcome.text
    assert "score" not in outcome.data

    stored = latest_match(db_session, job.id)
    assert stored is not None


def test_analyze_match_async_branch_runs_inside_running_loop(client, db_session, monkeypatch):
    """``_run_coroutine_sync`` 在已有运行中事件循环时走线程路径。

    在 ``asyncio.run`` 内调用 ``spec.run``：此时 ``asyncio.get_running_loop`` 存在，
    异步匹配协程必须由独立线程的一次性循环跑完并把结果回传，不得炸在事件循环上。
    模型调用整体用 mock 替换，不发真实网络请求。
    """
    from types import SimpleNamespace

    from app.services.actions.domains import match_tools as match_domain
    from app.services.apply._match import latest_match
    from app.services.job.job_match import local_match_result

    client.put(
        "/api/profile",
        json={"name": "张三", "summary": "三年后端开发经验", "educations": []},
    )
    db_session.expire_all()

    job = Job(title="后端开发工程师", company="示例公司", description="负责高并发服务与接口设计")
    db_session.add(job)
    db_session.commit()
    db_session.refresh(job)

    monkeypatch.setattr(
        match_domain,
        "get_llm_config",
        lambda _db: SimpleNamespace(base_url="https://example.com", model="test-model"),
    )
    monkeypatch.setattr(match_domain, "create_provider", lambda _cfg: object())

    async def fake_analyze(_provider, job_input, _profile_text, _resume_text):
        return local_match_result(job_input)

    monkeypatch.setattr(match_domain, "analyze_match_with_retry", fake_analyze)

    spec = _spec("analyze_job_match")

    async def _run_in_loop():
        return spec.run(db_session, spec.input_model(job_id=job.id))

    outcome = asyncio.run(_run_in_loop())

    assert outcome.changed is True
    assert "%" not in outcome.text
    stored = latest_match(db_session, job.id)
    assert stored is not None
    assert stored.model == "test-model"


# ----------------------------- 写入工具 -----------------------------


def test_create_interview_review_persists_and_preview(db_session):
    spec = _spec("create_interview_review")
    payload = spec.input_model(**REVIEW_PAYLOAD)
    preview = spec.preview(db_session, payload)
    assert preview.target
    assert preview.changes

    outcome = spec.run(db_session, payload)
    assert outcome.changed is True
    assert outcome.data["id"]
    assert outcome.data["job_title"] == "后端开发工程师"


def test_update_referral_only_covers_given_fields(db_session):
    referral = create_referral(
        db_session,
        ReferralCreate(company="示例公司", referrer_name="张三", status="active"),
    )
    spec = _spec("update_referral")
    payload = spec.input_model(referral_id=referral.id, status="submitted", referral_code="NC-123")
    preview = spec.preview(db_session, payload)
    assert preview.target and preview.changes

    outcome = spec.run(db_session, payload)
    assert outcome.changed is True
    assert outcome.data["status"] == "submitted"
    assert outcome.data["referral_code"] == "NC-123"

    with pytest.raises(ActionError) as info:
        spec.run(db_session, spec.input_model(referral_id=999999, status="closed"))
    assert info.value.code == "not_found"


def test_create_resume_version_persists_and_missing_404(db_session):
    record = ResumeRecord(title="版本快照简历")
    db_session.add(record)
    db_session.commit()
    db_session.refresh(record)

    spec = _spec("create_resume_version")
    payload = spec.input_model(resume_id=record.id, name="首轮修改", change_summary="补充项目指标")
    preview = spec.preview(db_session, payload)
    assert preview.target and preview.changes

    outcome = spec.run(db_session, payload)
    assert outcome.changed is True
    assert outcome.data["name"] == "首轮修改"

    with pytest.raises(ActionError) as info:
        spec.run(db_session, spec.input_model(resume_id=999999, name="缺失简历"))
    assert info.value.code == "not_found"


def test_restore_resume_version_conflict_and_missing(db_session):
    record = ResumeRecord(title="恢复版本简历")
    db_session.add(record)
    db_session.commit()
    db_session.refresh(record)

    create_spec = _spec("create_resume_version")
    first = create_spec.run(
        db_session,
        create_spec.input_model(resume_id=record.id, name="基线版本"),
    )
    version_id = first.data["id"]

    restore_spec = _spec("restore_resume_version")
    payload = restore_spec.input_model(
        resume_id=record.id, version_id=version_id, expected_revision=999
    )
    preview = restore_spec.preview(db_session, payload)
    assert preview.target and preview.changes

    with pytest.raises(ActionError) as info:
        restore_spec.run(db_session, payload)
    assert info.value.code == "conflict"

    with pytest.raises(ActionError) as info:
        restore_spec.run(
            db_session, restore_spec.input_model(resume_id=999999, version_id=version_id)
        )
    assert info.value.code == "not_found"


def test_share_package_preview_and_missing_resume_404(db_session):
    spec = _spec("create_share_package")
    payload = spec.input_model(resume_id=999999, permission="read_only", include_photo=False)
    preview = spec.preview(db_session, payload)
    assert preview.target and preview.changes

    with pytest.raises(ActionError) as info:
        spec.run(db_session, payload)
    assert info.value.code == "not_found"
