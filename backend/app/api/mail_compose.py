# SPDX-License-Identifier: Apache-2.0
"""求职邮件中心 API：本地草稿、附件来源/上传/下载、发送。

附件只传引用（内部简历 / 外部简历 / 设备文件 id），字节在服务端解析；设备文件上传走
现有 user_files.save_from_bytes（进入用户文件资产管理）。发送失败不丢用户内容：草稿与
附件选择先落库，失败时草稿标记 failed + error，响应返回可读原因。
"""

from __future__ import annotations

import logging
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import JSONResponse, Response
from sqlalchemy.orm import Session

from ..database import get_db
from ..models.mail_content import MailAttachment
from ..models.mail_sync import MailDraft
from ..models.user_file import UserFile
from ..schemas.mail import MailAttachmentPickIn
from ..schemas.mail_content import (
    MailAttachmentSourcesOut,
    MailDeviceFileOptionOut,
    MailDeviceUploadOut,
    MailDraftOut,
    MailDraftSaveIn,
    MailExternalResumeOptionOut,
    MailInternalResumeOptionOut,
    MailSendIn,
    MailSendOut,
)
from .mail_common import current_dataset_key, get_account, get_message

logger = logging.getLogger(__name__)

router = APIRouter(tags=["mail"])

#: 单文件上限 25MB（与契约一致）；总上限由发送服务再校验一次。
MAX_DEVICE_FILE_BYTES = 25 * 1024 * 1024
_MAX_SOURCE_ITEMS = 100


def _safe_upload_name(name: str) -> str:
    cleaned = (name or "").replace("\\", "/").split("/")[-1].strip()
    cleaned = "".join(
        ch for ch in cleaned if ch >= " " and ch not in {'"', "'", "*", "?", ":", "<", ">", "|"}
    )
    return cleaned[:180] or "attachment.bin"


@router.get("/attachment-sources", response_model=MailAttachmentSourcesOut)
def list_attachment_sources(db: Session = Depends(get_db)):
    from ..services.mail import queries as mail_queries

    resumes, external, device = mail_queries.attachment_sources(db, limit=_MAX_SOURCE_ITEMS)
    return MailAttachmentSourcesOut(
        internal_resumes=[
            MailInternalResumeOptionOut(
                resume_id=row.id,
                title=row.title,
                updated_at=row.updated_at,
                version_count=0,
            )
            for row in resumes
        ],
        external_resumes=[
            MailExternalResumeOptionOut(
                external_resume_id=row.id,
                name=row.name,
                mime="application/pdf",
                size_bytes=0,
                updated_at=row.updated_at,
            )
            for row in external
        ],
        device_files=[
            MailDeviceFileOptionOut(
                user_file_id=row.id,
                filename=row.original_name,
                mime=row.mime,
                size_bytes=row.size,
                created_at=row.created_at,
            )
            for row in device
        ],
    )


@router.post("/attachments/upload", response_model=MailDeviceUploadOut)
def upload_device_attachment(file: UploadFile = File(...), db: Session = Depends(get_db)):
    """同步端点：UploadFile 的底层是已落盘/在内存的 SpooledTemporaryFile，
    直接同步读即可。放在 async def 里会违反「事件循环线程不得做同步 IO」守卫
    （test_async_route_thread_boundary），也没有必要为一次读文件引入线程池。"""
    from ..services.user_files import save_from_bytes

    filename = _safe_upload_name(file.filename or "attachment.bin")
    content = file.file.read(MAX_DEVICE_FILE_BYTES + 1)
    if len(content) > MAX_DEVICE_FILE_BYTES:
        raise HTTPException(status_code=413, detail="附件超过 25MB 上限，无法添加")
    if not content:
        raise HTTPException(status_code=400, detail="文件内容为空，无法作为附件")
    file_id = save_from_bytes(
        db,
        content,
        original_name=filename,
        mime=file.content_type or "application/octet-stream",
        source_type="mail_attachment",
        source_ref="mail",
    )
    if file_id is None:
        raise HTTPException(status_code=400, detail="文件内容为空，无法作为附件")
    row = db.get(UserFile, file_id)
    return MailDeviceUploadOut(
        user_file_id=file_id,
        filename=row.original_name if row is not None else filename,
        mime=row.mime if row is not None else (file.content_type or ""),
        size_bytes=row.size if row is not None else len(content),
        pick=MailAttachmentPickIn(source="device", user_file_id=file_id, filename=filename),
    )


@router.get("/attachments/{attachment_id}/download")
def download_attachment(attachment_id: int, db: Session = Depends(get_db)):
    attachment = db.get(MailAttachment, attachment_id)
    if attachment is None or attachment.dataset_key != current_dataset_key():
        raise HTTPException(status_code=404, detail="附件不存在")
    try:
        from ..services.mail.attachments import resolve_message_attachment_bytes

        content, filename, content_type = resolve_message_attachment_bytes(db, attachment)
    except Exception as exc:  # noqa: BLE001 - 附件读取失败要给可读原因
        logger.warning("邮件附件读取失败 id=%s：%s", attachment_id, type(exc).__name__)
        raise HTTPException(
            status_code=502, detail="附件暂时无法读取：服务器上没有这份文件"
        ) from exc
    return Response(
        content=content,
        media_type=content_type or "application/octet-stream",
        headers={
            "Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}",
            "X-Content-Type-Options": "nosniff",
        },
    )


def _draft_out(row: MailDraft) -> MailDraftOut:
    return MailDraftOut(
        id=row.id,
        account_id=row.account_id,
        kind=row.kind,  # type: ignore[arg-type]
        status=row.status,  # type: ignore[arg-type]
        thread_id=row.thread_id,
        in_reply_to_message_id=row.in_reply_to_message_id,
        payload=row.payload or {},
        ai_context=row.ai_context or {},
        error=row.error,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


@router.post("/drafts", response_model=MailDraftOut, status_code=201)
def save_draft(payload: MailDraftSaveIn, db: Session = Depends(get_db)):
    if payload.account_id is not None:
        get_account(db, payload.account_id)
    row = MailDraft(
        dataset_key=current_dataset_key(),
        account_id=payload.account_id,
        kind=payload.kind,
        status="local",
        thread_id=payload.thread_id,
        in_reply_to_message_id=payload.in_reply_to_message_id,
        payload=payload.payload,
        ai_context=payload.ai_context,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _draft_out(row)


@router.put("/drafts/{draft_id}", response_model=MailDraftOut)
def update_draft(draft_id: int, payload: MailDraftSaveIn, db: Session = Depends(get_db)):
    row = _get_draft(db, draft_id)
    if payload.account_id is not None:
        get_account(db, payload.account_id)
    row.account_id = payload.account_id
    row.kind = payload.kind
    row.thread_id = payload.thread_id
    row.in_reply_to_message_id = payload.in_reply_to_message_id
    row.payload = payload.payload
    row.ai_context = payload.ai_context
    row.status = "local"
    row.error = ""
    db.commit()
    db.refresh(row)
    return _draft_out(row)


@router.get("/drafts", response_model=list[MailDraftOut])
def list_drafts(account_id: int | None = Query(default=None), db: Session = Depends(get_db)):
    from ..services.mail import queries as mail_queries

    rows = mail_queries.drafts(db, current_dataset_key(), account_id=account_id)
    return [_draft_out(row) for row in rows]


@router.get("/drafts/{draft_id}", response_model=MailDraftOut)
def read_draft(draft_id: int, db: Session = Depends(get_db)):
    return _draft_out(_get_draft(db, draft_id))


@router.delete("/drafts/{draft_id}", status_code=204)
def delete_draft(draft_id: int, db: Session = Depends(get_db)):
    from ..services.mail.drafts import delete_draft as delete_local_draft

    if not delete_local_draft(db, draft_id):
        raise HTTPException(status_code=404, detail="草稿不存在或已发送")


def _get_draft(db: Session, draft_id: int) -> MailDraft:
    row = db.get(MailDraft, draft_id)
    if row is None or row.dataset_key != current_dataset_key():
        raise HTTPException(status_code=404, detail="草稿不存在或已发送")
    return row


@router.post("/send", response_model=MailSendOut)
def send(payload: MailSendIn, db: Session = Depends(get_db)):
    get_account(db, payload.account_id)
    if payload.in_reply_to_message_id is not None:
        get_message(db, payload.in_reply_to_message_id)
    try:
        from ..services.mail.send import MailSendError, send_mail

        result = send_mail(db, payload)
    except MailSendError as exc:
        # 只回呈我们自己的可读文案（`exc.message`），不把异常对象的 repr/栈带回给前端；
        # 再压成单行并限长，避免邮件服务器返回的多行响应把响应体撑爆。
        return JSONResponse(
            status_code=502,
            content={
                "detail": " ".join(str(exc.message).split())[:500],
                "code": exc.code,
                "saved_draft_id": exc.saved_draft_id,
                "retryable": exc.retryable,
            },
        )
    if payload.draft_id is not None:
        draft = db.get(MailDraft, payload.draft_id)
        if draft is not None and draft.dataset_key == current_dataset_key():
            draft.status = "sent"
            db.commit()
    return MailSendOut(
        ok=result.ok,
        message_id=result.message_id,
        thread_id=result.thread_id,
        sent_at=result.sent_at,
        local_message_id=result.local_message_id,
        delivery_record_id=result.delivery_record_id,
        remote_saved=result.remote_saved,
        warning=result.warning,
    )


@router.get("/attachments/{attachment_id}/preview")
def preview_attachment(attachment_id: int, db: Session = Depends(get_db)):
    """图片/PDF 预览：直接返回字节，由浏览器渲染（附件内容不经过模型）。"""
    attachment = db.get(MailAttachment, attachment_id)
    if attachment is None or attachment.dataset_key != current_dataset_key():
        raise HTTPException(status_code=404, detail="附件不存在")
    try:
        from ..services.mail.attachments import resolve_message_attachment_bytes

        content, _filename, content_type = resolve_message_attachment_bytes(db, attachment)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail="附件暂时无法预览") from exc
    return Response(
        content=content,
        media_type=content_type or "application/octet-stream",
        headers={"X-Content-Type-Options": "nosniff"},
    )
