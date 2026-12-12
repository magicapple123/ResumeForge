# SPDX-License-Identifier: Apache-2.0
"""Q-36：HR 活跃度预筛的端到端计数（假 provider 证明过滤发生在模型调用之前）。"""

from __future__ import annotations

import json

import pytest
from app.schemas.setting import LLMConfig
from app.services.job.job_match_batch import BatchMatchInput, run_batch_match


def _match_reply(evidence: str) -> str:
    """一份能过 schema、只由 ``evidence`` 决定能否过证据核对的最小匹配结论。"""
    return json.dumps(
        {
            "hard_conditions": [],
            "core_abilities": [
                {
                    "label": "熟悉 Python",
                    "jd_quote": "",
                    "status": "matched",
                    "evidence": evidence,
                }
            ],
            "bonus_items": [],
            "hard_gate": "unknown",
            "admission": "needs_confirm",
            "advice": "",
            "notes": [],
        },
        ensure_ascii=False,
    )


def _hr_input(job_id: int, hr_active_time: str = "", hr_active: str = ""):
    return BatchMatchInput(
        job_id=job_id,
        job_title="后端开发",
        company="示例公司",
        payload={"title": "后端开发", "requirements": "熟悉 Python"},
        profile_text='{"summary":"Python 后端开发"}',
        resume_text="",
        existing_result=None,
        existing_model="",
        hr_active_time=hr_active_time,
        hr_active=hr_active,
    )


class _CountingProvider:
    """记下被调了几次；按顺序吐出预设匹配结论 JSON。"""

    def __init__(self, replies: list[str]) -> None:
        self.replies = replies
        self.calls = 0

    async def chat(self, _messages, thinking=False):  # noqa: ARG002 - 接口对齐
        self.calls += 1
        return self.replies[min(self.calls, len(self.replies)) - 1]


def _configured_config() -> LLMConfig:
    return LLMConfig(base_url="https://model.example/v1", model="test-model")


@pytest.mark.asyncio
async def test_stale_hr_jobs_are_skipped_before_model_call(monkeypatch):
    """一半岗位 HR 长期未活跃 → 不进模型；假 provider 计数证明调用次数。"""
    from app.services.job import job_match_batch

    replies = [_match_reply("Python")] * 4
    provider = _CountingProvider(replies)
    monkeypatch.setattr(job_match_batch, "create_provider", lambda _config: provider)

    inputs = [
        _hr_input(1, "今日活跃"),
        _hr_input(2, "3日内活跃"),
        _hr_input(3, "2周内活跃"),
        _hr_input(4, "2个月前活跃"),
    ]
    run = await run_batch_match(inputs, _configured_config())

    # 前 3 条在 30 天阈值内放行；第 4 条（60 天未活跃）被预筛拦下。
    assert provider.calls == 3
    by_id = {item.job_id: item for item in run.items}
    assert by_id[1].analysis_source == "new"
    assert by_id[4].analysis_source == "local"
    assert by_id[4].status == "completed"
    assert "未活跃" in by_id[4].result.notes[0]


@pytest.mark.asyncio
async def test_threshold_zero_only_keeps_fresh_active(monkeypatch):
    """反证：阈值设 0 天，只有近期刚活跃的岗位进模型，调用数随之变化。"""
    from app.services.job import job_match_batch

    replies = [_match_reply("Python")] * 4
    provider = _CountingProvider(replies)
    monkeypatch.setattr(job_match_batch, "create_provider", lambda _config: provider)

    inputs = [
        _hr_input(1, "今日活跃"),
        _hr_input(2, "3日内活跃"),
        _hr_input(3, "2周内活跃"),
        _hr_input(4, "2个月前活跃"),
    ]
    run = await run_batch_match(inputs, _configured_config(), hr_active_days=0)

    # 阈值 0：只有「今日活跃」(0 天) 放行，其余三条全部拦下。
    assert provider.calls == 1
    by_id = {item.job_id: item for item in run.items}
    assert by_id[1].analysis_source == "new"
    assert by_id[2].analysis_source == "local"


def test_build_batch_inputs_attaches_latest_hr_signal(db_session):
    """输入层从 job_seen 最新一条采样带出 HR 活跃信号（供预筛层读取）。"""
    from app.models.job import JOB_STATUS_OPEN, Job
    from app.models.job_seen import JobSeen
    from app.services.job.job_match_batch import build_batch_inputs
    from app.services.profile.entry_store import upsert_entry

    upsert_entry(db_session, "basic_info", values={"basic_info.name": "张示例"})
    upsert_entry(db_session, "summary", values={"summary.content": "Python 后端开发"})
    job = Job(
        title="后端开发",
        company="示例公司",
        status=JOB_STATUS_OPEN,
        description="负责服务开发",
        requirements="熟悉 Python",
    )
    db_session.add(job)
    db_session.commit()
    db_session.refresh(job)
    db_session.add_all(
        [
            JobSeen(
                job_id=job.id,
                source_url="https://example.com",
                title=job.title,
                company=job.company,
                hr_active_time="2个月前活跃",
            ),
            JobSeen(
                job_id=job.id,
                source_url="https://example.com",
                title=job.title,
                company=job.company,
                hr_active_time="3日内活跃",
            ),
        ]
    )
    db_session.commit()

    inputs = build_batch_inputs(db_session, [job], force=False)
    # 取最新一条采样的活跃时间，旧采样不得覆盖。
    assert inputs[0].hr_active_time == "3日内活跃"


@pytest.mark.asyncio
async def test_unparseable_active_text_is_allowed(monkeypatch):
    """解析失败样本默认放行：「本月活跃」读不懂，不参与过滤。"""
    from app.services.job import job_match_batch

    replies = [_match_reply("Python")] * 2
    provider = _CountingProvider(replies)
    monkeypatch.setattr(job_match_batch, "create_provider", lambda _config: provider)

    inputs = [_hr_input(1, "今日活跃"), _hr_input(2, "本月活跃")]
    run = await run_batch_match(inputs, _configured_config())

    assert provider.calls == 2
    assert all(item.analysis_source == "new" for item in run.items)
