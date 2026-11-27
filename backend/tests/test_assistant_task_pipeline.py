# SPDX-License-Identifier: Apache-2.0
"""#27 多角色编排：写前闸门、确认只写一次、事实核查拦截、会诊降级与成本可见。

这些用例守的是"能力"而不是"没崩"：

- 跑到 approval 必须**停在 waiting_approval**，且简历版本数不变（闸门 ≠ 自动写入）；
- 确认后只写一次（重复 complete + 重跑执行器不产生第二个版本）；
- fact_check 不通过 → 任务失败并指名条目，**进不了审批**；
- 会诊一路失败仍出汇总并标注缺失视角；三路全败才失败；
- 三个视角各用一个 provider 实例（复用会串 usage/budget 的账）；
- 规划期就算清模型调用次数，写进任务 params.cost 给批准前展示。
"""

from __future__ import annotations

import json

import pytest
from app.models.versions import ResumeVersion
from app.services import agent_task_service
from app.services import assistant_task_handler_common as common
from app.services import assistant_task_handler_panel as panel_module
from app.services import assistant_task_runner as runner_module
from app.services.assistant_task_handler_common import clear_all_task_state
from app.services.assistant_tools.task_planner_base import MAX_PIPELINE_TARGETS
from app.services.assistant_tools.task_planner_resume import plan_panel_review, plan_resume_pipeline
from app.services.assistant_tools.task_tools import _execution_params, _preview_task_create
from assistant_task_fixtures import create_resume, make_task

PLAN_STEPS = (
    ("拆解 JD", "analyze_jd"),
    ("逐条改写", "rewrite"),
    ("事实核查", "fact_check"),
    ("ATS 检查", "ats_check"),
    ("等你确认", "approval"),
)
APPLY_STEPS = PLAN_STEPS + (("写入", "apply"),)


class ScriptedProvider:
    """按顺序回放响应的假 provider（最后一条重复使用）。"""

    def __init__(self, responses: list[object]) -> None:
        self.responses = list(responses)
        self.calls = 0

    async def chat(self, messages, *, thinking: bool = True):  # noqa: ARG002
        self.calls += 1
        index = min(self.calls - 1, len(self.responses) - 1)
        value = self.responses[index]
        if isinstance(value, Exception):
            raise value
        return value


def _providers(monkeypatch, provider: object) -> None:
    monkeypatch.setattr(common, "provider_for_task", lambda _db: provider)


def _rewrite_responses(count: int, fact: str) -> list[str]:
    return [f"改写后的第 {index} 条，保留原数字 120。" for index in range(count)] + [fact]


def _pipeline_params(resume_id: int) -> dict:
    return {
        "resume_id": resume_id,
        "section": "",
        "instruction": "按 STAR 重写，突出量化结果",
        "job_id": 0,
        "with_greeting": False,
    }


def _versions(db_session, resume_id: int) -> int:
    db_session.expire_all()
    return db_session.query(ResumeVersion).filter(ResumeVersion.resume_id == resume_id).count()


@pytest.fixture(autouse=True)
def _reset_state():
    clear_all_task_state()
    yield
    clear_all_task_state()


def test_pipeline_stops_at_approval_without_writing(client, db_session, monkeypatch):
    resume_id = create_resume(client)
    plan = plan_resume_pipeline(db_session, _pipeline_params(resume_id))
    versions_before = _versions(db_session, resume_id)
    _providers(
        monkeypatch, ScriptedProvider(_rewrite_responses(plan.item_count, '{"unsupported":[]}'))
    )

    task = make_task(
        db_session,
        kind="resume_pipeline",
        params=_pipeline_params(resume_id),
        steps=PLAN_STEPS,
    )
    final = runner_module.run_task_once(db_session, task.id)

    # 先断言"没有写入"：闸门若被绕过，这里会精确变红（版本数 +1），而不是只看到状态不对。
    assert _versions(db_session, resume_id) == versions_before
    assert final.status == "waiting_approval", final.error
    assert final.resume_cursor == len(PLAN_STEPS) - 1
    approval_step = final.steps[-1]
    assert approval_step.status == "waiting_approval"
    preview = approval_step.output_ref["preview"]
    assert preview["count"] == plan.item_count
    assert preview["items"][0]["before"]
    assert preview["items"][0]["after"]
    assert "确认后才会写入" in preview["note"]
    assert _versions(db_session, resume_id) == versions_before


def test_confirm_writes_exactly_once(client, db_session, monkeypatch):
    resume_id = create_resume(client)
    plan = plan_resume_pipeline(db_session, _pipeline_params(resume_id))
    versions_before = _versions(db_session, resume_id)
    _providers(
        monkeypatch, ScriptedProvider(_rewrite_responses(plan.item_count, '{"unsupported":[]}'))
    )

    task = make_task(
        db_session,
        kind="resume_pipeline",
        params=_pipeline_params(resume_id),
        steps=APPLY_STEPS,
    )
    waiting = runner_module.run_task_once(db_session, task.id)
    assert waiting.status == "waiting_approval"

    agent_task_service.advance_step(db_session, task.id, len(APPLY_STEPS) - 2)
    final = runner_module.run_task_once(db_session, task.id)
    assert final.status == "done", final.error
    assert final.steps[-1].output_ref["applied"] == plan.item_count
    assert _versions(db_session, resume_id) == versions_before + 1

    # 连点两次确认 + 再跑一次执行器：步骤已完成，幂等空转，不产生第二个版本。
    agent_task_service.advance_step(db_session, task.id, len(APPLY_STEPS) - 2)
    again = runner_module.run_task_once(db_session, task.id)
    assert again.status == "done"
    assert _versions(db_session, resume_id) == versions_before + 1


def test_fact_check_blocks_approval_and_names_items(client, db_session, monkeypatch):
    resume_id = create_resume(client)
    plan = plan_resume_pipeline(db_session, _pipeline_params(resume_id))
    versions_before = _versions(db_session, resume_id)
    bad = json.dumps({"unsupported": [{"id": "item-1", "reason": "原文没有这个数字"}]})
    _providers(monkeypatch, ScriptedProvider(_rewrite_responses(plan.item_count, bad)))

    task = make_task(
        db_session,
        kind="resume_pipeline",
        params=_pipeline_params(resume_id),
        steps=PLAN_STEPS,
    )
    final = runner_module.run_task_once(db_session, task.id)

    assert final.status == "failed"
    assert "事实核查未通过" in final.error
    assert "item-1" in final.error
    assert final.resume_cursor == 2  # 停在 fact_check，没有进审批
    assert _versions(db_session, resume_id) == versions_before


def test_preview_has_bounded_size_and_keeps_item_ids(client, db_session, monkeypatch):
    resume_id = create_resume(client)
    plan = plan_resume_pipeline(db_session, _pipeline_params(resume_id))
    assert plan.item_count <= MAX_PIPELINE_TARGETS
    _providers(
        monkeypatch, ScriptedProvider(_rewrite_responses(plan.item_count, '{"unsupported":[]}'))
    )
    task = make_task(
        db_session, kind="resume_pipeline", params=_pipeline_params(resume_id), steps=PLAN_STEPS
    )
    final = runner_module.run_task_once(db_session, task.id)
    assert final.status == "waiting_approval"
    items = final.steps[-1].output_ref["preview"]["items"]
    assert all(len(item["before"]) <= 161 and len(item["after"]) <= 161 for item in items)
    assert all(item["item_id"] for item in items)


class PanelProvider:
    def __init__(self, payload: object, *, delay: float = 0.0) -> None:
        self.payload = payload
        self.delay = delay
        self.calls = 0

    async def chat(self, messages, *, thinking: bool = True):  # noqa: ARG002
        self.calls += 1
        if self.delay:
            import asyncio

            await asyncio.sleep(self.delay)
        if isinstance(self.payload, Exception):
            raise self.payload
        return json.dumps(self.payload, ensure_ascii=False)


def _panel_json(score: int) -> dict:
    return {"score": score, "verdict": "可用", "strengths": ["项目具体"], "risks": ["缺量化"]}


def _panel_task(db_session, resume_id: int):
    return make_task(
        db_session,
        kind="panel_review",
        params={"resume_id": resume_id, "focus": "整体竞争力"},
        steps=(("三路评审", "fan_out"), ("合并", "merge")),
    )


def test_panel_degrades_and_marks_missing_role(client, db_session, monkeypatch):
    resume_id = create_resume(client)
    providers = [
        PanelProvider(_panel_json(80)),
        PanelProvider(RuntimeError("第二路超时")),
        PanelProvider(_panel_json(60)),
    ]
    monkeypatch.setattr(common, "provider_for_task", lambda _db: providers.pop(0))

    final = runner_module.run_task_once(db_session, _panel_task(db_session, resume_id).id)

    assert final.status == "done", final.error
    fan_out = final.steps[0].output_ref
    assert fan_out["roles"] == 2
    assert fan_out["missing"] == ["interviewer"]
    merge = final.steps[1].output_ref
    assert merge["missing_roles"] == ["技术面试官"]


def test_panel_all_fail_is_failure_not_empty_report(client, db_session, monkeypatch):
    resume_id = create_resume(client)
    providers = [PanelProvider(RuntimeError("挂了")) for _ in range(3)]
    monkeypatch.setattr(common, "provider_for_task", lambda _db: providers.pop(0))

    final = runner_module.run_task_once(db_session, _panel_task(db_session, resume_id).id)

    assert final.status == "failed"
    assert "会诊失败" in final.error
    assert final.steps[0].status == "failed"


def test_panel_uses_one_provider_instance_per_role(client, db_session, monkeypatch):
    resume_id = create_resume(client)
    created: list[PanelProvider] = []

    def factory(_db):
        provider = PanelProvider(_panel_json(70))
        created.append(provider)
        return provider

    monkeypatch.setattr(common, "provider_for_task", factory)
    final = runner_module.run_task_once(db_session, _panel_task(db_session, resume_id).id)

    assert final.status == "done", final.error
    assert len(created) == 3
    assert len({id(provider) for provider in created}) == 3
    assert [provider.calls for provider in created] == [1, 1, 1]


def test_panel_timeout_is_degraded(client, db_session, monkeypatch):
    resume_id = create_resume(client)
    monkeypatch.setattr(panel_module, "PANEL_TIMEOUT_S", 0.05)
    providers = [
        PanelProvider(_panel_json(80)),
        PanelProvider(_panel_json(70), delay=0.5),
        PanelProvider(_panel_json(60)),
    ]
    monkeypatch.setattr(common, "provider_for_task", lambda _db: providers.pop(0))

    final = runner_module.run_task_once(db_session, _panel_task(db_session, resume_id).id)
    assert final.status == "done", final.error
    assert final.steps[0].output_ref["missing"] == ["interviewer"]


def test_pipeline_plan_reports_cost_and_params_keep_it(db_session, client):
    resume_id = create_resume(client)
    plan = plan_resume_pipeline(db_session, _pipeline_params(resume_id))
    assert plan.model_calls == plan.item_count + 1
    assert plan.est_chars > 0
    params = _execution_params("resume_pipeline", _pipeline_params(resume_id), plan)
    assert params["cost"] == {"model_calls": plan.model_calls, "est_chars": plan.est_chars}

    preview = _preview_task_create(
        db_session, {"kind": "resume_pipeline", "params": _pipeline_params(resume_id)}
    )
    assert any(change.field == "预计成本" for change in preview.changes)


def test_panel_plan_is_two_steps_and_three_calls(db_session, client):
    resume_id = create_resume(client)
    plan = plan_panel_review(db_session, {"resume_id": resume_id})
    assert len(plan.steps) == 2
    assert plan.model_calls == 3
    assert plan.kind == "panel_review"
