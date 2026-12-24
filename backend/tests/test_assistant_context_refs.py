# SPDX-License-Identifier: Apache-2.0
"""F36：用户消息 context 里的岗位/简历标题快照。

消息气泡要显示「本轮引用」，但 context 原本只有 ID——岗位改名或删除后界面只剩 `#12`。
这里守四件事：

1. 选了岗位：`job_title` / `job_company` 与 `job_id` 一起落进 metadata；
2. 只选其中一个时，另一个来源的键**不存在**（不是空串），前端据此决定不渲染那一行；
3. 对象已被删除时照旧抛错（上层转 404），不会写出半个快照；
4. 重新生成的重放只读 `job_id` / `resume_id`，多出来的展示键既不影响也不回灌。
"""

from __future__ import annotations

import pytest
from app.api.assistant_regenerate_api import AssistantRegenerateRequest, _replay_payload
from app.models.assistant import ChatMessage
from app.models.job import Job
from app.models.resume import ResumeRecord
from app.schemas.assistant import AssistantMessageCreate
from app.services.assistant.assistant_context import context_budget, load_local_context


def _seed_job(db_session, *, title: str = "用户增长运营", company: str = "示例网络科技") -> Job:
    job = Job(title=title, company=company, description="负责增长实验与渠道投放。")
    db_session.add(job)
    db_session.commit()
    db_session.refresh(job)
    return job


def _seed_resume(db_session, *, title: str = "增长运营简历") -> ResumeRecord:
    resume = ResumeRecord(title=title, content={"name": "张示例", "summary": "增长方向"})
    db_session.add(resume)
    db_session.commit()
    db_session.refresh(resume)
    return resume


def test_job_selection_snapshots_title_and_company(db_session):
    job = _seed_job(db_session)
    payload = AssistantMessageCreate(content="按这个岗位改简历。", job_id=job.id)

    _blocks, metadata = load_local_context(db_session, payload)

    assert metadata["job_id"] == job.id
    assert metadata["job_title"] == "用户增长运营"
    assert metadata["job_company"] == "示例网络科技"
    # 没选简历时不该出现简历键：前端按「键存在」决定渲染引用片。
    assert "resume_title" not in metadata


def test_resume_selection_snapshots_title(db_session):
    resume = _seed_resume(db_session)
    payload = AssistantMessageCreate(content="这份简历有什么问题？", resume_id=resume.id)

    _blocks, metadata = load_local_context(db_session, payload)

    assert metadata["resume_id"] == resume.id
    assert metadata["resume_title"] == "增长运营简历"
    assert "job_title" not in metadata
    assert "job_company" not in metadata


def test_both_selections_carry_both_snapshots(db_session):
    job = _seed_job(db_session)
    resume = _seed_resume(db_session)
    payload = AssistantMessageCreate(content="对比一下。", job_id=job.id, resume_id=resume.id)

    _blocks, metadata = load_local_context(db_session, payload)

    assert metadata["job_title"] == job.title
    assert metadata["resume_title"] == resume.title


def test_multiple_jobs_carry_indexed_blocks_and_metadata_arrays(db_session):
    """#15：一条消息关联 2 份岗位；块带序号标记，metadata 出数组并保留首值旧键。"""
    first = _seed_job(db_session, title="后端开发", company="甲公司")
    second = _seed_job(db_session, title="前端开发", company="乙公司")
    payload = AssistantMessageCreate(
        content="对比这两份岗位。",
        job_ids=[first.id, second.id],
    )

    blocks, metadata = load_local_context(db_session, payload)

    assert metadata["job_ids"] == [first.id, second.id]
    assert metadata["job_titles"] == ["后端开发", "前端开发"]
    # 旧单值键保留首值：既有 chip 与历史重放照旧可用。
    assert metadata["job_id"] == first.id
    assert metadata["job_title"] == "后端开发"
    assert metadata["job_company"] == "甲公司"
    job_blocks = [block for block in blocks if "已选岗位" in block]
    assert len(job_blocks) == 2
    assert "[已选岗位 1/2 开始]" in job_blocks[0]
    assert "[已选岗位 1/2 结束]" in job_blocks[0]
    assert "[已选岗位 2/2 开始]" in job_blocks[1]
    assert "[已选岗位 2/2 结束]" in job_blocks[1]


def test_job_ids_merged_with_legacy_job_id_and_deduplicated(db_session):
    """#15：多份数组与旧单值 job_id 合并去重，顺序保持首次出现。"""
    first = _seed_job(db_session)
    second = _seed_job(db_session)
    payload = AssistantMessageCreate(
        content="按这几个岗位看。",
        job_ids=[second.id, first.id],
        job_id=first.id,
    )

    _blocks, metadata = load_local_context(db_session, payload)

    assert metadata["job_ids"] == [second.id, first.id]
    assert metadata["job_id"] == second.id


def test_multiple_jobs_and_one_resume_merge_snapshots(db_session):
    """#15：2 岗位 + 1 简历混合场景；简历单份沿用旧块标记，标题数组齐全。"""
    first = _seed_job(db_session, title="后端开发", company="甲公司")
    second = _seed_job(db_session, title="测试开发", company="丙公司")
    resume = _seed_resume(db_session)
    payload = AssistantMessageCreate(
        content="对比岗位和这份简历。",
        job_ids=[first.id, second.id],
        resume_refs=[f"internal:{resume.id}"],
    )

    blocks, metadata = load_local_context(db_session, payload)

    assert metadata["job_ids"] == [first.id, second.id]
    assert metadata["job_titles"] == ["后端开发", "测试开发"]
    assert metadata["resume_refs"] == [f"internal:{resume.id}"]
    assert metadata["resume_titles"] == [resume.title]
    # 单份简历不出现序号标记，保持旧口径。
    assert not any("已选简历 1/1" in block for block in blocks)
    resume_blocks = [block for block in blocks if "已选简历" in block]
    assert len(resume_blocks) == 1
    assert "[已选简历开始]" in resume_blocks[0]


def test_deleted_job_still_fails_instead_of_writing_partial_snapshot(db_session):
    payload = AssistantMessageCreate(content="按这个岗位改简历。", job_id=987_654)

    with pytest.raises(ValueError, match="岗位"):
        load_local_context(db_session, payload)


def test_regenerate_replay_ignores_snapshot_keys(db_session):
    """重放只认 id：历史 context 里多出的标题键既不能顶替 id，也不能带进新请求。"""
    user_message = ChatMessage(
        conversation_id=1,
        role="user",
        content="按这个岗位改简历。",
        context={
            "job_id": 7,
            "resume_id": 9,
            "job_title": "旧标题",
            "job_company": "旧公司",
            "resume_title": "旧简历",
        },
    )

    replay = _replay_payload(user_message, AssistantRegenerateRequest())

    assert replay.job_id == 7
    assert replay.resume_id == 9
    assert "job_title" not in replay.model_dump()
    assert "resume_title" not in replay.model_dump()


# ===== T29：`resume_ref` 复合引用 =====


def _upload_external(client, content: bytes, filename: str) -> int:
    """真的上传一份外部简历（落盘 + 提取正文），返回 id。"""
    response = client.post(
        "/api/external-resumes",
        files={"file": (filename, content, "application/octet-stream")},
        data={"name": ""},
    )
    assert response.status_code == 201, response.text
    return int(response.json()["id"])


def test_internal_resume_ref_matches_the_id_channel(db_session):
    """`resume_ref=internal:N` 与只给 `resume_id=N` 得到同一份上下文与快照。"""
    resume = _seed_resume(db_session)
    by_id = load_local_context(
        db_session, AssistantMessageCreate(content="看看这份。", resume_id=resume.id)
    )
    by_ref = load_local_context(
        db_session,
        AssistantMessageCreate(content="看看这份。", resume_ref=f"internal:{resume.id}"),
    )

    assert by_ref[0][0] == by_id[0][0]
    assert by_ref[1]["resume_id"] == resume.id
    assert by_ref[1]["resume_ref"] == f"internal:{resume.id}"
    assert by_ref[1]["resume_kind"] == "internal"
    assert by_ref[1]["resume_title"] == resume.title


def test_external_resume_ref_gives_text_not_a_structured_document(client, db_session):
    external_id = _upload_external(client, "张三\n六年后端经验".encode(), "外部简历.txt")

    blocks, metadata = load_local_context(
        db_session, AssistantMessageCreate(content="分析下这份。", resume_ref=f"external:{external_id}")
    )

    assert metadata["resume_ref"] == f"external:{external_id}"
    assert metadata["resume_kind"] == "external"
    # 外部简历的 id 绝不写进 resume_id：两张表 id 会撞号。
    assert metadata["resume_id"] is None
    assert "六年后端经验" in blocks[0]


def test_external_resume_without_text_layer_gives_reason_instead_of_empty_analysis(
    client, db_session
):
    """扫描件：不能塞一段空正文让模型瞎分析，要把「为什么 + 怎么办」交给它。"""
    from tests.test_document_text import build_pdf

    external_id = _upload_external(client, build_pdf(blank=True), "扫描件.pdf")

    blocks, metadata = load_local_context(
        db_session, AssistantMessageCreate(content="分析下这份。", resume_ref=f"external:{external_id}")
    )

    assert metadata["resume_kind"] == "external"
    assert '"available": false' in blocks[0]
    assert "文字层" in blocks[0] and "怎么办" in blocks[0]


def test_resume_ref_wins_over_resume_id(db_session):
    """两个都给时以 `resume_ref` 为准：旧字段不能把用户新选的那一份顶掉。"""
    stale = _seed_resume(db_session, title="旧的那一份")
    chosen = _seed_resume(db_session, title="刚刚选的那一份")

    _blocks, metadata = load_local_context(
        db_session,
        AssistantMessageCreate(
            content="分析下这份。",
            resume_id=stale.id,
            resume_ref=f"internal:{chosen.id}",
        ),
    )

    assert metadata["resume_id"] == chosen.id
    assert metadata["resume_title"] == "刚刚选的那一份"
    assert metadata["resume_ref"] == f"internal:{chosen.id}"


# ===== #13：会话 updated_at 对外带时区序列化 =====


def test_brief_updated_at_naive_gets_utc_offset():
    from datetime import datetime

    from app.schemas.assistant import ChatConversationBrief

    brief = ChatConversationBrief(
        id=1,
        title="示例",
        pinned=False,
        favorite=False,
        created_at=datetime(2026, 11, 29, 10, 0, 0),
        updated_at=datetime(2026, 11, 29, 12, 0, 0),
    )
    assert brief.model_dump()["updated_at"] == "2026-11-29T12:00:00+00:00"


def test_brief_updated_at_aware_value_is_idempotent():
    from datetime import datetime, timedelta, timezone

    from app.schemas.assistant import ChatConversationBrief

    aware = datetime(2026, 11, 29, 12, 0, 0, tzinfo=timezone(timedelta(hours=8)))
    brief = ChatConversationBrief(
        id=1,
        title="示例",
        pinned=False,
        favorite=False,
        created_at=aware,
        updated_at=aware,
    )
    assert brief.model_dump()["updated_at"] == "2026-11-29T12:00:00+08:00"


# ===== #16：上下文预算按模型窗口自适应 =====


@pytest.mark.parametrize(
    ("window", "expected_budget"),
    [(32_000, 22_400), (128_000, 89_600), (1_000_000, 120_000), (None, 120_000)],
)
def test_context_budget_scales_with_window_and_caps(window, expected_budget):
    budget, job_budget, resume_budget = context_budget(window)

    assert budget == expected_budget
    assert job_budget == int(budget * 0.4)
    assert resume_budget == budget - job_budget


def test_small_window_splits_job_and_resume_budgets():
    budget, job_budget, resume_budget = context_budget(32_000)

    assert budget == 22_400
    assert job_budget == 8_960
    assert resume_budget == 13_440


@pytest.mark.parametrize(
    ("resume_ref", "status"),
    [("internal:987654", 404), ("external:987654", 404), ("nonsense", 422), ("internal:0", 422)],
)
def test_bad_resume_ref_fails_loudly_instead_of_falling_back(db_session, resume_ref, status):
    """写错 / 已删 → 4xx；**不静默退回 `resume_id`**（那会让用户以为用的是新的那份）。"""
    resume = _seed_resume(db_session)
    payload = AssistantMessageCreate(content="分析下这份。", resume_id=resume.id, resume_ref=resume_ref)

    with pytest.raises(ValueError) as error:
        load_local_context(db_session, payload)

    assert getattr(error.value, "status_code", None) == status
