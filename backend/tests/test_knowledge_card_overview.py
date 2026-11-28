# SPDX-License-Identifier: Apache-2.0
"""#46 面试速览分桶与问答卡字段：接口与校验。

- 速览：公司调研 / 面经 / 问答卡 / 反问 四桶，每桶限 N 条，只下摘要视图；
- 问答卡：question / template 随条目落库，quiz-cards 只回有题干的条目；
- evidence 快照形状校验（存活校验归 #47）：坏形状 422，合法去重入库。
"""

from datetime import datetime, timedelta

from app.models.knowledge_entry import KnowledgeEntry
from app.services.knowledge_briefing import quiz_cards

VALID = {
    "title": "通用条目",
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


def test_overview_groups_by_category_and_tag(client):
    _create(client, title="公司调研 A", category="公司信息", company="枢云")
    _create(client, title="面经 A", category="面经")
    _create(client, title="问答卡 A", category="面试问答", question="自我介绍怎么说？")
    _create(client, title="反问 A", tags=["反问"])

    response = client.get("/api/knowledge/interview-overview")
    assert response.status_code == 200
    groups = {group["key"]: group["items"] for group in response.json()["groups"]}

    assert [item["title"] for item in groups["company_research"]] == ["公司调研 A"]
    assert [item["title"] for item in groups["interview_review"]] == ["面经 A"]
    assert [item["title"] for item in groups["quiz"]] == ["问答卡 A"]
    assert [item["title"] for item in groups["followup"]] == ["反问 A"]

    # 速览行只下摘要/要点视图，不带正文全文。
    first = groups["company_research"][0]
    assert "content" not in first
    assert first["company"] == "枢云"


def test_overview_respects_company_filter_and_bucket_limit(client):
    for index in range(4):
        _create(client, title=f"面经-{index}", category="面经", company="枢云")
    _create(client, title="别家面经", category="面经", company="曦和")

    response = client.get(
        "/api/knowledge/interview-overview", params={"company": "枢云", "limit": 2}
    )
    assert response.status_code == 200
    groups = {group["key"]: group["items"] for group in response.json()["groups"]}
    assert len(groups["interview_review"]) == 2
    # 公司过滤生效：别家公司的面经不进枢云的速览。
    assert all(item["company"] == "枢云" for item in groups["interview_review"])


def test_quiz_cards_only_return_question_entries(client):
    _create(client, title="普通笔记", category="其他")
    card = _create(
        client,
        title="深挖题卡",
        category="面试问答",
        question="讲一个你最有挑战的项目",
        template="technical",
    )

    response = client.get("/api/knowledge/quiz-cards")
    assert response.status_code == 200
    items = response.json()["items"]
    assert [item["id"] for item in items] == [card["id"]]
    assert items[0]["question"] == "讲一个你最有挑战的项目"
    assert items[0]["template"] == "technical"


def test_card_fields_persist_on_create_and_update(client):
    created = _create(
        client,
        title="行为面卡",
        question="  遇到分歧怎么处理？  ",
        template="behavioral",
        evidence=[{"kind": "interview_report", "id": 7}, {"kind": "interview_report", "id": 7}],
    )
    fetched = client.get(f"/api/knowledge/{created['id']}").json()
    assert fetched["question"] == "遇到分歧怎么处理？"
    assert fetched["template"] == "behavioral"
    # 去重后只留一条；#47 读取侧附存活标记（测试库无 id=7，故 alive=False）。
    assert fetched["evidence"] == [{"kind": "interview_report", "id": 7, "alive": False}]

    updated = client.put(
        f"/api/knowledge/{created['id']}",
        json={**VALID, "question": "新题干", "template": "project", "evidence": []},
    )
    assert updated.status_code == 200
    body = updated.json()
    assert body["question"] == "新题干"
    assert body["template"] == "project"
    assert body["evidence"] == []


def test_quiz_cards_non_shuffled_follows_updated_at_desc(db_session, client):
    created = [_create(client, title=f"序-{i}", question=f"题 {i}") for i in range(3)]
    # 人为拉开更新时间，避免同秒创建导致排序只落到 id 兜底。
    base = datetime(2026, 1, 1, 12, 0, 0)
    by_id = {
        entry.id: entry
        for entry in db_session.query(KnowledgeEntry).filter(
            KnowledgeEntry.id.in_([item["id"] for item in created])
        )
    }
    for index, item in enumerate(created):
        by_id[item["id"]].updated_at = base + timedelta(minutes=index)
    db_session.commit()

    ordered = quiz_cards(db_session, shuffle=False)
    assert [entry.id for entry in ordered] == [item["id"] for item in reversed(created)]


def test_quiz_cards_shuffle_keeps_set_and_count(db_session, client):
    for index in range(5):
        _create(client, title=f"卡 {index}", question=f"题 {index}")

    ordered = quiz_cards(db_session, shuffle=False)
    shuffled = quiz_cards(db_session, shuffle=True)

    # 不测随机性本身：只断言条数不变、集合相同。
    assert len(shuffled) == len(ordered) == 5
    assert {entry.id for entry in shuffled} == {entry.id for entry in ordered}


def test_evidence_rejects_bad_shape(client):
    bad_payloads = [
        {"kind": "", "id": 3},
        {"kind": "job", "id": 0},
        {"kind": "job", "id": "not-an-int"},
    ]
    for evidence in bad_payloads:
        response = client.post("/api/knowledge", json={**VALID, "evidence": [evidence]})
        assert response.status_code == 422, (evidence, response.text)
