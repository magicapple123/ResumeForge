# SPDX-License-Identifier: Apache-2.0
"""#47 证据链存活校验与复习队列。

- 证据快照 ``{kind, id}`` 读取侧附存活标记：来源已删 / 草稿 / 未知 kind 一律 ``alive=False``，
  不抛 404；形状非法条目跳过（写入侧 ``KnowledgeCreate`` 已拦过一轮）。
- 复习队列按 ``last_reviewed_at`` 走显式计时：NULL 或超过间隔到期，最久未复习优先；
  与 #29F ``review_candidates``（按 updated_at 近似陈旧）是两套概念，不要混用。
"""

from datetime import timedelta

from sqlalchemy import or_
from sqlalchemy.orm import Session

from ..models.apply import ApplyTaskItem
from ..models.interview import InterviewSession
from ..models.knowledge_entry import KnowledgeEntry
from ..models.profile import utcnow
from ..models.resume import ResumeRecord
from ..schemas.knowledge import KnowledgeEvidenceRef, KnowledgeOut
from . import trash


def _evidence_alive(db: Session, kind: str, source_id: int) -> bool:
    """单条证据引用是否仍存活；未知 kind 或记录已删/草稿一律视为失效。"""
    if kind == "interview_report":
        row = db.get(InterviewSession, source_id)
        return row is not None and not trash.is_deleted(row)
    if kind == "apply_failure":
        row = db.get(ApplyTaskItem, source_id)
        return row is not None and not trash.is_deleted(row)
    if kind == "resume_diagnosis":
        row = db.get(ResumeRecord, source_id)
        return row is not None and not trash.is_deleted(row) and not bool(row.draft)
    return False


def evidence_refs(db: Session, evidence: list[dict] | None) -> list[KnowledgeEvidenceRef]:
    """把原始证据快照附上存活标记；形状非法的条目跳过。"""
    refs: list[KnowledgeEvidenceRef] = []
    for pair in evidence or []:
        if not isinstance(pair, dict):
            continue
        kind = str(pair.get("kind") or "").strip()
        raw_id = pair.get("id")
        if not kind or not isinstance(raw_id, int) or raw_id < 1:
            continue
        refs.append(
            KnowledgeEvidenceRef(kind=kind, id=raw_id, alive=_evidence_alive(db, kind, raw_id))
        )
    return refs


def review_queue(db: Session, *, limit: int = 5, stale_days: int = 30) -> list[KnowledgeEntry]:
    """复习队列：NULL 或超过 ``stale_days`` 天没确认的条目，最久未复习优先。"""
    cutoff = utcnow() - timedelta(days=stale_days)
    return (
        db.query(KnowledgeEntry)
        .filter(
            trash.live_only(KnowledgeEntry),
            or_(
                KnowledgeEntry.last_reviewed_at.is_(None),
                KnowledgeEntry.last_reviewed_at < cutoff,
            ),
        )
        .order_by(
            KnowledgeEntry.last_reviewed_at.is_(None).desc(),
            KnowledgeEntry.last_reviewed_at.asc(),
            KnowledgeEntry.id.asc(),
        )
        .limit(max(1, limit))
        .all()
    )


def mark_reviewed(db: Session, entry: KnowledgeEntry, *, remembered: bool) -> KnowledgeEntry:
    """复习确认：记得住才重置计时；需要重写不改时间（仍留在队列，前端转去编辑）。"""
    if remembered:
        entry.last_reviewed_at = utcnow()
        db.commit()
        db.refresh(entry)
    return entry


def knowledge_out(db: Session, entry: KnowledgeEntry) -> KnowledgeOut:
    """详情视图：在 ORM 条目上附证据存活标记与复习时间。"""
    out = KnowledgeOut.model_validate(entry)
    out.evidence = evidence_refs(db, entry.evidence)
    return out


__all__ = ["evidence_refs", "knowledge_out", "mark_reviewed", "review_queue"]
