# SPDX-License-Identifier: Apache-2.0
"""#47 证据链存活校验 + 复习队列：到期判定、确认重置计时、失效不 404。

- 队列：未复习（NULL）或超过间隔的条目；记得住确认后离开队列，需要重写不改时间；
- 证据：引用的业务记录已删/查不到时 ``alive=False``，读取侧不抛 404；空证据由前端标「待补」。
"""

VALID = {
    "title": "队列条目",
    "category": "其他",
    "tags": [],
    "content": "正文",
    "source": "手动录入",
}


def _create(client, **overrides):
    payload = {**VALID, **overrides}
    response = client.post("/api/knowledge", json=payload)
    assert response.status_code == 201, response.text
    return response.json()


def test_review_queue_includes_unreviewed_and_resets_on_remembered(client):
    first = _create(client, title="条目甲")
    second = _create(client, title="条目乙")

    queued = client.get("/api/knowledge/review-queue").json()
    queued_ids = [item["id"] for item in queued["items"]]
    assert queued["count"] == 2
    assert set(queued_ids) == {first["id"], second["id"]}

    # 「还记得」确认后重置计时，离开队列。
    reviewed = client.post(f"/api/knowledge/{first['id']}/review", json={"remembered": True})
    assert reviewed.status_code == 200
    assert reviewed.json()["last_reviewed_at"] is not None

    queued = client.get("/api/knowledge/review-queue").json()
    assert [item["id"] for item in queued["items"]] == [second["id"]]

    # 「需要重写」不改时间：仍留在队列，等用户去编辑。
    rewrite = client.post(f"/api/knowledge/{second['id']}/review", json={"remembered": False})
    assert rewrite.status_code == 200
    queued = client.get("/api/knowledge/review-queue").json()
    assert [item["id"] for item in queued["items"]] == [second["id"]]


def test_review_missing_entry_returns_404(client):
    response = client.post("/api/knowledge/99999/review", json={"remembered": True})
    assert response.status_code == 404


def test_deleted_evidence_is_marked_dead_without_404(client):
    entry = _create(
        client,
        title="带失效证据的条目",
        evidence=[
            {"kind": "interview_report", "id": 99999},
            {"kind": "apply_failure", "id": 99998},
            {"kind": "unknown_kind", "id": 1},
        ],
    )

    detail = client.get(f"/api/knowledge/{entry['id']}")
    assert detail.status_code == 200
    refs = detail.json()["evidence"]
    assert len(refs) == 3
    assert all(ref["alive"] is False for ref in refs)

    # 队列摘要同样带失效标记，不因为证据缺失报错。
    queued = client.get("/api/knowledge/review-queue").json()
    mine = next(item for item in queued["items"] if item["id"] == entry["id"])
    assert all(ref["alive"] is False for ref in mine["evidence"])


def test_entry_without_evidence_exposes_empty_list(client):
    entry = _create(client, title="没有证据的条目")
    detail = client.get(f"/api/knowledge/{entry['id']}").json()
    assert detail["evidence"] == []
