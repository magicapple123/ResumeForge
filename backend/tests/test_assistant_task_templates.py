# SPDX-License-Identifier: Apache-2.0
"""#29 首批四个编排模板：目录同源、输出契约、带引用的调研、逐题引原话的复盘。

这些用例守的是"能力"，不是"没崩"：

- 模板目录是 kind 白名单的**唯一来源**：`task_create` 的 enum、`_PLANNERS` 的键、
  工具描述里的文案必须与目录逐项相等（加模板漏一处就红）；
- 四个模板的每一步都有 handler 与输出契约（目录里出现的步骤不能被执行器漏掉）；
- 调研：没有来源的结论进不了简报（三路全无来源 → 失败且不落库），合并时编造来源编号
  的结论被丢弃；
- 复盘：没有引用用户原话的评估被丢弃（全都没有 → 失败且不写复盘历史）；
- 每个模板一条端到端（fake provider 固定输出）：断言步骤数、每步产物形状、产物落点。
"""

from __future__ import annotations

import json

import pytest
from app.models.interview_review_record import InterviewReviewRecord
from app.models.knowledge_entry import KnowledgeEntry
from app.services import assistant_task_handler_common as common
from app.services import assistant_task_runner as runner_module
from app.services.assistant_task_handler_common import clear_all_task_state
from app.services.assistant_task_handlers import HANDLERS
from app.services.assistant_task_templates import (
    PROMPTS_DIR,
    STEP_CONTRACTS,
    TEMPLATE_KINDS,
    contract_of,
    output_matches,
    render_kind_hint,
)
from app.services.assistant_tools._tools_specs_tasks import TASK_TOOLS
from app.services.assistant_tools.task_tools import (
    _PLANNERS,
    TASK_KINDS,
    build_task_plan,
)
from app.services.job.company_research_store import KNOWLEDGE_SOURCE
from assistant_task_fixtures import ScriptedProvider, create_job, create_resume, make_task

#: 四个编排模板（#29 的范围；resume_batch_edit / job_import / match_batch / greeting_batch
#: 是 18A 的批量模板，不在本文件的验收范围）。
ORCHESTRATED_KINDS = ("resume_pipeline", "panel_review", "company_research", "interview_review")

NOTES = (
    "面试官先问了我投递平台那个项目，我说把吞吐从每分钟 120 提升到 900，但没讲清楚我自己"
    "负责哪一块。后来问我为什么离开上一家，我讲了组织调整。最后让我问问题，我问了团队规模。"
)


class HandlerSource:
    """契约内联在 handler 里的步骤（#27 两个模板）：字段名必须在那份源码里找得到。"""

    files = {
        "resume_pipeline": "assistant_task_handler_pipeline.py",
        "panel_review": "assistant_task_handler_panel.py",
    }


def _providers(monkeypatch, provider: object) -> None:
    monkeypatch.setattr(common, "provider_for_task", lambda _db: provider)


def _research_json(citation: str, statement: str) -> str:
    return json.dumps(
        {
            "angle": "business",
            "claims": [{"statement": statement, "citation": citation, "confidence": "confirmed"}],
        },
        ensure_ascii=False,
    )


def _merge_json(citations: list[int], point: str = "主营企业协作 SaaS") -> str:
    return json.dumps(
        {
            "verdict": "可以投，但先补团队规模问题",
            "points": [{"point": point, "citations": citations}],
            "risks": ["公开报道出现过交付延期"],
            "unknowns": ["团队规模"],
        },
        ensure_ascii=False,
    )


def _knowledge_count(db_session) -> int:
    db_session.expire_all()
    return (
        db_session.query(KnowledgeEntry).filter(KnowledgeEntry.source == KNOWLEDGE_SOURCE).count()
    )


def _review_count(db_session) -> int:
    db_session.expire_all()
    return db_session.query(InterviewReviewRecord).count()


@pytest.fixture(autouse=True)
def _reset_state():
    clear_all_task_state()
    yield
    clear_all_task_state()


# ===== 目录同源与契约 =====


def test_catalog_is_the_only_source_of_the_kind_whitelist():
    by_name = {tool.name: tool for tool in TASK_TOOLS}
    enum = by_name["task_create"].parameters["properties"]["kind"]["enum"]

    assert enum == list(TASK_KINDS)
    assert list(TASK_KINDS) == list(TEMPLATE_KINDS)
    # 目录里每个 kind 都必须有规划器：加目录项不加 planner 会让"模型选得到但建不出来"。
    assert set(_PLANNERS) == set(TEMPLATE_KINDS)
    # 每个目录项都要出现在描述文案里（模型才知道这个 kind 该填什么参数、花几次调用）。
    hint = render_kind_hint()
    for kind in TEMPLATE_KINDS:
        assert kind in hint


def test_every_planned_step_has_a_handler_and_a_contract(client, db_session):
    resume_id = create_resume(client)
    job_id = create_job(client)
    params = {
        "resume_pipeline": {
            "resume_id": resume_id,
            "instruction": "按 STAR 重写",
            "section": "",
            "job_id": 0,
            "with_greeting": False,
        },
        "panel_review": {"resume_id": resume_id, "focus": "整体竞争力"},
        "company_research": {"company": "示例科技", "job_id": job_id, "focus": "值不值得投"},
        "interview_review": {"notes": NOTES, "job_id": job_id, "resume_id": resume_id},
    }
    expected_steps = {
        "resume_pipeline": 6,
        "panel_review": 2,
        "company_research": 2,
        "interview_review": 4,
    }

    for kind in ORCHESTRATED_KINDS:
        plan = build_task_plan(db_session, kind, params[kind])
        assert len(plan.steps) == expected_steps[kind], kind
        for _title, step_kind in plan.steps:
            assert (kind, step_kind) in HANDLERS, f"{kind}.{step_kind} 没有执行器"
            contract = contract_of(kind, step_kind)
            assert contract.output_groups, f"{kind}.{step_kind} 没有产物契约"


def test_prompt_files_state_the_same_json_field_names():
    """提示词里写死的字段名 == 契约里写死的字段名（改一处漏一处会红）。"""
    checked = 0
    for contract in STEP_CONTRACTS:
        if not contract.model_fields:
            continue
        if contract.prompt:
            path = PROMPTS_DIR / contract.prompt
            assert path.is_file(), contract.prompt
            text = path.read_text(encoding="utf-8")
        else:
            source = HandlerSource.files[contract.kind]
            text = (PROMPTS_DIR.parent.parent / "services" / source).read_text(encoding="utf-8")
        for name in contract.model_fields:
            assert name in text, f"{contract.kind}.{contract.step} 缺少字段 {name}"
        checked += 1
    assert checked >= 6  # 四个模板里调模型的步骤都过了一遍


# ===== 公司调研 =====


def test_company_research_end_to_end_writes_a_cited_brief(client, db_session, monkeypatch):
    job_id = create_job(client)
    params = {"company": "示例科技", "job_id": job_id, "focus": "值不值得投"}
    plan = build_task_plan(db_session, "company_research", params)
    provider = ScriptedProvider(
        [
            _research_json("JD", "岗位要求分布式与 Python"),
            _research_json("https://example.com/a", "主营企业协作 SaaS"),
            _research_json("https://example.com/b", "2025 年完成 B 轮融资"),
            _merge_json([2]),
        ]
    )
    _providers(monkeypatch, provider)

    task = make_task(db_session, kind="company_research", params=params, steps=plan.steps)
    final = runner_module.run_task_once(db_session, task.id)

    assert final.status == "done", final.error
    assert len(final.steps) == 2
    fan_out = final.steps[0].output_ref
    assert output_matches(contract_of("company_research", "fan_out"), fan_out)
    assert fan_out["claims"] == 3
    assert fan_out["angles"] == 3
    assert fan_out["dropped"] == 0

    merge = final.steps[1].output_ref
    assert output_matches(contract_of("company_research", "merge"), merge)
    assert merge["sources"] == 3  # JD + 两条外部来源
    assert merge["points"] == 1
    assert merge["verdict"]

    # 产物落点：知识库条目（简报道带编号引用与来源清单）。
    entry = db_session.query(KnowledgeEntry).filter(KnowledgeEntry.source == KNOWLEDGE_SOURCE).one()
    assert entry.id == merge["knowledge_id"]
    assert "示例科技" in entry.title
    assert "[2]" in entry.content and "## 参考来源" in entry.content
    assert "https://example.com/a" in entry.content


def test_company_research_refuses_claims_without_sources(client, db_session, monkeypatch):
    params = {"company": "示例科技", "job_id": 0, "focus": ""}
    plan = build_task_plan(db_session, "company_research", params)
    before = _knowledge_count(db_session)
    _providers(monkeypatch, ScriptedProvider([_research_json("", "听说这家公司很好")]))

    task = make_task(db_session, kind="company_research", params=params, steps=plan.steps)
    final = runner_module.run_task_once(db_session, task.id)

    assert final.status == "failed"
    assert "带来源的结论" in final.error
    assert final.resume_cursor == 0  # 卡在 fan_out，没进合并
    assert _knowledge_count(db_session) == before  # 一份没来源的简报都没留下


def test_company_research_merge_drops_points_with_invented_citations(
    client, db_session, monkeypatch
):
    params = {"company": "示例科技", "job_id": 0, "focus": ""}
    plan = build_task_plan(db_session, "company_research", params)
    before = _knowledge_count(db_session)
    # 合并结果只引用了不存在的 99 号来源：结论作废，整步失败（不存半份简报）。
    provider = ScriptedProvider(
        [
            _research_json("https://example.com/a", "主营企业协作 SaaS"),
            _merge_json([99]),
        ]
    )
    _providers(monkeypatch, provider)

    task = make_task(db_session, kind="company_research", params=params, steps=plan.steps)
    final = runner_module.run_task_once(db_session, task.id)

    assert final.status == "failed"
    assert "没能对上来源编号" in final.error
    assert _knowledge_count(db_session) == before


# ===== 面试复盘 =====


def _parse_json() -> str:
    return json.dumps(
        {
            "role_title": "后端开发工程师",
            "questions": [
                {"id": "q1", "text": "讲讲投递平台项目", "kind": "project"},
                {"id": "q2", "text": "为什么离开上一家", "kind": "behavioral"},
            ],
        },
        ensure_ascii=False,
    )


def _evaluate_json() -> str:
    return json.dumps(
        {
            "evaluations": [
                {
                    "question_id": "q1",
                    "score": 72,
                    "quote": "把吞吐从每分钟 120 提升到 900",
                    "signals": ["有具体指标"],
                    "missing": ["没说个人贡献"],
                },
                # 没有引用原话：按契约丢弃（没有依据的评分不写进复盘）。
                {"question_id": "q2", "score": 90, "quote": "", "signals": [], "missing": []},
            ]
        },
        ensure_ascii=False,
    )


def _weaknesses_json() -> str:
    return json.dumps(
        {
            "weaknesses": [
                {
                    "theme": "没说清个人贡献",
                    "evidence": ["q1"],
                    "impact": "面试官无法判断你的边界",
                    "fix": "每个项目先讲自己负责的那一块",
                },
                # 指不出题号：丢弃。
                {"theme": "空话主题", "evidence": [], "impact": "", "fix": ""},
            ]
        },
        ensure_ascii=False,
    )


def _practice_json() -> str:
    return json.dumps(
        {
            "drills": [
                {
                    "question": "投递平台里你个人负责哪一块？",
                    "targets": ["没说清个人贡献"],
                    "drill": "录音讲 3 遍，每遍控制在 90 秒",
                    "success_criteria": "回答里出现 2 个数字和 1 个个人决策",
                },
                # 挂不上主题：丢弃（练了也治不到病）。
                {
                    "question": "随便练练",
                    "targets": ["不存在的主题"],
                    "drill": "",
                    "success_criteria": "",
                },
            ]
        },
        ensure_ascii=False,
    )


def test_interview_review_end_to_end_saves_the_review(client, db_session, monkeypatch):
    job_id = create_job(client)
    resume_id = create_resume(client)
    params = {"notes": NOTES, "job_id": job_id, "resume_id": resume_id}
    plan = build_task_plan(db_session, "interview_review", params)
    _providers(
        monkeypatch,
        ScriptedProvider([_parse_json(), _evaluate_json(), _weaknesses_json(), _practice_json()]),
    )

    task = make_task(db_session, kind="interview_review", params=params, steps=plan.steps)
    final = runner_module.run_task_once(db_session, task.id)

    assert final.status == "done", final.error
    assert len(final.steps) == 4
    parse = final.steps[0].output_ref
    assert output_matches(contract_of("interview_review", "parse_notes"), parse)
    assert parse["questions"] == 2

    evaluate = final.steps[1].output_ref
    assert output_matches(contract_of("interview_review", "evaluate"), evaluate)
    assert evaluate["evaluated"] == 1 and evaluate["dropped"] == 1
    assert evaluate["average"] == 72.0

    weaknesses = final.steps[2].output_ref
    assert output_matches(contract_of("interview_review", "weaknesses"), weaknesses)
    assert weaknesses["themes"] == 1 and weaknesses["dropped"] == 1

    practice = final.steps[3].output_ref
    assert output_matches(contract_of("interview_review", "next_practice"), practice)
    assert practice["drills"] == 1 and practice["questions"] == 2
    assert practice["themes"] == 1

    # 产物落点：复盘历史（题数、弱项证据、练习都在里面，可在回收站删）。
    record = db_session.query(InterviewReviewRecord).one()
    assert record.id == practice["record_id"]
    assert len(record.questions) == 2
    assert record.analysis["weaknesses"][0]["evidence"] == ["q1"]
    assert record.analysis["drills"][0]["targets"] == ["没说清个人贡献"]
    assert record.suggestions[0]["issue"] == "没说清个人贡献"
    assert record.job_id == job_id and record.resume_id == resume_id


def test_interview_review_requires_quotes_from_the_user_notes(client, db_session, monkeypatch):
    params = {"notes": NOTES, "job_id": 0, "resume_id": 0}
    plan = build_task_plan(db_session, "interview_review", params)
    before = _review_count(db_session)
    bad_evaluate = json.dumps(
        {"evaluations": [{"question_id": "q1", "score": 80, "quote": ""}]},
        ensure_ascii=False,
    )
    _providers(monkeypatch, ScriptedProvider([_parse_json(), bad_evaluate]))

    task = make_task(db_session, kind="interview_review", params=params, steps=plan.steps)
    final = runner_module.run_task_once(db_session, task.id)

    assert final.status == "failed"
    assert "原话" in final.error
    assert final.resume_cursor == 1  # 停在 evaluate，没往下走
    assert _review_count(db_session) == before  # 没有依据的复盘不落库


def test_company_research_and_interview_review_are_two_and_four_step_plans(client, db_session):
    resume_id = create_resume(client)
    job_id = create_job(client)
    research = build_task_plan(
        db_session, "company_research", {"company": "示例科技", "job_id": job_id}
    )
    interview = build_task_plan(
        db_session,
        "interview_review",
        {"notes": NOTES, "job_id": job_id, "resume_id": resume_id},
    )

    assert [kind for _title, kind in research.steps] == ["fan_out", "merge"]
    assert [kind for _title, kind in interview.steps] == [
        "parse_notes",
        "evaluate",
        "weaknesses",
        "next_practice",
    ]
    # 成本在规划期就写清楚（提案卡上批准前可见）。
    assert research.model_calls == 4
    assert interview.model_calls == 4
    # 参数形状写进目录文案，模型才知道怎么填。
    assert "company" in render_kind_hint() and "notes" in render_kind_hint()
