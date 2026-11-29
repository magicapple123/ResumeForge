# SPDX-License-Identifier: Apache-2.0
"""CR-26：提醒完成/忽略后回收它生成的任务卡（单向联动）。

口径（任务书 §CR-26 + §9）：
- 只做「提醒 done/dismissed → 结束该 reminder 下未终态卡」；
- 软删提醒**不**连坐；
- 任务卡被取消**不**反写提醒状态。
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from app.models.agent_task import (
    AGENT_TASK_STATUS_CANCELLED,
    AGENT_TASK_STATUS_DRAFT,
    AGENT_TASK_STEP_STATUS_PENDING,
    AGENT_TASK_STEP_STATUS_SKIPPED,
    AgentTask,
)
from app.models.reminder import Reminder
from app.services.agent_task_events import scan_due_reminders
from app.services.agent_task_transitions import cancel

# 注入时钟：所有扫描都用它（`scan_due_reminders(now=NOW)`），但**基准值取真实的现在**。
# 这里的用例只关心"5 分钟前到期"这个**相对**关系；一旦把基准钉死在某个日期，随着真实时间
# 往前走，这条提醒就变成"很久以前就到期"——任何一次用**墙钟**跑的过期体检都会把它归档
# （`expire_stale_occurrences`：`due_at <= now - 7 天` → skipped → `close_plan_if_finished`
# → archived），于是 `test_cancelling_task_does_not_touch_reminder` 的
# `status == "active"` 偶发变成 `"archived"`（2026-11-30 实测：钉在 11-07 时已逾期 23 天，
# Linux CI 的 Python 3.11 作业撞到、3.13 恰好没撞）。`tests/test_agent_task_events.py`
# 早已按同一口径修过（那边注释记的正是同一种现象）。
NOW = datetime.now(UTC).replace(microsecond=0)
CARD_SETTING = "/api/settings/agent-task-events"


def _enable_cards(client) -> None:
    assert client.put(CARD_SETTING, json={"enabled": True}).status_code == 200


def _reminder_with_card(client, db_session, *, title: str) -> tuple[dict, AgentTask]:
    created = client.post(
        "/api/reminders",
        json={
            "title": title,
            "remind_at": (NOW - timedelta(minutes=5)).isoformat(),
            "kind": "other",
        },
    )
    assert created.status_code == 201, created.text
    db_session.expire_all()
    scan_due_reminders(db_session, now=NOW)
    db_session.expire_all()
    task = db_session.query(AgentTask).filter(AgentTask.reminder_id == created.json()["id"]).one()
    assert task.status == AGENT_TASK_STATUS_DRAFT
    return created.json(), task


def test_done_reminder_cancels_its_task_card(client, db_session):
    _enable_cards(client)
    reminder, task = _reminder_with_card(client, db_session, title="做线上测评")

    patched = client.patch(f"/api/reminders/{reminder['id']}", json={"status": "done"})
    assert patched.status_code == 200, patched.text

    db_session.expire_all()
    row = db_session.get(AgentTask, task.id)
    assert row.status == AGENT_TASK_STATUS_CANCELLED
    assert "已完成" in row.error
    assert row.finished_at is not None
    step = row.steps[0]
    assert step.status == AGENT_TASK_STEP_STATUS_SKIPPED
    # 只回收它自己的卡：提醒本身变 done，任务卡不反写任何提醒字段。
    assert db_session.get(Reminder, reminder["id"]).status == "archived"


def test_dismissed_reminder_also_cancels(client, db_session):
    _enable_cards(client)
    reminder, task = _reminder_with_card(client, db_session, title="催 HR 回复")

    patched = client.patch(f"/api/reminders/{reminder['id']}", json={"status": "dismissed"})
    assert patched.status_code == 200, patched.text

    db_session.expire_all()
    row = db_session.get(AgentTask, task.id)
    assert row.status == AGENT_TASK_STATUS_CANCELLED
    assert "忽略" in row.error


def test_soft_delete_reminder_keeps_task_card(client, db_session):
    _enable_cards(client)
    reminder, task = _reminder_with_card(client, db_session, title="留着历史的")

    assert client.delete(f"/api/reminders/{reminder['id']}").status_code == 204

    db_session.expire_all()
    assert db_session.get(AgentTask, task.id).status == AGENT_TASK_STATUS_DRAFT


def test_cancelling_task_does_not_touch_reminder(client, db_session):
    _enable_cards(client)
    reminder, task = _reminder_with_card(client, db_session, title="反向不联动")

    cancel(db_session, task.id)
    db_session.expire_all()

    assert db_session.get(AgentTask, task.id).status == AGENT_TASK_STATUS_CANCELLED
    assert db_session.get(Reminder, reminder["id"]).status == "active"


def test_patch_without_terminal_status_leaves_card_alone(client, db_session):
    _enable_cards(client)
    reminder, task = _reminder_with_card(client, db_session, title="只改备注")

    patched = client.patch(f"/api/reminders/{reminder['id']}", json={"note": "补充备注"})
    assert patched.status_code == 200, patched.text

    db_session.expire_all()
    assert db_session.get(AgentTask, task.id).status == AGENT_TASK_STATUS_DRAFT
    assert db_session.get(AgentTask, task.id).steps[0].status == AGENT_TASK_STEP_STATUS_PENDING
