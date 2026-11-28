# SPDX-License-Identifier: Apache-2.0
"""#32：Agent 任务到终态才发通知（完成 / 失败各一条；取消不发；重复不重复发）。

口径（台账 #32 已定）：

- **终态才发**（done / failed），步骤级不发——6 步任务发 6 条通知，用户第一件事就是关掉它；
- **取消不发**：``cancelled`` 是用户自己点的，不需要再告诉他自己点了；
- **重复扫描不重复发**：``dedupe_key = agent_task:{id}:{status}``，靠 ``notification``
  的唯一索引兜住"条件写幂等返回 / 执行器与 API 都走到同一步"这类重复；
- **点击跳任务卡**：``deep_link`` 与 ``assistant_tools.task_tools.TASK_LINK`` 逐字一致。

用 ``client``（真实 REST）+ ``db_session``（直接读业务行）组合断言"库里到底几行"，
不只断言接口回显。
"""

from __future__ import annotations

import pytest
from app.models.notification import (
    NOTIFICATION_SEVERITY_INFO,
    NOTIFICATION_SEVERITY_WARNING,
    NOTIFICATION_TYPE_AGENT_TASK,
    Notification,
)
from app.services import agent_task_notify, agent_task_service
from app.services.assistant_tools.task_tools import TASK_LINK


def _create(client, steps, *, title="整理岗位并改写简历", **extra):
    payload = {"title": title, "steps": steps, "source": "manual", **extra}
    response = client.post("/api/agent-tasks", json=payload)
    assert response.status_code == 201, response.text
    return response.json()


def _start(client, task_id):
    response = client.post(f"/api/agent-tasks/{task_id}/start")
    assert response.status_code == 200, response.text
    return response.json()


def _complete(client, task_id, step_index, **body):
    return client.post(f"/api/agent-tasks/{task_id}/steps/{step_index}/complete", json=body)


def _rows(db):
    """当前库里的通知行（新→旧按 id 升序；测试库里只有本用例的行）。"""
    db.expire_all()
    return db.query(Notification).order_by(Notification.id.asc()).all()


def _terminal_rows(db):
    db.expire_all()
    return (
        db.query(Notification)
        .filter(Notification.dedupe_key.like("agent_task:%"))
        .order_by(Notification.id.asc())
        .all()
    )


# ===== 完成 =====


def test_done_task_writes_one_info_row(client, db_session):
    """1 步任务完成 → 一条 inbox 行：info / 带结果摘要 / 跳任务卡。"""
    task = _create(client, ["从链接导入岗位"])
    task_id = task["id"]
    _start(client, task_id)
    assert _complete(client, task_id, 0).status_code == 200

    rows = _terminal_rows(db_session)
    assert len(rows) == 1
    row = rows[0]
    assert row.type == NOTIFICATION_TYPE_AGENT_TASK
    assert row.severity == NOTIFICATION_SEVERITY_INFO
    assert row.title == "整理岗位并改写简历已完成"
    assert row.body == "共 1 步已完成：从链接导入岗位"
    assert row.deep_link == "/"
    assert row.dedupe_key == f"agent_task:{task_id}:done"
    # 未读：铃铛上要能看到它（不是"记了一条没人知道的日志"）。
    assert row.read_at is None


def test_done_task_body_counts_all_steps(client, db_session):
    """正文是"共 N 步 + 最后一步"，不是"最后一步"（否则看不出这一轮干了多少）。"""
    task = _create(client, ["读取简历", "改写 3 条内容", "保存并留撤销点"])
    task_id = task["id"]
    _start(client, task_id)
    for index in range(3):
        assert _complete(client, task_id, index).status_code == 200

    row = _terminal_rows(db_session)[0]
    assert row.body == "共 3 步已完成：保存并留撤销点"


def test_kind_noun_is_used_as_notification_subject(client, db_session):
    """带 ``params.kind`` 的任务用类型名词当主语（"岗位导入已完成"），不露出内部 kind。"""
    task = _create(
        client,
        ["打开链接并解析岗位列表", "去重后写入岗位广场"],
        title="从链接导入岗位（最多 10 条）",
        params={"kind": "job_import", "limit": 10},
    )
    task_id = task["id"]
    _start(client, task_id)
    for index in range(2):
        assert _complete(client, task_id, index).status_code == 200

    row = _terminal_rows(db_session)[0]
    assert row.title == "岗位导入已完成"
    assert "job_import" not in row.title
    assert "job_import" not in row.body


# ===== 失败 =====


def test_failed_task_writes_one_warning_row(client, db_session):
    """失败 → warning + 错误首行当摘要（用户要知道"为什么没成"）。"""
    task = _create(client, ["抓取岗位详情", "写入岗位广场"])
    task_id = task["id"]
    _start(client, task_id)
    agent_task_service.fail(db_session, task_id, "抓取超时，已重试 3 次\n仍失败")

    rows = _terminal_rows(db_session)
    assert len(rows) == 1
    assert rows[0].severity == NOTIFICATION_SEVERITY_WARNING
    assert rows[0].title == "整理岗位并改写简历失败"
    # 只取首行：多行错误塞进通知正文会把铃铛撑成一整段日志。
    assert rows[0].body == "抓取超时，已重试 3 次"
    assert rows[0].dedupe_key == f"agent_task:{task_id}:failed"


def test_failed_twice_keeps_a_single_row(client, db_session):
    """重复标记失败（重试/并发）只留一行：dedupe_key 生效。"""
    task = _create(client, ["抓取岗位详情"])
    task_id = task["id"]
    _start(client, task_id)
    agent_task_service.fail(db_session, task_id, "抓取超时")
    agent_task_service.fail(db_session, task_id, "抓取超时")

    assert len(_terminal_rows(db_session)) == 1


# ===== 不发的情况 =====


def test_cancelled_task_sends_nothing(client, db_session):
    """取消不发（用户自己点的）；也没有"步骤级"通知。"""
    task = _create(client, ["读取岗位", "生成打招呼语"])
    task_id = task["id"]
    _start(client, task_id)
    assert _complete(client, task_id, 0).status_code == 200
    assert client.post(f"/api/agent-tasks/{task_id}/cancel").status_code == 200

    assert _rows(db_session) == []


def test_non_terminal_task_sends_nothing(client, db_session):
    """draft / running 不是终态：``notify_task_terminal`` 直接返回 None，不写行。"""
    task = _create(client, ["读取岗位", "生成打招呼语"])
    task_id = task["id"]
    draft = agent_task_service.get_task(db_session, task_id)
    assert agent_task_notify.notify_task_terminal(db_session, draft) is None

    running = _start(client, task_id)
    assert running["status"] == "running"
    current = agent_task_service.get_task(db_session, task_id)
    assert agent_task_notify.notify_task_terminal(db_session, current) is None

    assert _rows(db_session) == []


def test_paused_task_sends_nothing(client, db_session):
    """暂停不是终态：用户回来还要继续，提前通知"完成"是假消息。"""
    task = _create(client, ["读取岗位", "生成打招呼语"])
    task_id = task["id"]
    _start(client, task_id)
    assert client.post(f"/api/agent-tasks/{task_id}/pause").status_code == 200

    paused = agent_task_service.get_task(db_session, task_id)
    assert agent_task_notify.notify_task_terminal(db_session, paused) is None
    assert _rows(db_session) == []


# ===== 幂等 / 不重复打扰 =====


def test_repeated_terminal_notification_keeps_one_row(client, db_session):
    """再次扫描/再次调用同一个终态 → 仍只有一行（唯一索引兜住）。"""
    task = _create(client, ["从链接导入岗位"])
    task_id = task["id"]
    _start(client, task_id)
    assert _complete(client, task_id, 0).status_code == 200
    # 幂等的第二次完成（同一步）不会让通知长出第二行。
    assert _complete(client, task_id, 0).status_code == 200
    done = agent_task_service.get_task(db_session, task_id)
    agent_task_notify.notify_task_terminal(db_session, done)
    db_session.commit()

    assert len(_terminal_rows(db_session)) == 1


def test_waiting_notification_and_terminal_notification_coexist(client, db_session):
    """等待确认与终态是两条独立事件（dedupe_key 不同），互不覆盖。"""
    task = _create(client, ["等待确认", "执行写入"])
    task_id = task["id"]
    _start(client, task_id)
    assert client.post(f"/api/agent-tasks/{task_id}/steps/0/wait-approval").status_code == 200
    assert _complete(client, task_id, 0).status_code == 200
    assert _complete(client, task_id, 1).status_code == 200

    keys = {row.dedupe_key for row in _rows(db_session)}
    assert keys == {f"agent-task-waiting:{task_id}:0", f"agent_task:{task_id}:done"}


# ===== 旁路：通知写不进去不能拖垮终态 =====


def test_notification_failure_does_not_block_task_completion(client, db_session, monkeypatch):
    """emit 抛错时任务仍然是 done（通知是旁路，不是完成的前置条件）。"""

    def _boom(*args, **kwargs):
        raise RuntimeError("inbox 写不进去")

    monkeypatch.setattr(agent_task_notify, "emit", _boom)
    task = _create(client, ["从链接导入岗位"])
    task_id = task["id"]
    _start(client, task_id)
    assert _complete(client, task_id, 0).status_code == 200

    assert agent_task_service.get_task(db_session, task_id).status == "done"
    assert _rows(db_session) == []


def test_failure_notification_failure_does_not_block_fail(client, db_session, monkeypatch):
    """``fail`` 同样：写不进通知也要把任务落到 failed（否则任务永远停在 running）。"""
    task = _create(client, ["抓取岗位详情"])
    task_id = task["id"]
    _start(client, task_id)

    def _boom(*args, **kwargs):
        raise RuntimeError("inbox 写不进去")

    monkeypatch.setattr(agent_task_notify, "emit", _boom)
    failed = agent_task_service.fail(db_session, task_id, "抓取超时")

    assert failed.status == "failed"
    assert _rows(db_session) == []


# ===== 跳转目标 =====


def test_deep_link_points_at_the_task_card_route():
    """跳转目标必须与任务卡的链接常量一致（改路由要同时改两处，否则点了落在空页）。"""
    assert agent_task_notify.TERMINAL_DEEP_LINK == TASK_LINK == "/"


@pytest.mark.parametrize(
    ("kind", "noun"),
    [
        ("job_import", "岗位导入"),
        ("match_batch", "批量匹配"),
        ("greeting_batch", "打招呼语生成"),
        ("resume_batch_edit", "简历批量改写"),
        ("resume_pipeline", "简历流水线"),
        ("panel_review", "多助手评审"),
    ],
)
def test_every_assistant_task_kind_has_a_human_noun(kind, noun):
    """助手侧六种 kind 都有名词：新 kind 忘了登记会在这里红。"""
    assert agent_task_notify.KIND_NOUNS[kind] == noun
