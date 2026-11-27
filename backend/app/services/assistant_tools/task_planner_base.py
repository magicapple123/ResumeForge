# SPDX-License-Identifier: Apache-2.0
"""任务规划器的共享类型与参数校验（#27 拆文件后两处 planner 都要用）。

为什么单独成模块：`task_tools.py` 已接近 500 行硬闸门，新的流水线 / 会诊规划器只能
拆出去；但两边都要 `TaskPlan` 与同一套"数清楚再建任务"的参数校验，各写一份必然漂移。
本模块只放纯校验与数据类，不做任何写库动作。
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any

from sqlalchemy.orm import Session

from ...models.job import Job
from ...models.resume import ResumeRecord
from .. import trash
from ..resume import document_io
from ._shared import int_argument

#: 单任务模型调用总上限（#27 成本可见 + 有界）：超过就拒绝规划，而不是跑一半。
MAX_TASK_MODEL_CALLS = 12
#: 流水线一次最多改写的字段条数（与 handler 的 MAX_PIPELINE_ITEMS 同一口径）。
MAX_PIPELINE_TARGETS = 6


@dataclass(frozen=True)
class TaskPlan:
    """一次任务规划：预览卡与建任务共用同一份（两处各算一遍必然漂移）。"""

    kind: str
    label: str
    item_count: int
    items_label: str
    steps: tuple[tuple[str, str], ...]
    title: str
    goal: str
    #: 预计模型调用次数（0 = 纯本地步骤）。任务卡在批准前显示，避免用户以为卡住。
    model_calls: int = 0
    #: 预计输出字数（粗略量级，不承诺精确）。
    est_chars: int = 0


def text_argument(arguments: dict[str, Any], key: str, error: str, *, max_chars: int) -> str:
    value = str(arguments.get(key) or "").strip()
    if not value:
        raise ValueError(error)
    if len(value) > max_chars:
        raise ValueError(f"{error}（不能超过 {max_chars} 字）")
    return value


def int_list_argument(
    arguments: dict[str, Any], key: str, error: str, *, maximum: int
) -> list[int]:
    """把 id 列表收成"去重、保序"的正整数；空列表/非法项都显式报错。"""
    raw = arguments.get(key)
    if not isinstance(raw, (list, tuple)) or not raw:
        raise ValueError(error)
    cleaned: list[int] = []
    for item in raw:
        try:
            value = int(item)
        except (TypeError, ValueError):
            raise ValueError(error) from None
        if value < 1:
            raise ValueError(error)
        if value not in cleaned:
            cleaned.append(value)
    if len(cleaned) > maximum:
        raise ValueError(f"{error}（一次最多 {maximum} 个）")
    return cleaned


def live_job_ids(db: Session, job_ids: Iterable[int]) -> list[int]:
    ids = sorted(set(job_ids))
    rows = db.query(Job.id).filter(Job.id.in_(ids), trash.live_only(Job)).all()
    return sorted(int(row[0]) for row in rows)


def require_live_jobs(db: Session, job_ids: list[int]) -> list[int]:
    """核对岗位 id：不存在的如实点名，不把 N 算成模型给的数量。"""
    live = set(live_job_ids(db, job_ids))
    missing = [job_id for job_id in job_ids if job_id not in live]
    if missing:
        names = "、".join(str(job_id) for job_id in missing[:10])
        raise ValueError(f"这些岗位不存在或已被删除：{names}（可以先用 list_jobs 查）")
    return job_ids


def live_resume(db: Session, resume_id: int) -> ResumeRecord:
    record = trash.get_live(db, ResumeRecord, resume_id)
    if record is None:
        raise ValueError(f"简历 {resume_id} 不存在或已被删除")
    return record


def text_item_count(db: Session, record: ResumeRecord, section: str) -> int:
    """数可改写的文本字段（与 handler `_targets` 同一口径：只数、不取对象）。"""
    document, _report = document_io.document_for_record(db, record)
    total = 0
    for raw in document.get("sections") or []:
        if not isinstance(raw, dict) or raw.get("kind") != "entries":
            continue
        key = str(raw.get("key") or "")
        if section and key != section:
            continue
        for entry in raw.get("entries") or []:
            if not isinstance(entry, dict) or entry.get("hidden"):
                continue
            for item in entry.get("items") or []:
                if not isinstance(item, dict) or item.get("hidden"):
                    continue
                has_text = item.get("kind") == "text" and bool(str(item.get("text") or "").strip())
                has_value = isinstance(item.get("value"), str) and len(item["value"].strip()) >= 8
                if has_text or has_value:
                    total += 1
    return total


__all__ = [
    "MAX_PIPELINE_TARGETS",
    "MAX_TASK_MODEL_CALLS",
    "TaskPlan",
    "int_argument",
    "int_list_argument",
    "live_job_ids",
    "live_resume",
    "require_live_jobs",
    "text_argument",
    "text_item_count",
]
