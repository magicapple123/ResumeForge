# SPDX-License-Identifier: Apache-2.0
"""邮件投递账本：带内部简历附件且已关联岗位时，冻结一份 `source="mail"` 快照。

复用现有投递快照语义（`services.resume.resume_delivery.freeze_delivery`，不 commit）：
- 内容 = 本次实际发给收件人的导出文档（与附件字节同源）；
- 双指纹 = 导出产物 sha256 + 源内容规范化 sha256；
- 幂等键 = `mail_thread:{thread_id}:{message_id}:{resume_id}`，重放不重复记账。

**只写投递账本**：不推进求职进度、不创建提醒（契约第 3/5 节）。
"""

from __future__ import annotations

import logging

from sqlalchemy.orm import Session

from ...models.job import Job
from ...models.mail_account import MailAccount
from ...models.mail_content import MAIL_ATTACHMENT_INTERNAL_RESUME, MailMessage, MailThread
from ...models.resume import ResumeRecord
from ...models.resume_delivery import DELIVERY_SOURCE_MAIL, ResumeDeliveryRecord
from ...models.tracker import ApplicationTrack
from ..resume.resume_delivery import freeze_delivery
from .attachments import ResolvedAttachment

logger = logging.getLogger(__name__)


def _target_of(
    db: Session, job_id: int | None, track_id: int | None
) -> tuple[int | None, str, str]:
    """目标岗位快照：进度记录/岗位记录 → (job_id, company, job_title)。"""
    if track_id is not None:
        track = db.get(ApplicationTrack, int(track_id))
        if track is not None:
            return track.job_id, (track.company or "")[:128], (track.title or "")[:128]
    if job_id is not None:
        job = db.get(Job, int(job_id))
        if job is not None:
            return int(job.id), (job.company or "")[:128], (job.title or "")[:128]
    return job_id, "", ""


def create_mail_delivery(
    db: Session,
    *,
    account: MailAccount,
    thread: MailThread | None,
    message: MailMessage,
    attachments: list[ResolvedAttachment],
    job_id: int | None = None,
    track_id: int | None = None,
) -> ResumeDeliveryRecord | None:
    """为一封带内部简历附件的已发邮件冻结投递快照（不 commit）。"""
    internal = [item for item in attachments if item.source == MAIL_ATTACHMENT_INTERNAL_RESUME]
    if not internal:
        return None
    effective_job_id = job_id if job_id is not None else (thread.linked_job_id if thread else None)
    effective_track_id = (
        track_id if track_id is not None else (thread.linked_track_id if thread else None)
    )
    if effective_job_id is None and effective_track_id is None:
        # 没有关联岗位时账本无从解释"投给了谁"；等用户关联后再落，而不是编一个空目标。
        return None
    target_job_id, company, job_title = _target_of(db, effective_job_id, effective_track_id)
    thread_id = thread.id if thread is not None else message.thread_id
    created: ResumeDeliveryRecord | None = None
    for item in internal:
        if not item.resume_id:
            continue
        record = db.get(ResumeRecord, int(item.resume_id))
        if record is None:
            logger.info("邮件投递快照跳过：简历记录已不存在 resume_id=%s", item.resume_id)
            continue
        idempotency_key = (
            f"mail_thread:{thread_id}:{message.message_id or message.id}:{item.resume_id}"
        )
        delivery = freeze_delivery(
            db,
            record=record,
            source=DELIVERY_SOURCE_MAIL,
            track_id=effective_track_id,
            export_format=item.export_format,
            filename=item.filename,
            pages=item.pages,
            content_sha256=item.artifact_sha256 or None,
            rendered_config_sha256=None,
            company=company or None,
            job_title=job_title or None,
            content=item.content,
            render_context=item.render_context,
            source_content_sha256=item.source_content_sha256 or None,
            artifact_sha256=item.artifact_sha256 or None,
            idempotency_key=idempotency_key,
        )
        if delivery is None:
            continue
        delivery.job_id = target_job_id
        delivery.source_mail_message_id = message.id
        delivery.source_mail_thread_id = thread_id
        delivery.mail_account_id = account.id
        created = created or delivery
    db.flush()
    return created


__all__ = ["create_mail_delivery"]
