# SPDX-License-Identifier: Apache-2.0
"""邮件中心与既有求职链路的桥：手动求职视图、关联岗位、确认进度/提醒、投递账本。

**边界**：本模块只写用户已确认的动作（手动加入/移出求职视图、勾选后确认进度或提醒），
同步识别自身绝不调用这里。所有写入复用既有服务（tracker.create_track/set_track_status、
reminder_service.create_reminder、job.job_service.create_job_record），不另造状态机；
并把来源邮件 id 写回业务记录（source_mail_message_id），邮件被外部删除后界面可标注
「原邮件已删除」，业务记录不级联删除。
"""

from __future__ import annotations

import logging
from datetime import datetime, time
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models.job import Job
from ..models.mail_content import MailMessage, MailThread
from ..models.profile import utcnow
from ..models.reminder import Reminder
from ..models.tracker import (
    SOURCE_RECOGNIZED,
    ApplicationTrack,
    resolve_status,
    status_label,
)
from ..schemas.job import JobCreate
from ..schemas.mail_content import MailJobViewIn, MailRecognitionConfirmIn
from ..schemas.reminder import ReminderCreate
from ..schemas.tracker import TrackCreate
from .job.job_service import create_job_record
from .reminder_service import create_reminder
from .tracker import create_track, set_track_status

logger = logging.getLogger(__name__)


class MailLinkError(ValueError):
    """用户动作无法完成（参数缺失/目标不存在），由 API 层映射为 4xx。"""

    def __init__(self, message: str, *, code: str = "invalid") -> None:
        super().__init__(message)
        self.code = code


def _record(thread: MailThread) -> dict[str, Any]:
    classification = thread.classification or {}
    record = classification.get("record")
    return dict(record) if isinstance(record, dict) else {}


def _company_title(thread: MailThread, record: dict[str, Any]) -> tuple[str, str]:
    company = str(record.get("company") or "").strip()
    title = str(record.get("title") or "").strip()
    if not company:
        participants = thread.participants or []
        for participant in participants:
            if not isinstance(participant, dict):
                continue
            name = str(participant.get("name") or "").strip()
            address = str(participant.get("address") or "").strip()
            domain = address.split("@")[-1] if "@" in address else ""
            if name:
                company = name
                break
            if domain and not domain.endswith(".test"):
                company = domain.split(".")[0]
                break
    if not title:
        title = thread.subject.strip()[:128]
    return company[:128], title[:128]


def _track_ref(db: Session, track: ApplicationTrack) -> dict[str, Any]:
    return {
        "id": track.id,
        "company": track.company,
        "title": track.title,
        "status": track.status,
        "status_label": status_label(track.status),
        "stage_note": track.stage_note,
        "updated_at": track.updated_at,
        "source_mail_deleted": False,
    }


def _reminder_ref(db: Session, reminder: Reminder) -> dict[str, Any]:
    return {
        "id": reminder.id,
        "title": reminder.title,
        "remind_at": reminder.remind_at,
        "kind": reminder.kind,
        "status": reminder.status,
        "source_mail_deleted": False,
    }


def set_job_view(
    db: Session,
    thread: MailThread,
    message: MailMessage,
    payload: MailJobViewIn,
) -> dict[str, Any]:
    """手动加入/移出求职视图，或手动关联岗位/进度（手动优先于自动判断）。"""
    created_job_id: int | None = None
    if payload.job_id is not None and db.get(Job, payload.job_id) is None:
        raise MailLinkError("关联的岗位不存在或已删除", code="job_not_found")
    if payload.track_id is not None and db.get(ApplicationTrack, payload.track_id) is None:
        raise MailLinkError("关联的求职进度不存在或已删除", code="track_not_found")
    if payload.action == "exclude":
        thread.job_view = "exclude"
        thread.job_related = False
        thread.job_related_source = "manual"
        thread.link_source = "manual"
    else:
        thread.job_view = "include" if payload.action == "include" else "auto"
        thread.job_related = True if payload.action == "include" else thread.job_related
        thread.job_related_source = "manual" if payload.action == "include" else "none"
        thread.link_source = (
            "manual"
            if (payload.job_id is not None or payload.track_id is not None)
            else thread.link_source
        )
        if payload.job_id is not None:
            thread.linked_job_id = payload.job_id
        if payload.track_id is not None:
            thread.linked_track_id = payload.track_id
        if payload.action == "reset":
            # 交回自动判断：立即按当前规则重算一次，而不是保留手动那一刻的旧结论。
            # ignore_manual=True 跳过手动优先短路；关联字段（linked_* / link_source）
            # 不在此处清空，保留用户既有关联。
            from .mail.recognition import recognize_thread

            result = recognize_thread(db, thread, ignore_manual=True)
            thread.job_related = bool(result.get("job_related"))
            thread.job_related_source = str(result.get("source") or "none")
            thread.category = str(result.get("category") or "other")
            thread.classification = dict(result)
        if payload.create_job and thread.linked_job_id is None:
            company, title = _company_title(thread, _record(thread))
            if not title:
                raise MailLinkError("这封邮件缺少可用的岗位标题", code="missing_title")
            job = create_job_record(
                db,
                JobCreate(
                    title=title[:128],
                    company=company,
                    recognition_source="求职邮件",
                    note="由求职邮件中心按邮件内容生成的岗位草稿",
                ),
                source="求职邮件",
            )
            thread.linked_job_id = job.id
            created_job_id = job.id
    message.job_related = thread.job_related
    db.commit()
    job = db.get(Job, thread.linked_job_id) if thread.linked_job_id else None
    return {
        "message_id": message.id,
        "job_related": thread.job_related,
        "job_view": thread.job_view,
        "source": thread.job_related_source or thread.link_source,
        "linked_job_id": thread.linked_job_id,
        "linked_track_id": thread.linked_track_id,
        "job": ({"id": job.id, "title": job.title, "company": job.company} if job else None),
        "created_job_id": created_job_id,
        "message": "已更新求职视图",
    }


def _parse_status_date(value: str) -> str:
    cleaned = (value or "").strip()
    if len(cleaned) == 10 and cleaned[4] == "-" and cleaned[7] == "-":
        return cleaned
    return ""


def confirm_recognition(
    db: Session,
    thread: MailThread,
    message: MailMessage,
    payload: MailRecognitionConfirmIn,
) -> dict[str, Any]:
    """用户勾选后写入进度/提醒；**默认两项都不勾 = 只记录已确认，不改业务数据**。"""
    applied: list[str] = []
    track_row: ApplicationTrack | None = None
    reminder_row: Reminder | None = None
    record = _record(thread)
    suggested_status = (
        str(record.get("status") or thread.suggested_status or "applied").strip() or "applied"
    )
    status_date = _parse_status_date(str(record.get("status_date") or ""))
    evidence = str(record.get("evidence") or message.snippet or "")[:2000]

    if payload.track_id is not None:
        track_row = db.get(ApplicationTrack, payload.track_id)
    elif thread.linked_track_id is not None:
        track_row = db.get(ApplicationTrack, thread.linked_track_id)
    elif thread.suggested_track_id is not None:
        track_row = db.get(ApplicationTrack, thread.suggested_track_id)

    if payload.apply_track:
        company, title = _company_title(thread, record)
        try:
            if track_row is None:
                if not company and not title:
                    raise MailLinkError(
                        "没有可写入的进度：缺少公司或岗位信息", code="missing_record"
                    )
                track_row = create_track(
                    db,
                    TrackCreate(
                        company=company,
                        title=title,
                        status=suggested_status if suggested_status else "applied",
                        status_date=status_date,
                        evidence=evidence,
                        job_id=payload.job_id or thread.linked_job_id,
                        note="由求职邮件确认写入",
                    ),
                    source=SOURCE_RECOGNIZED,
                )
                applied.append("track_created")
            else:
                next_status = resolve_status(track_row.status, suggested_status)
                if next_status != track_row.status:
                    track_row = set_track_status(
                        db, track_row, next_status, status_date=status_date
                    )
                    applied.append("track_updated")
        except MailLinkError:
            raise
        except Exception as exc:  # noqa: BLE001 - 校验/合并失败要给 4xx 而不是 500
            raise MailLinkError(f"进度写入失败：{exc}", code="track_write_failed") from exc
        track_row.source_mail_message_id = message.id
        if payload.job_id is not None:
            track_row.job_id = payload.job_id
        if not track_row.evidence and evidence:
            track_row.evidence = evidence
        db.commit()
        thread.linked_track_id = track_row.id
        if thread.linked_job_id is None and track_row.job_id is not None:
            thread.linked_job_id = track_row.job_id
        thread.job_related = True
        if thread.job_view == "auto":
            thread.job_related_source = "rule"
        db.commit()

    if payload.create_reminder:
        reminder_payload = payload.reminder
        classification_reminder = (thread.classification or {}).get("reminder")
        if reminder_payload is None and isinstance(classification_reminder, dict):
            remind_at = classification_reminder.get("remind_at")
            parsed = _coerce_datetime(remind_at)
            if parsed is not None:
                reminder_payload = _ReminderFallback(
                    title=str(classification_reminder.get("title") or thread.subject)[:200],
                    remind_at=parsed,
                    kind=str(classification_reminder.get("kind") or "other"),
                    note="",
                )
        if reminder_payload is None or reminder_payload.remind_at is None:
            raise MailLinkError("请先填写提醒时间", code="reminder_time_required")
        kind = reminder_payload.kind or "other"
        try:
            reminder_row = create_reminder(
                db,
                ReminderCreate(
                    title=reminder_payload.title or thread.subject[:200],
                    remind_at=reminder_payload.remind_at,
                    kind=kind,  # type: ignore[arg-type]
                    track_id=track_row.id if track_row is not None else thread.linked_track_id,
                    job_id=thread.linked_job_id,
                    note=reminder_payload.note,
                ),
            )
        except MailLinkError:
            raise
        except Exception as exc:  # noqa: BLE001 - 提醒参数不合法时给 4xx
            raise MailLinkError(f"提醒创建失败：{exc}", code="reminder_write_failed") from exc
        reminder_row.source_mail_message_id = message.id
        db.commit()
        applied.append("reminder_created")

    thread.recognition_confirmed_at = utcnow()
    thread.suggested_at = thread.suggested_at or utcnow()
    db.commit()
    return {
        "applied": applied,
        "track": _track_ref(db, track_row) if track_row is not None else None,
        "reminder": _reminder_ref(db, reminder_row) if reminder_row is not None else None,
        "message": "已确认" if applied else "已记录确认，未改动求职数据",
    }


class _ReminderFallback:
    """classification 里的提醒建议（没有 title/note 字段时的最小载体）。"""

    __slots__ = ("kind", "note", "remind_at", "title")

    def __init__(self, *, title: str, remind_at: datetime, kind: str, note: str) -> None:
        self.title = title
        self.remind_at = remind_at
        self.kind = kind
        self.note = note


def _coerce_datetime(value: object) -> datetime | None:
    if isinstance(value, datetime):
        return value
    if isinstance(value, str) and value.strip():
        try:
            return datetime.fromisoformat(value.strip())
        except ValueError:
            return None
    return None


def suggested_reminder_defaults(thread: MailThread) -> dict[str, Any]:
    """给前端预填的提醒建议（面试时间/测评截止），缺失时给空让用户自己填。"""
    classification = thread.classification or {}
    reminder = classification.get("reminder")
    if not isinstance(reminder, dict):
        return {}
    return {
        "title": str(reminder.get("title") or thread.subject)[:200],
        "remind_at": reminder.get("remind_at"),
        "kind": str(reminder.get("kind") or "other"),
    }


def latest_track_for(db: Session, thread: MailThread) -> ApplicationTrack | None:
    if thread.linked_track_id is None:
        return None
    return db.scalar(select(ApplicationTrack).where(ApplicationTrack.id == thread.linked_track_id))


def normalize_reminder_kind(kind: str) -> str:
    from ..vocabulary.reminder import REMINDER_KINDS

    cleaned = (kind or "").strip() or "other"
    return cleaned if cleaned in REMINDER_KINDS else "other"


def next_reminder_at(*, hour: int = 9) -> datetime:
    now = utcnow()
    target = datetime.combine(now.date(), time(hour=hour))
    if target <= now:
        from datetime import timedelta

        target += timedelta(days=1)
    return target
