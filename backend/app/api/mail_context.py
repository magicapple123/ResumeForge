# SPDX-License-Identifier: Apache-2.0
"""求职邮件中心 API：求职上下文、识别结果、回复收件人与邮件详情组装。

这些函数把邮件行与既有求职业务（岗位 / 进度 / 提醒 / 投递账本）拼成界面右侧的
「求职上下文」；只读取，不写任何业务表。来源邮件被外部删除（墓碑）时按要求标注
「原邮件已删除」，业务记录本身保留。
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from ..models.external_resume import ExternalResume
from ..models.job import Job
from ..models.mail_account import MailAccount
from ..models.mail_content import MailMessage, MailThread
from ..models.resume import ResumeRecord
from ..models.tracker import ApplicationTrack, status_label
from ..schemas.mail_content import (
    MailAddressOut,
    MailContextOut,
    MailDeliveryRefOut,
    MailJobRefOut,
    MailMessageDetailOut,
    MailRecognitionOut,
    MailRecognitionReasonOut,
    MailReminderRefOut,
    MailResumeRefOut,
    MailTimelineItemOut,
    MailTrackRefOut,
)
from ..services.mail import queries as mail_queries
from .mail_common import (
    attachment_out,
    message_item_out,
    thread_brief,
)

_MAX_TIMELINE_ITEMS = 20


def _mail_missing(db: Session, message_id: int | None) -> bool:
    """来源邮件是否已删除（墓碑或根本不存在）；None 表示没有来源邮件。"""
    if message_id is None:
        return False
    message = db.get(MailMessage, message_id)
    return message is None or message.remote_deleted_at is not None


def context_out(db: Session, thread: MailThread | None, message: MailMessage) -> MailContextOut:
    job: MailJobRefOut | None = None
    track: MailTrackRefOut | None = None
    track_row: ApplicationTrack | None = None
    job_id = thread.linked_job_id if thread is not None else None
    track_id = thread.linked_track_id if thread is not None else None
    if track_id is not None:
        track_row = db.get(ApplicationTrack, track_id)
    if track_row is not None and job_id is None:
        job_id = track_row.job_id
    if job_id is not None:
        job_row = db.get(Job, job_id)
        if job_row is not None:
            job = MailJobRefOut(id=job_row.id, title=job_row.title, company=job_row.company)
    if track_row is not None:
        track = MailTrackRefOut(
            id=track_row.id,
            company=track_row.company,
            title=track_row.title,
            status=track_row.status,
            status_label=status_label(track_row.status),
            stage_note=track_row.stage_note,
            updated_at=track_row.updated_at,
            source_mail_deleted=_mail_missing(db, track_row.source_mail_message_id),
        )
    resume: MailResumeRefOut | None = None
    if thread is not None and thread.linked_resume_id is not None:
        record = db.get(ResumeRecord, thread.linked_resume_id)
        if record is not None:
            resume = MailResumeRefOut(kind="internal", id=record.id, title=record.title)
    if resume is None and thread is not None and thread.linked_external_resume_id is not None:
        external = db.get(ExternalResume, thread.linked_external_resume_id)
        if external is not None:
            resume = MailResumeRefOut(kind="external", id=external.id, title=external.name)
    delivery_row = _latest_delivery(db, message, thread, track_row)
    delivery = None
    if delivery_row is not None:
        delivery = MailDeliveryRefOut(
            id=delivery_row.id,
            source=delivery_row.source,
            created_at=delivery_row.created_at,
            job_title=delivery_row.job_title,
            company=delivery_row.company,
            filename=delivery_row.filename,
            source_mail_deleted=_mail_missing(db, delivery_row.source_mail_message_id),
        )
    reminders = _reminders_of(db, message, track_row)
    timeline = _timeline(db, thread, message, track_row, delivery, reminders)
    source_deleted = message.remote_deleted_at is not None or any(
        item.source_mail_deleted for item in reminders
    )
    return MailContextOut(
        job=job,
        track=track,
        resume=resume,
        delivery=delivery,
        reminders=reminders,
        timeline=timeline,
        source_mail_deleted=source_deleted,
    )


def _latest_delivery(
    db: Session,
    message: MailMessage,
    thread: MailThread | None,
    track: ApplicationTrack | None,
):
    resume_id = thread.linked_resume_id if thread is not None else None
    return mail_queries.latest_delivery(
        db,
        message_id=message.id,
        resume_id=resume_id,
        track_id=track.id if track is not None else None,
    )


def _reminders_of(
    db: Session, message: MailMessage, track: ApplicationTrack | None
) -> list[MailReminderRefOut]:
    rows = mail_queries.reminders(
        db, message_id=message.id, track_id=track.id if track is not None else None
    )
    return [
        MailReminderRefOut(
            id=row.id,
            title=row.title,
            remind_at=row.remind_at,
            kind=row.kind,
            status=row.status,
            source_mail_deleted=_mail_missing(db, row.source_mail_message_id),
        )
        for row in rows
    ]


def _timeline(
    db: Session,
    thread: MailThread | None,
    message: MailMessage,
    track: ApplicationTrack | None,
    delivery: MailDeliveryRefOut | None,
    reminders: list[MailReminderRefOut],
) -> list[MailTimelineItemOut]:
    items: list[MailTimelineItemOut] = []
    if thread is not None:
        rows = mail_queries.thread_messages(db, thread.id)
        for row in rows:
            title = "发出邮件" if row.is_sent else "收到邮件"
            items.append(
                MailTimelineItemOut(
                    at=row.received_at,
                    kind="sent" if row.is_sent else "received",
                    title=title,
                    detail=row.subject,
                )
            )
    if track is not None:
        events = mail_queries.track_events(db, track.id)
        for event in events:
            items.append(
                MailTimelineItemOut(
                    at=event.event_at,
                    kind="track",
                    title=f"求职进度：{status_label(event.to_status)}",
                    detail=event.status_date or "",
                )
            )
    if delivery is not None:
        items.append(
            MailTimelineItemOut(
                at=delivery.created_at,
                kind="delivery",
                title="投递简历",
                detail=delivery.filename or delivery.company,
            )
        )
    for reminder in reminders:
        if reminder.remind_at is not None:
            items.append(
                MailTimelineItemOut(
                    at=reminder.remind_at,
                    kind="reminder",
                    title="提醒",
                    detail=reminder.title,
                )
            )
    items.sort(key=lambda item: item.at)
    return items[-_MAX_TIMELINE_ITEMS:]


def recognition_out(
    thread: MailThread | None, message: MailMessage | None = None
) -> MailRecognitionOut:
    data: dict = {}
    if message is not None and message.recognition:
        data = message.recognition
    elif thread is not None and thread.classification:
        data = thread.classification
    reasons = [
        MailRecognitionReasonOut(
            code=str(item.get("code", "")),
            label=str(item.get("label", "")),
            evidence=str(item.get("evidence", "")),
        )
        for item in (data.get("reasons") or [])
        if isinstance(item, dict)
    ]
    source = str(data.get("source") or (thread.job_related_source if thread else "none"))
    manual = bool(
        thread is not None and (thread.job_view != "auto" or thread.link_source == "manual")
    )
    suggested = str(
        data.get("suggested_status")
        or (thread.suggested_status if thread is not None else "")
        or ""
    )
    category = str(
        data.get("category") or (thread.category if thread is not None else "other") or "other"
    )
    return MailRecognitionOut(
        category=category,  # type: ignore[arg-type]
        source=source,  # type: ignore[arg-type]
        reasons=reasons,
        evidence=str(data.get("evidence", "")),
        suggested_status=suggested,
        suggested_status_label=status_label(suggested) if suggested else "",
        track_id=thread.suggested_track_id if thread is not None else None,
        ai_used=source == "ai",
        manual_override=manual,
        confirmed_at=thread.recognition_confirmed_at if thread is not None else None,
    )


def reply_recipients(
    message: MailMessage, account: MailAccount
) -> tuple[list[str], list[str], bool, bool, str]:
    """回复/回复全部的收件人：返回 (to, cc, can_reply, can_reply_all, reason)。

    - 回复优先 Reply-To（邮件协议），否则发件人；地址小写去重。
    - 回复全部 = 发件人 + 原 To/Cc 里的其他人；排除当前账户邮箱，去重。
    - 当前账户是唯一收件人且没有抄送时 can_reply_all=False（界面隐藏「回复全部」）。
    """
    own = {account.email_address.strip().lower()} if account.email_address else set()
    reply_to = [
        str(item.get("address", "")).lower()
        for item in (message.reply_to_list or [])
        if isinstance(item, dict) and item.get("address")
    ]
    primary = reply_to[0] if reply_to else (message.from_address or "").strip().lower()
    to_original = [
        str(item.get("address", "")).lower()
        for item in (message.to_list or [])
        if isinstance(item, dict) and item.get("address")
    ]
    cc_original = [
        str(item.get("address", "")).lower()
        for item in (message.cc_list or [])
        if isinstance(item, dict) and item.get("address")
    ]
    can_reply = bool(primary)
    others_to = [address for address in to_original if address not in own and address != primary]
    others_cc = [address for address in cc_original if address not in own and address != primary]
    can_reply_all = bool(primary and (others_to or others_cc))
    to = [primary] + others_to if primary else others_to
    cc = [address for address in others_cc if address not in to]
    reason = ""
    if not can_reply_all:
        reason = "当前账户是唯一收件人且没有抄送" if primary else "缺少发件人地址"

    def _dedupe(items: list[str]) -> list[str]:
        seen: list[str] = []
        for item in items:
            if item and item not in seen:
                seen.append(item)
        return seen

    return _dedupe(to), _dedupe(cc), can_reply, can_reply_all, reason


def message_detail_out(
    db: Session,
    message: MailMessage,
    thread: MailThread | None,
    account: MailAccount,
    folder,
) -> MailMessageDetailOut:
    attachments = mail_queries.attachments_for_message(db, message.id)
    to, cc, _can_reply, can_reply_all, _reason = reply_recipients(message, account)
    item = message_item_out(message, folder, account, thread)
    return MailMessageDetailOut(
        **item.model_dump(),
        to=[_address_out(row) for row in (message.to_list or [])],
        cc=[_address_out(row) for row in (message.cc_list or [])],
        bcc=[_address_out(row) for row in (message.bcc_list or [])],
        reply_to=[_address_out(row) for row in (message.reply_to_list or [])],
        sent_at=message.sent_at,
        body_text=message.body_text,
        body_html=message.body_html,
        attachments=[attachment_out(row) for row in attachments],
        recognition=recognition_out(thread, message),
        thread=thread_brief(thread) if thread is not None else None,
        context=context_out(db, thread, message),
        can_reply_all=can_reply_all,
        reply_to_recipients=to,
        cc_recipients=cc,
        origin=message.origin,  # type: ignore[arg-type]
    )


def _address_out(row: object) -> MailAddressOut:
    if not isinstance(row, dict):
        return MailAddressOut()
    return MailAddressOut(name=str(row.get("name", "")), address=str(row.get("address", "")))
