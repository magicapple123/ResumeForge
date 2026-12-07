# SPDX-License-Identifier: Apache-2.0
"""外部简历岗位优化建议的生成历史（Q14-B，外部半侧）。

与 ``services/resume/suggestion_history.py`` 同一套口径，只是 owner 换成
``external_resume``：历史只读归档、每 owner 保留最近 20 条、不带 ``deleted_at``、
随简历硬删除 ``CASCADE`` 清除。

> 本任务只落表与服务函数；外部写入点（同步端点 / 外部改写 task handler）由 Q14b 接入，
> 这里不接外部写入链路。
"""

from __future__ import annotations

import logging
from typing import Any

from fastapi import HTTPException
from sqlalchemy import desc
from sqlalchemy.orm import Session

from ..models.external_resume import ExternalResume
from ..models.resume_suggestion_history import ExternalResumeSuggestionHistory
from . import trash

logger = logging.getLogger(__name__)

#: 每份外部简历保留的历史条数上限（与内部同一口径：20 条）。
KEEP_LIMIT = 20
DEFAULT_LIST_LIMIT = 20
MAX_LIST_LIMIT = 20

_NOT_FOUND_DETAIL = "外部简历记录不存在或已被删除"


def _clamp_limit(limit: int | None) -> int:
    """把页大小夹进 ``[1, MAX_LIST_LIMIT]``：0 / 负数 / 脏值回落默认值。"""
    try:
        value = int(limit if limit is not None else DEFAULT_LIST_LIMIT)
    except (TypeError, ValueError):
        return DEFAULT_LIST_LIMIT
    return max(1, min(value, MAX_LIST_LIMIT))


def _trim_oldest(db: Session, external_resume_id: int) -> None:
    """只保留该外部简历最近 ``KEEP_LIMIT`` 条；超出的最旧行静默删除。"""
    rows = (
        db.query(ExternalResumeSuggestionHistory.id)
        .filter(ExternalResumeSuggestionHistory.external_resume_id == external_resume_id)
        .order_by(
            desc(ExternalResumeSuggestionHistory.created_at),
            desc(ExternalResumeSuggestionHistory.id),
        )
        .all()
    )
    old_ids = [row[0] for row in rows[KEEP_LIMIT:]]
    if not old_ids:
        return
    db.query(ExternalResumeSuggestionHistory).filter(
        ExternalResumeSuggestionHistory.id.in_(old_ids)
    ).delete(synchronize_session=False)


def record_external(
    db: Session,
    *,
    external_resume_id: int,
    job_id: int | None,
    job_title: str,
    company: str,
    items: list[dict[str, Any]],
    warnings: list[str],
) -> int | None:
    """写一条外部简历建议历史并裁剪到最近 20 条；写失败只记日志。

    Returns:
        新行 id；条目为空或写入失败时 ``None``。
    """
    if not items:
        return None
    row = ExternalResumeSuggestionHistory(
        external_resume_id=int(external_resume_id),
        job_id=int(job_id) if job_id is not None else None,
        job_title=str(job_title or "")[:128],
        company=str(company or "")[:128],
        items=list(items),
        warnings=[str(value) for value in (warnings or [])],
    )
    try:
        db.add(row)
        db.flush()
        _trim_oldest(db, row.external_resume_id)
        db.commit()
        logger.info("外部建议历史已记录 id=%s resume_id=%s", row.id, row.external_resume_id)
        return int(row.id)
    except Exception:  # noqa: BLE001 - 历史是增强项：写失败不能反向破坏生成结果
        db.rollback()
        logger.warning("外部建议历史写入失败 resume_id=%s", external_resume_id, exc_info=True)
        return None


def _to_dict(row: ExternalResumeSuggestionHistory) -> dict[str, Any]:
    """历史行 → 固定字段的响应 dict。"""
    return {
        "id": int(row.id),
        "created_at": row.created_at.isoformat() if row.created_at else None,
        "job_id": row.job_id,
        "job_title": row.job_title or "",
        "company": row.company or "",
        "items": list(row.items or []),
        "warnings": list(row.warnings or []),
    }


def list_external(
    db: Session, external_resume_id: int, limit: int | None = DEFAULT_LIST_LIMIT
) -> list[dict[str, Any]]:
    """按 ``created_at desc, id desc`` 返回该外部简历的建议历史；简历不可见时 404。"""
    record = db.get(ExternalResume, external_resume_id)
    if record is None or trash.is_deleted(record):
        raise HTTPException(status_code=404, detail=_NOT_FOUND_DETAIL)
    page_size = _clamp_limit(limit)
    rows = (
        db.query(ExternalResumeSuggestionHistory)
        .filter(ExternalResumeSuggestionHistory.external_resume_id == external_resume_id)
        .order_by(
            desc(ExternalResumeSuggestionHistory.created_at),
            desc(ExternalResumeSuggestionHistory.id),
        )
        .limit(page_size)
        .all()
    )
    return [_to_dict(row) for row in rows]


__all__ = [
    "DEFAULT_LIST_LIMIT",
    "KEEP_LIMIT",
    "MAX_LIST_LIMIT",
    "list_external",
    "record_external",
]
