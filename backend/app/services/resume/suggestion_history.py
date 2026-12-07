# SPDX-License-Identifier: Apache-2.0
"""内部简历岗位优化建议的生成历史（Q14-B）。

历史是**只读归档**：条目基于生成那一刻的简历正文与岗位快照，不提供「采纳并修改」。
写路径只有生成成功且拿到非空建议列表时才走这里；失败 / 取消一律不落历史。

## 保留口径

每个简历 owner **单点保留最近 20 条**：新行写入后，把超出 20 条的最旧行静默删掉
（不加确认、不在 UI 各自截断）。历史表不带 ``deleted_at``，不登记回收站；简历软删
期间历史行保留在库中，恢复简历后仍可查看；简历硬删除由 FK ``CASCADE`` 连带清除。

## 404 口径

列表查询与简历详情同一判据：记录不存在、已硬删或在回收站（软删）一律 404；历史行
本身留在库里，不随 404 被清掉。
"""

from __future__ import annotations

import logging
from typing import Any

from fastapi import HTTPException
from sqlalchemy import desc
from sqlalchemy.orm import Session

from ...models.resume import ResumeRecord
from ...models.resume_suggestion_history import ResumeSuggestionHistory
from ...services import trash

logger = logging.getLogger(__name__)

#: 每个简历保留的历史条数上限（规格定稿：20 条）。
KEEP_LIMIT = 20
#: 历史列表页大小：默认 20，夹在 [1, 20]。
DEFAULT_LIST_LIMIT = 20
MAX_LIST_LIMIT = 20

_NOT_FOUND_DETAIL = "简历记录不存在或已被删除"


def _clamp_limit(limit: int | None) -> int:
    """把页大小夹进 ``[1, MAX_LIST_LIMIT]``：0 / 负数 / 脏值回落默认值。"""
    try:
        value = int(limit if limit is not None else DEFAULT_LIST_LIMIT)
    except (TypeError, ValueError):
        return DEFAULT_LIST_LIMIT
    return max(1, min(value, MAX_LIST_LIMIT))


def _trim_oldest(db: Session, resume_id: int) -> None:
    """只保留该简历最近 ``KEEP_LIMIT`` 条；超出的最旧行静默删除。"""
    rows = (
        db.query(ResumeSuggestionHistory.id)
        .filter(ResumeSuggestionHistory.resume_id == resume_id)
        .order_by(desc(ResumeSuggestionHistory.created_at), desc(ResumeSuggestionHistory.id))
        .all()
    )
    old_ids = [row[0] for row in rows[KEEP_LIMIT:]]
    if not old_ids:
        return
    db.query(ResumeSuggestionHistory).filter(ResumeSuggestionHistory.id.in_(old_ids)).delete(
        synchronize_session=False
    )


def record_internal(
    db: Session,
    *,
    resume_id: int,
    job_id: int | None,
    job_title: str,
    company: str,
    suggestions: list[dict[str, Any]],
    chars: int,
    limit: int,
    can_adopt: bool | None,
    top_section: str | None,
) -> int | None:
    """写一条建议历史并裁剪到最近 20 条；写失败只记日志，不影响本次生成结果。

    Args:
        suggestions: 已序列化成 dict 的建议条目（``ResumeSuggestion.model_dump``）。
        limit: 当前模型窗口推导的字符上限；入库列名是 ``limit_count``，API 输出映射回 ``limit``。

    Returns:
        新行 id；建议为空或写入失败时 ``None``（调用方据此跳过，不抛错）。
    """
    if not suggestions:
        return None
    row = ResumeSuggestionHistory(
        resume_id=int(resume_id),
        job_id=int(job_id) if job_id is not None else None,
        job_title=str(job_title or "")[:128],
        company=str(company or "")[:128],
        suggestions=list(suggestions),
        chars=int(chars or 0),
        limit_count=int(limit or 0),
        can_adopt=can_adopt,
        top_section=str(top_section or "")[:64] if top_section is not None else None,
    )
    try:
        db.add(row)
        db.flush()
        _trim_oldest(db, row.resume_id)
        db.commit()
        logger.info("建议历史已记录 id=%s resume_id=%s", row.id, row.resume_id)
        return int(row.id)
    except Exception:  # noqa: BLE001 - 历史是增强项：写失败不能反向破坏生成结果
        db.rollback()
        logger.warning("建议历史写入失败 resume_id=%s", resume_id, exc_info=True)
        return None


def _to_dict(row: ResumeSuggestionHistory) -> dict[str, Any]:
    """历史行 → 固定字段的响应 dict；``limit_count`` 在出口映射为 ``limit``。"""
    return {
        "id": int(row.id),
        "created_at": row.created_at.isoformat() if row.created_at else None,
        "job_id": row.job_id,
        "job_title": row.job_title or "",
        "company": row.company or "",
        "suggestions": list(row.suggestions or []),
        "chars": int(row.chars or 0),
        "limit": int(row.limit_count or 0),
        "can_adopt": row.can_adopt,
        "top_section": row.top_section,
    }


def list_internal(
    db: Session, resume_id: int, limit: int | None = DEFAULT_LIST_LIMIT
) -> list[dict[str, Any]]:
    """按 ``created_at desc, id desc`` 返回该简历的建议历史；简历不可见时 404。

    简历在回收站期间历史行仍在库中，只是列表不可见；恢复后即可查询。
    """
    record = db.get(ResumeRecord, resume_id)
    if record is None or trash.is_deleted(record):
        raise HTTPException(status_code=404, detail=_NOT_FOUND_DETAIL)
    page_size = _clamp_limit(limit)
    rows = (
        db.query(ResumeSuggestionHistory)
        .filter(ResumeSuggestionHistory.resume_id == resume_id)
        .order_by(desc(ResumeSuggestionHistory.created_at), desc(ResumeSuggestionHistory.id))
        .limit(page_size)
        .all()
    )
    return [_to_dict(row) for row in rows]


__all__ = [
    "DEFAULT_LIST_LIMIT",
    "KEEP_LIMIT",
    "MAX_LIST_LIMIT",
    "list_internal",
    "record_internal",
]
