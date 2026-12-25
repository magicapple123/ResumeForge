# SPDX-License-Identifier: Apache-2.0
"""ISSUE-018 P1-9/P1-10/P1-11/P2-4 与 create_share_package 脱敏预览回归测试。"""

from __future__ import annotations

from types import SimpleNamespace

import pytest
from app.models.job import Job
from app.schemas.referral import ReferralCreate
from app.schemas.share_package import SharePackageCreate
from app.services.actions import ActionError, get_action
from app.services.actions.domains import share_packages as sp_domain
from app.services.assistant_tools import execute_tool, get_tool
from app.services.assistant_tools.policy import build_context
from app.services.assistant_tools.tool_discovery import (
    _tool_load_tool_schema,
    _tool_search_tools,
)
from app.services.referral_service import create_referral
from app.services.user_files import save_from_bytes

# 1x1 PNG
PNG_BYTES = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082"
)


def _ctx(**kwargs):
    return build_context(**kwargs)


# ----------------------------- P1-9 read_user_file -----------------------------


def test_read_user_file_png_jpg_blank_return_friendly_text_and_corrupt_docx_fails(db_session):
    png_id = save_from_bytes(
        db_session,
        PNG_BYTES,
        original_name="shot.png",
        mime="image/png",
        source_type="material",
        source_ref="png",
    )
    jpg_id = save_from_bytes(
        db_session,
        b"\xff\xd8\xff\xe0jpegbytes",
        original_name="pic.jpg",
        mime="image/jpeg",
        source_type="material",
        source_ref="jpg",
    )
    blank_id = save_from_bytes(
        db_session,
        b"   \n  \t",
        original_name="blank.txt",
        mime="text/plain",
        source_type="material",
        source_ref="blank",
    )
    bad_docx_id = save_from_bytes(
        db_session,
        b"PK-corrupted-not-a-real-docx",
        original_name="broken.docx",
        mime="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        source_type="material",
        source_ref="bad",
    )

    for fid in (png_id, jpg_id, blank_id):
        result = execute_tool(db_session, "read_user_file", {"file_id": fid})
        assert result.text.strip(), fid
        assert "请下载查看" in result.text, f"{fid} 未提示下载查看：{result.text}"

    with pytest.raises(ActionError) as info:
        execute_tool(db_session, "read_user_file", {"file_id": bad_docx_id})
    assert info.value.code == "invalid_request"
    assert "下载查看" not in str(info.value)  # 损坏文件不吞成「无文字」

    desc = get_tool("read_user_file").description
    assert "那张截图里的内容" not in desc
    assert "PDF/Word" in desc


# ----------------------------- P1-10 update_referral None -----------------------------


def test_update_referral_preview_shows_explicit_none_as_cleared_and_exec_matches(db_session):
    job = Job(title="目标岗位", company="甲公司", description="x")
    db_session.add(job)
    db_session.commit()
    db_session.refresh(job)
    ref = create_referral(
        db_session,
        ReferralCreate(company="甲公司", referrer_name="张三", job_id=job.id, status="active"),
    )
    db_session.query(type(ref)).filter_by(id=ref.id).update({"referral_code": "CODE-9"})
    db_session.commit()
    db_session.expire_all()

    spec = get_action("update_referral")
    payload = spec.input_model(referral_id=ref.id, job_id=None, referral_code=None)
    preview = spec.preview(db_session, payload)
    by_label = {c.field: c for c in preview.changes}
    # job_id 没有中文标签映射时用原名，断言 after 明确标清空、before 不为空
    clear_rows = [c for c in preview.changes if c.after == "（清空）"]
    assert len(clear_rows) == 2, f"两个显式 None 变更都应显示清空：{preview.changes}"
    assert all(c.field != "referral_id" for c in preview.changes)
    assert by_label["内推码"].before == "CODE-9"

    outcome = spec.run(db_session, payload)
    # 与执行端 _apply_payload 的真实归一保持一致：referral_code None→"" 清空，job_id None→NULL
    assert outcome.data["referral_code"] == ""
    assert outcome.data["job_id"] is None
    db_session.expire_all()
    reloaded = db_session.get(type(ref), ref.id)
    assert reloaded.referral_code == "" and reloaded.job_id is None


# ----------------------------- P1-11 soft-deleted Job -----------------------------


def test_soft_deleted_job_read_generate_preview_all_not_found_without_provider(
    db_session, monkeypatch
):
    from app.services.actions.domains import match_tools as mt

    job = Job(title="已删岗位", company="X", description="描述")
    db_session.add(job)
    db_session.commit()
    db_session.refresh(job)
    from datetime import UTC, datetime

    job.deleted_at = datetime.now(UTC)
    db_session.commit()

    calls: list[object] = []
    monkeypatch.setattr(mt, "create_provider", lambda cfg: calls.append(cfg))
    monkeypatch.setattr(
        mt,
        "get_llm_config",
        lambda db: calls.append("cfg") or SimpleNamespace(base_url="http://x", model="m"),
    )

    with pytest.raises(ActionError) as i1:
        get_tool("get_job_match").handler(db_session, {"job_id": job.id})
    assert i1.value.code == "not_found"

    spec = get_action("analyze_job_match")
    with pytest.raises(ActionError) as i2:
        spec.run(db_session, spec.input_model(job_id=job.id))
    assert i2.value.code == "not_found"
    with pytest.raises(ActionError) as i3:
        spec.preview(db_session, spec.input_model(job_id=job.id))
    assert i3.value.code == "not_found"
    assert calls == []


# ----------------------------- P2-4 search_tools -----------------------------


def test_search_tools_empty_query_is_group_overview_and_names_loadable(db_session):
    ctx = _ctx(relaxed=False)
    result = _tool_search_tools(db_session, {"query": "  ", "limit": 20}, ctx=ctx)
    import json

    entries = json.loads(result.text)["tools"]
    assert 1 <= len(entries) <= 10
    assert all(set(e) == {"name", "description", "group"} for e in entries)
    groups = [e["group"] for e in entries]
    assert len(groups) == len(set(groups)), "空查询概览每组应最多 1 个代表工具"
    assert len(groups) >= 4, "概览应覆盖多个常用分组而非只取前几个同组工具"
    # 概览里列出的名字都必须能被 load_tool_schema 加载（模型只按列出的名字加载）
    loaded = json.loads(
        _tool_load_tool_schema(db_session, {"names": [e["name"] for e in entries]}, ctx=ctx).text
    )
    assert loaded["refused"] == []
    assert len(loaded["loaded"]) == len(entries)


def test_search_tools_exact_name_first_and_seven_handbook_keywords_top10(db_session):
    import json

    ctx = _ctx()
    exact = json.loads(
        _tool_search_tools(db_session, {"query": "create_resume_version"}, ctx=ctx).text
    )["tools"]
    assert exact[0]["name"] == "create_resume_version"

    expected_any = {
        "匹配分析": {"get_job_match", "analyze_job_match"},
        "题库": {"get_question_bank"},
        "复盘": {"get_interview_review", "create_interview_review"},
        "版本": {"create_resume_version", "restore_resume_version"},
        "内推": {"update_referral"},
        "分享包": {"create_share_package"},
        "文件副本": {"read_user_file"},
    }
    for kw, targets in expected_any.items():
        names = {
            e["name"]
            for e in json.loads(_tool_search_tools(db_session, {"query": kw}, ctx=ctx).text)[
                "tools"
            ]
        }
        assert names & targets, f"关键词 {kw} 未命中 {targets}：{names}"


# ----------------------------- create_share_package redact_options 预览 -----------------------------


def _expected_redact_text(opts: dict[str, bool]) -> str:
    labels = [
        ("mask_name", "姓名"),
        ("mask_phone", "电话"),
        ("mask_email", "邮箱"),
        ("mask_company", "公司名"),
        ("mask_school", "学校"),
        ("mask_project", "项目名"),
        ("mask_product", "产品名"),
        ("mask_github", "GitHub"),
        ("mask_website", "个人主页"),
    ]
    active = [label for key, label in labels if opts.get(key, False)]
    return f"隐藏{'、'.join(active)}" if active else "不脱敏（保留全部信息）"


def test_share_package_preview_lists_redact_options_matching_exec_defaults(db_session, monkeypatch):
    from app.models.resume import ResumeRecord

    record = ResumeRecord(title="脱敏预览测试简历")
    db_session.add(record)
    db_session.commit()
    db_session.refresh(record)

    captured_opts: list[object] = []
    fake_pkg = SimpleNamespace(id=777)

    def fake_create(db, **kwargs):
        captured_opts.append(kwargs["redact_options"])
        return fake_pkg

    monkeypatch.setattr(sp_domain, "create_share_package", fake_create)
    monkeypatch.setattr(
        sp_domain,
        "share_package_out",
        lambda pkg: SimpleNamespace(
            id=777,
            title="t",
            resume_id=record.id,
            permission="read_only",
            files=[],
            model_dump=lambda mode="json": {"id": 777},
        ),
    )

    # 默认未传 redact_options：预览默认与执行默认一致（6 项默认遮罩，不含学校/项目/产品）
    default_spec_payload = SharePackageCreate(resume_id=record.id)
    preview = get_action("create_share_package").preview(db_session, default_spec_payload)
    redact_row = [c for c in preview.changes if c.field == "脱敏处理"]
    assert len(redact_row) == 1
    default_opts = default_spec_payload.redact_options.model_dump()
    assert redact_row[0].after == _expected_redact_text(default_opts)
    assert "姓名" in redact_row[0].after and "学校" not in redact_row[0].after

    # 显式组合（全 False + 只开学校/姓名关闭）
    custom_opts = {
        "mask_name": False,
        "mask_phone": False,
        "mask_email": False,
        "mask_company": False,
        "mask_school": True,
        "mask_project": False,
        "mask_product": False,
        "mask_github": False,
        "mask_website": False,
    }
    for opts in (custom_opts, {k: False for k in custom_opts}):
        p2 = SharePackageCreate(resume_id=record.id, redact_options=opts)
        row2 = [
            c
            for c in get_action("create_share_package").preview(db_session, p2).changes
            if c.field == "脱敏处理"
        ][0]
        assert row2.after == _expected_redact_text(opts)
        get_action("create_share_package").run(db_session, p2)

    get_action("create_share_package").run(db_session, default_spec_payload)
    assert len(captured_opts) == 3, f"执行端应收到 3 次脱敏参数，实际 {len(captured_opts)}"
    # 顺序与 run 调用顺序一致：custom_opts（只开学校）→ 全 False → 默认
    assert captured_opts[0].mask_school is True and captured_opts[0].mask_name is False
    assert not any(getattr(captured_opts[1], key) for key, _ in sp_domain._REDACT_LABELS), (
        "全 False 脱敏参数应全部 False"
    )
    assert captured_opts[2].mask_name is True and captured_opts[2].mask_school is False
