# SPDX-License-Identifier: Apache-2.0
"""Q-10 面试域 handler（#12 轮次 / #13 改答 / #27 题目分析）。

与 ``test_ai_task_handlers_q10.py`` 同一口径：
- 成功用例断言**结果真的交回了** ``result_ref``，且业务表（面试消息）真的落了库；
- 取消用例让模型调用**挂住**（而不是在检查点上等），只有经 ``ctx.drive`` 跨线程取消
  才能打断它；取消后还要确认候选人回答被标成 ``interrupted``（用户消息**不删**）。

#15 深挖与 #28 转写的用例在 ``test_ai_task_handlers_drill_transcribe.py``（行数预算）。

反证：把 handler 里的 ``ctx.drive(...)`` 换成 ``asyncio.run``，挂起的模型调用无法被
跨线程打断，``_cancel_and_wait`` 在 5s 内拿不到 ``canceled`` → 用例变红。
"""

from __future__ import annotations

from app.models.ai_task import (
    AI_TASK_KIND_INTERVIEW_QUESTION_ANALYSIS,
    AI_TASK_KIND_INTERVIEW_REVISE,
    AI_TASK_KIND_INTERVIEW_TURN,
)
from app.models.interview import InterviewMessage
from app.models.job import Job
from tests.ai_task_interview_support import (
    _cancel_and_wait,
    _configured,
    _create_task,
    _HangingProvider,
    _JsonProvider,
    _reset_runner,  # noqa: F401 - pytest 通过模块命名空间发现 autouse fixture
    _session,
    _wait,
    _wait_progress,
    _wait_thread_exited,
)

# ===== #12 一轮问答 =====


def test_interview_turn_handler_persists_reply_in_messages(monkeypatch, client, db_session):
    session = _session(db_session)
    _configured(
        monkeypatch,
        _JsonProvider(
            {
                "question": "你刚才提到的缓存击穿怎么处理？",
                "feedback": "回答结构清楚",
                "done": False,
            }
        ),
    )

    task_id = _create_task(
        client,
        AI_TASK_KIND_INTERVIEW_TURN,
        {"session_id": session.id, "content": "我负责过订单系统的读写分离。"},
        "面试一轮",
    )
    done = _wait(client, task_id, "succeeded")

    result = done["result_ref"]
    assert result["feedback"] == "回答结构清楚"
    assert result["finished"] is False and result["needs_report"] is False
    # 结果里的会话已经是「候选人回答 + 面试官回应」两条。
    contents = [item["content"] for item in result["session"]["messages"]]
    assert "我负责过订单系统的读写分离。" in contents
    assert "你刚才提到的缓存击穿怎么处理？" in contents

    # 真的写进了消息表：切页回来读会话就能看到完整这一轮。
    db_session.expire_all()
    replies = [
        item
        for item in db_session.query(InterviewMessage)
        .filter(InterviewMessage.session_id == session.id, InterviewMessage.role == "interviewer")
        .all()
    ]
    assert [item.content for item in replies] == [
        "请先做自我介绍",
        "你刚才提到的缓存击穿怎么处理？",
    ]
    assert replies[-1].context["feedback"] == "回答结构清楚"


def test_interview_turn_handler_cancel_marks_answer_interrupted(monkeypatch, client, db_session):
    session = _session(db_session)
    _configured(monkeypatch, _HangingProvider())

    task_id = _create_task(
        client,
        AI_TASK_KIND_INTERVIEW_TURN,
        {"session_id": session.id, "content": "我负责过订单系统的读写分离。"},
    )
    _wait_progress(client, task_id, 5)
    _cancel_and_wait(client, task_id)
    _wait_thread_exited(task_id)

    db_session.expire_all()
    answer = (
        db_session.query(InterviewMessage)
        .filter(
            InterviewMessage.session_id == session.id,
            InterviewMessage.role == "user",
        )
        .one()
    )
    # 用户那条回答**不删**，只标 interrupted：界面因此能给出「重新回答」。
    assert answer.status == "interrupted"
    # 面试官那句回应一条都没有写（这一轮真的停在这一步）。
    assert (
        db_session.query(InterviewMessage)
        .filter(InterviewMessage.session_id == session.id, InterviewMessage.role == "interviewer")
        .count()
        == 1
    )


# ===== #13 复盘「修改回答」 =====


def test_interview_revise_handler_replaces_stale_reply(monkeypatch, client, db_session):
    session = _session(
        db_session,
        messages=[
            ("interviewer", "请先做自我介绍"),
            ("user", "原来的回答"),
            ("interviewer", "旧问题"),
        ],
        rounds=6,
    )
    stale = (
        db_session.query(InterviewMessage)
        .filter(InterviewMessage.session_id == session.id, InterviewMessage.role == "user")
        .one()
    )
    _configured(
        monkeypatch,
        _JsonProvider(
            {"question": "换个角度：你如何验证这个指标？", "feedback": "这次更具体", "done": False}
        ),
    )

    task_id = _create_task(
        client,
        AI_TASK_KIND_INTERVIEW_REVISE,
        {"session_id": session.id, "message_id": stale.id, "content": "改过的回答"},
        "改文字重问",
    )
    done = _wait(client, task_id, "succeeded")

    result = done["result_ref"]
    assert result["feedback"] == "这次更具体"
    db_session.expire_all()
    interviewer = [
        item.content
        for item in db_session.query(InterviewMessage)
        .filter(InterviewMessage.session_id == session.id, InterviewMessage.role == "interviewer")
        .order_by(InterviewMessage.id)
        .all()
    ]
    # 旧回应被作废，只留下新生成的那一条（同一轮不会出现两个问题）。
    assert interviewer == ["请先做自我介绍", "换个角度：你如何验证这个指标？"]
    user = (
        db_session.query(InterviewMessage)
        .filter(InterviewMessage.session_id == session.id, InterviewMessage.role == "user")
        .one()
    )
    assert user.content == "改过的回答"


def test_interview_revise_handler_rejects_non_last_answer(monkeypatch, client, db_session):
    session = _session(
        db_session,
        messages=[
            ("user", "第一答"),
            ("interviewer", "第一问"),
            ("user", "第二答"),
            ("interviewer", "第二问"),
        ],
        rounds=6,
    )
    first = (
        db_session.query(InterviewMessage)
        .filter(InterviewMessage.session_id == session.id, InterviewMessage.role == "user")
        .order_by(InterviewMessage.id)
        .first()
    )
    _configured(
        monkeypatch, _JsonProvider({"question": "不该被调用", "feedback": "", "done": False})
    )

    task_id = _create_task(
        client,
        AI_TASK_KIND_INTERVIEW_REVISE,
        {"session_id": session.id, "message_id": first.id, "content": "改第一答"},
    )
    done = _wait(client, task_id, "failed")
    assert "最后" in done["error"]


# ===== #27 题目分析 =====


def test_interview_question_analysis_handler_returns_analysis(monkeypatch, client, db_session):
    job = Job(title="后端开发工程师", company="示例公司", description="负责接口开发")
    db_session.add(job)
    db_session.commit()
    db_session.refresh(job)
    _configured(
        monkeypatch,
        _JsonProvider(
            {
                "framework": "先讲背景，再讲取舍",
                "key_points": ["数据量", "一致性"],
                "follow_up": ["怎么验证"],
                "pitfalls": ["只讲结果"],
            }
        ),
    )

    task_id = _create_task(
        client,
        AI_TASK_KIND_INTERVIEW_QUESTION_ANALYSIS,
        {"question": "说说你做过的高并发系统", "job_id": job.id},
        "答题思路",
    )
    done = _wait(client, task_id, "succeeded")

    analysis = done["result_ref"]["analysis"]
    assert analysis["question"] == "说说你做过的高并发系统"
    assert analysis["framework"] == "先讲背景，再讲取舍"
    assert analysis["key_points"] == ["数据量", "一致性"]


# ===== 注册表 =====


def test_interview_kinds_are_registered():
    from app.services.ai_task_registry import get_ai_task_handler

    for kind in (
        AI_TASK_KIND_INTERVIEW_TURN,
        AI_TASK_KIND_INTERVIEW_REVISE,
        AI_TASK_KIND_INTERVIEW_QUESTION_ANALYSIS,
    ):
        assert get_ai_task_handler(kind) is not None, kind
