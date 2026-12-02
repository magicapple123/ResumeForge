# SPDX-License-Identifier: Apache-2.0
"""``PATCH /api/tracker/{id}/quick-fields``：阶段说明与下一步的快速编辑（#13）。

为什么这个端点值得单独存在：``PUT /tracker/{id}`` 是**整份替换**，用户在卡片上改一句
阶段说明就要把 job_id / resume_id / channel / link / applied_at 全量回传——既会撞上
"内外简历互斥"这类整份替换才有的校验，也会用前端手里的旧快照覆盖别人刚改的字段。
本端点只碰 ``stage_note`` / ``next_action`` / ``next_action_date`` 三个字段。

钉七件事：

1. PATCH 只改这三个字段：状态、简历关联、投递渠道、关联链接、投递日期、备注、依据
   一个都不动（否则"改一句话"会顺手抹掉别人的改动）；
2. **不写 ``application_track_event``**：时间线只记阶段变化，编辑说明不是一次迁移；
3. 长度上限（stage_note 64 / next_action 255）→ 422；
4. 非法日期（``2026-02-31`` / ``09/18/2026``）→ 422；
5. 记录不存在或已软删 → 404；
6. 清空语义：三个都空 = 清掉待办信息；只有文本没有日期也合法；
7. 请求体 ``extra="forbid"`` 且三个键必填：少传一个不会被读成"清空"。
"""

from __future__ import annotations

from app.models.tracker import ApplicationTrackEvent

BASE = {
    "company": "示例科技",
    "title": "后端开发实习生",
    "status": "applied",
    "applied_at": "2026-09-18",
}

QUICK = {
    "stage_note": "一面已过",
    "next_action": "确认二面时间",
    "next_action_date": "2026-10-08",
}


def _events(db_session) -> list[tuple[str, str, str]]:
    """读事件表（``(from, to, status_date)``）。

    先 ``rollback``：这条会话可能停在创建记录时的事务快照上，不结束事务就读不到
    另一个会话（TestClient 走的那个）刚提交的数据。
    """
    db_session.rollback()
    rows = db_session.query(ApplicationTrackEvent).order_by(ApplicationTrackEvent.id).all()
    return [(row.from_status, row.to_status, row.status_date) for row in rows]


def _create(client, **overrides) -> int:
    response = client.post("/api/tracker", json={**BASE, **overrides})
    assert response.status_code == 201
    return response.json()["id"]


def test_quick_fields_are_written(client):
    track_id = _create(client)

    response = client.patch(f"/api/tracker/{track_id}/quick-fields", json=QUICK)

    assert response.status_code == 200
    assert response.json()["stage_note"] == "一面已过"
    assert response.json()["next_action"] == "确认二面时间"
    assert response.json()["next_action_date"] == "2026-10-08"
    detail = client.get(f"/api/tracker/{track_id}").json()
    assert detail["next_action"] == "确认二面时间"
    assert detail["next_action_date"] == "2026-10-08"


def test_only_the_three_quick_fields_are_touched(client):
    """其余字段必须逐字不变——整份替换的端点会把它们一起重写。"""
    track_id = _create(
        client,
        status="interview",
        note="一面约在周三下午",
        evidence="HR 邮件原文",
        channel="referral",
        link="https://jobs.example.com/a/1",
        job_id=None,
        resume_id=None,
    )
    before = client.get(f"/api/tracker/{track_id}").json()

    response = client.patch(f"/api/tracker/{track_id}/quick-fields", json=QUICK)
    assert response.status_code == 200

    after = client.get(f"/api/tracker/{track_id}").json()
    untouched = (
        "status",
        "status_date",
        "job_id",
        "resume_id",
        "external_resume_id",
        "channel",
        "link",
        "applied_at",
        "note",
        "evidence",
        "resume_title",
        "source",
        "company",
        "title",
    )
    for key in untouched:
        assert after[key] == before[key], f"{key} 不该被快速编辑改到"


def test_no_track_event_is_written(client, db_session):
    """时间线只记阶段变化：改一句说明不写事件。"""
    track_id = _create(client)
    before = _events(db_session)
    assert before == [("", "applied", "")]

    client.patch(f"/api/tracker/{track_id}/quick-fields", json=QUICK)

    assert _events(db_session) == before


def test_stage_note_over_limit_is_rejected(client):
    track_id = _create(client)

    response = client.patch(
        f"/api/tracker/{track_id}/quick-fields",
        json={**QUICK, "stage_note": "说" * 65},
    )

    assert response.status_code == 422


def test_next_action_over_limit_is_rejected(client):
    track_id = _create(client)

    response = client.patch(
        f"/api/tracker/{track_id}/quick-fields",
        json={**QUICK, "next_action": "催" * 256},
    )

    assert response.status_code == 422


def test_impossible_or_malformed_date_is_rejected(client):
    track_id = _create(client)

    for bad in ("2026-02-31", "09/18/2026", "2026-9-8"):
        response = client.patch(
            f"/api/tracker/{track_id}/quick-fields",
            json={**QUICK, "next_action_date": bad},
        )
        assert response.status_code == 422, bad


def test_missing_or_extra_key_is_rejected(client):
    """三个键必填：漏传 ``next_action`` 不能被读成"清空下一步"。"""
    track_id = _create(client)
    client.patch(f"/api/tracker/{track_id}/quick-fields", json=QUICK)

    missing = client.patch(
        f"/api/tracker/{track_id}/quick-fields",
        json={"stage_note": "一面已过", "next_action_date": ""},
    )
    assert missing.status_code == 422
    # 422 之后库里仍是旧值（不是被清空）。
    assert client.get(f"/api/tracker/{track_id}").json()["next_action"] == "确认二面时间"

    # 改状态有自己的端点（它要写事件），这里不接受 status。
    extra = client.patch(
        f"/api/tracker/{track_id}/quick-fields",
        json={**QUICK, "status": "offer"},
    )
    assert extra.status_code == 422
    assert client.get(f"/api/tracker/{track_id}").json()["status"] == "applied"


def test_clearing_all_three_fields_is_allowed(client):
    """三个都空 = 清掉这条记录的待办信息（不是校验错误）。"""
    track_id = _create(client)
    client.patch(f"/api/tracker/{track_id}/quick-fields", json=QUICK)

    response = client.patch(
        f"/api/tracker/{track_id}/quick-fields",
        json={"stage_note": "", "next_action": "", "next_action_date": ""},
    )

    assert response.status_code == 200
    detail = client.get(f"/api/tracker/{track_id}").json()
    assert detail["stage_note"] == ""
    assert detail["next_action"] == ""
    assert detail["next_action_date"] == ""


def test_text_without_date_is_allowed_and_whitespace_is_stripped(client):
    track_id = _create(client)

    response = client.patch(
        f"/api/tracker/{track_id}/quick-fields",
        json={"stage_note": "  三面已安排  ", "next_action": " 催一下 HR ", "next_action_date": ""},
    )

    assert response.status_code == 200
    detail = client.get(f"/api/tracker/{track_id}").json()
    # 尾随空格不会让"空"变成"存了一个空格"（否则空态入口就不出现了）。
    assert detail["stage_note"] == "三面已安排"
    assert detail["next_action"] == "催一下 HR"
    assert detail["next_action_date"] == ""


def test_unknown_or_deleted_track_is_not_found(client):
    assert client.patch("/api/tracker/999999/quick-fields", json=QUICK).status_code == 404

    track_id = _create(client)
    assert client.delete(f"/api/tracker/{track_id}").status_code == 204
    # 软删后与"不存在"同一口径：回收站里的记录不该还能被改。
    assert client.patch(f"/api/tracker/{track_id}/quick-fields", json=QUICK).status_code == 404
