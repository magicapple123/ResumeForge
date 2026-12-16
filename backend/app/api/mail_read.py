# SPDX-License-Identifier: Apache-2.0
"""求职邮件中心 API：文件夹、邮件列表/详情、会话、标志同步、求职视图与进度确认。

列表分页走游标（received_at + id 倒序），避免大数据集上 offset 扫描；筛选在 SQL 层做，
不为了一屏数据把整个收件箱加载进内存。读取接口没有副作用（不改已读）；已读由前端在
用户打开邮件后显式调用 POST /messages/{id}/flags，与服务器 Seen 标志对账。
"""

from __future__ import annotations

import base64
import binascii
import json
import logging
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ..database import get_db
from ..models.mail_content import MailMessage, MailThread
from ..schemas.mail import MailFolderOut
from ..schemas.mail_content import (
    MailFlagsIn,
    MailFlagsOut,
    MailJobViewIn,
    MailJobViewOut,
    MailMessageDetailOut,
    MailMessageListOut,
    MailRecognitionConfirmIn,
    MailRecognitionConfirmOut,
    MailReminderRefOut,
    MailReplyDraftOut,
    MailThreadMessagesOut,
    MailTrackRefOut,
)
from ..services import mail_links
from ..services.mail import queries as mail_queries
from ..services.mail.html_style_sanitize import MAIL_BODY_RENDER_VERSION
from .mail_common import (
    account_of,
    current_dataset_key,
    folder_of,
    get_message,
    get_thread,
    message_item_out,
    thread_brief,
)
from .mail_context import context_out, message_detail_out, recognition_out, reply_recipients

logger = logging.getLogger(__name__)

router = APIRouter(tags=["mail"])


@router.get("/folders", response_model=list[MailFolderOut])
def list_folders(account_id: int | None = Query(default=None), db: Session = Depends(get_db)):
    rows = mail_queries.folders(db, current_dataset_key(), account_id=account_id)
    from .mail_common import folder_out

    return [folder_out(row) for row in rows]


def _encode_cursor(message: MailMessage) -> str:
    payload = json.dumps(
        {"at": message.received_at.isoformat(), "id": message.id}, separators=(",", ":")
    )
    return base64.urlsafe_b64encode(payload.encode("utf-8")).decode("ascii")


def _decode_cursor(cursor: str) -> tuple[datetime, int] | None:
    if not cursor:
        return None
    try:
        raw = base64.urlsafe_b64decode(cursor.encode("ascii")).decode("utf-8")
        data = json.loads(raw)
        return datetime.fromisoformat(str(data["at"])), int(data["id"])
    except (ValueError, KeyError, TypeError, binascii.Error):
        raise HTTPException(status_code=400, detail="分页游标无效") from None


@router.get("/messages", response_model=MailMessageListOut)
def list_messages(
    view: str = Query(default="all"),
    account_id: int | None = Query(default=None),
    keyword: str = Query(default=""),
    has_attachment: bool | None = Query(default=None),
    needs_reply_only: bool = Query(default=False),
    exclude_sent: bool = Query(
        default=False,
        description="只保留对方来信（不显示已发送）；view=sent 时忽略",
    ),
    cursor: str = Query(default=""),
    limit: int = Query(default=30, ge=1, le=100),
    sort: str = Query(
        default="newest",
        description=(
            "newest(默认，游标分页) / oldest / unread / sender / category_priority；"
            "非 newest 时忽略 cursor 且不返回 next_cursor"
        ),
    ),
    db: Session = Depends(get_db),
):
    if view not in {"all", "job", "starred", "unread", "sent", "drafts", "spam"}:
        raise HTTPException(status_code=400, detail="未知的邮件视图")
    effective_sort = mail_queries.normalize_sort(sort)
    marker = _decode_cursor(cursor) if effective_sort == "newest" else None
    try:
        rows, total = mail_queries.query_messages(
            db,
            current_dataset_key(),
            view=view,
            account_id=account_id,
            keyword=keyword,
            has_attachment=has_attachment,
            needs_reply_only=needs_reply_only,
            cursor=marker,
            limit=limit,
            sort=effective_sort,
            exclude_sent=exclude_sent,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    thread_ids = {message.thread_id for message, _folder, _account in rows if message.thread_id}
    threads = mail_queries.threads_by_ids(db, thread_ids)
    items = [
        message_item_out(message, folder, account, threads.get(message.thread_id or -1))
        for message, folder, account in rows
    ]
    next_cursor = (
        _encode_cursor(rows[-1][0]) if effective_sort == "newest" and len(rows) == limit else None
    )
    return MailMessageListOut(
        items=items,
        total=total,
        next_cursor=next_cursor,
        view=view,  # type: ignore[arg-type]
    )


def _load_detail(db: Session, message: MailMessage) -> MailMessageDetailOut:
    folder = folder_of(db, message)
    account = account_of(db, message.account_id)
    if account is None:
        raise HTTPException(status_code=404, detail="邮箱账户不存在或已解绑")
    thread = get_thread(db, message.thread_id) if message.thread_id else None
    body_missing = not message.body_text and not message.body_html
    version_stale = message.body_render_version < MAIL_BODY_RENDER_VERSION
    if message.origin == "remote" and (body_missing or version_stale):
        _ensure_body(db, message)
    return message_detail_out(db, message, thread, account, folder)


def _ensure_body(db: Session, message: MailMessage) -> None:
    """正文按需拉取：失败只记录（列表/标题仍可读），不让详情接口整体 500。"""
    try:
        from ..services.mail.sync import ensure_body

        ensure_body(db, message)
    except Exception as exc:  # noqa: BLE001 - 第三方协议异常统一降级
        logger.warning("邮件正文按需拉取失败 id=%s：%s", message.id, type(exc).__name__)


@router.get("/messages/{message_id}", response_model=MailMessageDetailOut)
def read_message(message_id: int, db: Session = Depends(get_db)):
    message = get_message(db, message_id)
    return _load_detail(db, message)


@router.post("/messages/{message_id}/flags", response_model=MailFlagsOut)
def update_flags(message_id: int, payload: MailFlagsIn, db: Session = Depends(get_db)):
    message = get_message(db, message_id)
    if payload.is_read is None and payload.is_starred is None:
        raise HTTPException(status_code=400, detail="没有要更新的邮件状态")
    try:
        from ..services.mail.flags import set_message_flags

        is_read, is_starred = set_message_flags(
            db, message.id, is_read=payload.is_read, is_starred=payload.is_starred
        )
    except Exception as exc:  # noqa: BLE001 - 远端失败要让用户知道，本地不改
        from ..services.mail.flags import MailFlagError

        if isinstance(exc, MailFlagError):
            raise HTTPException(status_code=502, detail=str(exc)) from exc
        raise
    return MailFlagsOut(message_id=message.id, is_read=is_read, is_starred=is_starred)


@router.get("/messages/{message_id}/reply-draft", response_model=MailReplyDraftOut)
def read_reply_draft(message_id: int, db: Session = Depends(get_db)):
    message = get_message(db, message_id)
    account = account_of(db, message.account_id)
    if account is None:
        raise HTTPException(status_code=404, detail="邮箱账户不存在或已解绑")
    to, cc, can_reply, can_reply_all, reason = reply_recipients(message, account)
    subject = message.subject or ""
    if not subject.lower().startswith("re:"):
        subject = f"Re: {subject}"
    quoted = (message.body_text or message.snippet or "").strip()
    quoted_lines = "\n".join(f"> {line}" for line in quoted.splitlines()[:80])
    stamp = message.received_at.strftime("%Y-%m-%d %H:%M")
    sender = message.from_name or message.from_address
    # Q-15：正文只返回用户要写的内容（空），引用单独放 ``quoted_text``。
    # 旧实现在这里拼「称呼 + 三个空行 + 引用头 + > 原文」，两个后果：「自己转给自己」时
    # 变成自称自呼，且前端又从正文里解析一遍引用（同一份内容出现两次）。
    # 引用不能丢——``in_reply_to_message_id`` 只做线程关联，发送时不会由服务端注入原文，
    # 所以由前端在发送那一刻把 ``quoted_text`` 拼回 ``body_text`` 一次（存草稿时分开存）。
    quoted_text = f"在 {stamp}，{sender} 写道：\n{quoted_lines}" if quoted_lines else ""
    return MailReplyDraftOut(
        account_id=account.id,
        in_reply_to_message_id=message.id,
        thread_id=message.thread_id,
        to=to,
        cc=cc,
        subject=subject,
        body_text="",
        quoted_text=quoted_text,
        can_reply_all=can_reply_all,
        can_reply=can_reply,
        reply_all_reason=reason,
    )


@router.post("/messages/{message_id}/job-view", response_model=MailJobViewOut)
def update_job_view(message_id: int, payload: MailJobViewIn, db: Session = Depends(get_db)):
    message = get_message(db, message_id)
    thread = db.get(MailThread, message.thread_id) if message.thread_id else None
    if thread is None:
        raise HTTPException(status_code=400, detail="这封邮件还没有会话归属，暂时无法加入求职视图")
    try:
        result = mail_links.set_job_view(db, thread, message, payload)
    except mail_links.MailLinkError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return MailJobViewOut(**result)


@router.post("/messages/{message_id}/recognition/confirm", response_model=MailRecognitionConfirmOut)
def confirm_recognition(
    message_id: int, payload: MailRecognitionConfirmIn, db: Session = Depends(get_db)
):
    message = get_message(db, message_id)
    thread = db.get(MailThread, message.thread_id) if message.thread_id else None
    if thread is None:
        raise HTTPException(status_code=400, detail="这封邮件还没有会话归属，无法确认进度")
    try:
        result = mail_links.confirm_recognition(db, thread, message, payload)
    except mail_links.MailLinkError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    track = result.get("track")
    reminder = result.get("reminder")
    return MailRecognitionConfirmOut(
        applied=list(result.get("applied") or []),
        track=MailTrackRefOut(**track) if track else None,
        reminder=MailReminderRefOut(**reminder) if reminder else None,
        message=str(result.get("message") or ""),
    )


@router.get("/threads/{thread_id}", response_model=MailThreadMessagesOut)
def read_thread(thread_id: int, db: Session = Depends(get_db)):
    thread = get_thread(db, thread_id)
    rows = mail_queries.thread_messages_with_account(db, thread.id)
    items = [
        message_item_out(message, folder, account, thread) for message, folder, account in rows
    ]
    anchor = next(
        (message for message, _folder, _account in rows if not message.is_sent),
        rows[0][0] if rows else None,
    )
    context = context_out(db, thread, anchor) if anchor is not None else None
    return MailThreadMessagesOut(
        thread=thread_brief(thread),
        messages=items,
        context=context,  # type: ignore[arg-type]
        recognition=recognition_out(thread),
        job_view=thread.job_view,  # type: ignore[arg-type]
        linked_job_id=thread.linked_job_id,
        linked_track_id=thread.linked_track_id,
        link_source=thread.link_source,  # type: ignore[arg-type]
    )
