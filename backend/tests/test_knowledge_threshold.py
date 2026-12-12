# SPDX-License-Identifier: Apache-2.0
"""Q-27 语义检索阈值过滤：相对/绝对阈值、hidden_count 与两端反证。

判据（任务卡 Q-27）：
- 排序 → 阈值过滤 → 再 [:limit]；hidden_count 与实际过滤条数一致；
- 反证 A：相对阈值 1.0（要求与 top1 完全相等）→ 只剩 1 条；
- 反证 B：阈值 0 → 与改前条数一致（不隐藏任何候选）。
"""

from app.models.knowledge_entry import KnowledgeEntry
from app.services.knowledge_rag import hybrid_search


def _entry(db_session, **overrides) -> KnowledgeEntry:
    data = {
        "title": "条目",
        "category": "",
        "tags": [],
        "content": "",
        "source": "手动录入",
        "reason": "",
        "company": "",
        "job_id": None,
        "summary": "",
        "key_points": [],
    }
    data.update(overrides)
    entry = KnowledgeEntry(**data)
    db_session.add(entry)
    db_session.commit()
    db_session.refresh(entry)
    return entry


def _seed(db_session):
    """强命中（标题+摘要含查询词）与三条弱命中（仅正文含一个词），外加一条完全无关。"""
    strong = _entry(
        db_session,
        title="项目复盘记录",
        summary="季度复盘要点与踩坑",
        content="复盘归档",
    )
    weak_body = _entry(db_session, title="会议纪要", content="复盘要点待补")
    weak_body2 = _entry(db_session, title="行业概况", content="会议记录归档")
    weak_empty = _entry(db_session, title="123", content="记录归档")
    unrelated = _entry(db_session, title="杂项", content="无关内容")
    return strong, [weak_body, weak_body2, weak_empty], unrelated


def test_default_thresholds_hide_weak_hits_and_report_hidden_count(db_session):
    strong, weak, unrelated = _seed(db_session)

    hits, diagnostics = hybrid_search(db_session, "复盘记录", limit=20)

    ids = [hit.entry_id for hit in hits]
    assert strong.id in ids, "标题+摘要强命中应保留"
    for entry in weak:
        assert entry.id not in ids, "仅正文弱命中应被相对阈值过滤"
    assert unrelated.id not in ids, "完全未命中的条目不进候选"
    # hidden_count 与实际被过滤的弱命中条数一致。
    assert diagnostics["hidden_count"] == len(weak)


def test_proof_a_threshold_one_keeps_only_top1(db_session):
    """相对阈值 1.0：只有 top1 保留（证明阈值真的在生效，不是摆设）。"""
    strong, weak, _unrelated = _seed(db_session)

    hits, diagnostics = hybrid_search(
        db_session,
        "复盘记录",
        limit=20,
        min_relative_top=1.0,
        min_absolute_score=0.0,
    )

    assert [hit.entry_id for hit in hits] == [strong.id]
    assert diagnostics["hidden_count"] == len(weak)


def test_proof_b_threshold_zero_matches_pre_change_count(db_session):
    """阈值 0：不隐藏任何候选，条数与改前一致（过滤被完全旁路）。"""
    strong, weak, unrelated = _seed(db_session)

    hits, diagnostics = hybrid_search(
        db_session,
        "复盘记录",
        limit=20,
        min_relative_top=0.0,
        min_absolute_score=0.0,
    )

    ids = {hit.entry_id for hit in hits}
    assert strong.id in ids
    for entry in weak:
        assert entry.id in ids
    assert unrelated.id not in ids, "未命中条目仍不进候选"
    assert diagnostics["hidden_count"] == 0
