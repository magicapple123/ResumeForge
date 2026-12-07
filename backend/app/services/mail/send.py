# SPDX-License-Identifier: Apache-2.0
"""发送邮件：先落本地草稿 → 解析附件 → SMTP 发送 → 本地已发送副本 → 投递账本。

契约要求（第 3 节与任务书 2.3）：

- **发送失败保留草稿与附件选择**：失败时 `mail_draft.status=failed` + 可读错误，
  payload 原样保留，绝不静默丢失；
- 成功后写本地已发送副本（`origin=local`、含附件行），并尝试 APPEND 到服务器
  已发送文件夹——APPEND 失败只给 warning，不影响"发送成功"；
- 带内部简历附件且已关联岗位时，复用现有快照语义落 `source="mail"` 投递记录；
  **不推进求职进度、不创建提醒**。

收件人推导遵循邮件协议：回复优先 Reply-To；回复全部带上原 To/Cc、排除当前发件
账户并去重；BCC 不参与推导。头注入（CRLF）在 outgoing 构造层统一剥除。
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy.orm import Session

from ...models.mail_account import (
    MAIL_ACCOUNT_ACTIVE,
    MAIL_ACCOUNT_REAUTH_REQUIRED,
    MAIL_FOLDER_SENT,
    MailAccount,
    MailFolder,
)
from ...models.mail_content import (
    MAIL_ATTACHMENT_STATUS_CACHED,
    MAIL_ORIGIN_LOCAL,
    MailAttachment,
    MailMessage,
    MailThread,
)
from ...models.mail_sync import (
    MAIL_DRAFT_REPLY,
    MAIL_DRAFT_REPLY_ALL,
    MAIL_DRAFT_STATUS_FAILED,
    MAIL_DRAFT_STATUS_LOCAL,
    MAIL_DRAFT_STATUS_SENDING,
    MAIL_DRAFT_STATUS_SENT,
    MailDraft,
)
from ...models.profile import utcnow
from ...schemas.mail_content import MailSendIn
from . import thread_merge
from .attachments import ResolvedAttachment, resolve_picks
from .common import dataset_key, snippet_from
from .delivery import create_mail_delivery
from .flags import MailFlagError
from .html_sanitize import sanitize_html
from .outgoing import build_raw, clean_header_value, make_message_id
from .provider.base import (
    MAIL_FLAG_SEEN,
    MailProviderError,
    OutgoingAttachment,
    OutgoingMessage,
    RemoteAddress,
)
from .thread_merge import refresh_thread

logger = logging.getLogger(__name__)

_ADDRESS_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


@dataclass
class SendResult:
    ok: bool
    message_id: str
    sent_at: datetime
    local_message_id: int | None = None
    delivery_record_id: int | None = None
    remote_saved: bool = False
    warning: str = ""
    thread_id: int | None = None


class MailSendError(Exception):
    """发送失败：`saved_draft_id` 指出用户内容还在哪条草稿里。"""

    def __init__(
        self,
        message: str,
        *,
        saved_draft_id: int | None = None,
        retryable: bool = False,
        code: str = "send_failed",
    ):
        super().__init__(message)
        self.message = message
        self.saved_draft_id = saved_draft_id
        self.retryable = retryable
        self.code = code


def _safe_message(error: str) -> str:
    return " ".join(str(error or "").split())[:1000]


def _provider_for(db: Session, account: MailAccount, provider_factory):
    if provider_factory is not None:
        return provider_factory(account)
    from .accounts import build_provider_for_account

    return build_provider_for_account(db, account)


def _payload_dump(payload) -> dict:
    if hasattr(payload, "model_dump"):
        data = payload.model_dump()
    elif isinstance(payload, dict):
        data = dict(payload)
    else:
        data = dict(getattr(payload, "__dict__", {}))
    attachments = []
    for pick in data.get("attachments") or []:
        attachments.append(pick.model_dump() if hasattr(pick, "model_dump") else dict(pick))
    data["attachments"] = attachments
    return data


def _load_account(db: Session, account_id: int) -> MailAccount:
    account = db.get(MailAccount, int(account_id))
    if account is None or account.dataset_key != dataset_key():
        raise MailSendError("发件邮箱不存在", code="account_missing")
    if account.status == MAIL_ACCOUNT_REAUTH_REQUIRED:
        raise MailSendError("该邮箱授权已失效，请先重新授权", code="account_reauth")
    if account.status != MAIL_ACCOUNT_ACTIVE:
        raise MailSendError("该邮箱已停用，无法发信", code="account_inactive")
    return account


def _load_draft(db: Session, payload, data: dict, account: MailAccount) -> MailDraft:
    if payload.draft_id:
        draft = db.get(MailDraft, int(payload.draft_id))
        if draft is None or draft.dataset_key != dataset_key():
            raise MailSendError("草稿不存在", code="draft_missing")
        draft.payload = {**(draft.payload or {}), **data}
        draft.account_id = account.id
        draft.kind = payload.kind
        draft.thread_id = payload.thread_id or draft.thread_id
        draft.in_reply_to_message_id = (
            payload.in_reply_to_message_id or draft.in_reply_to_message_id
        )
        return draft
    draft = MailDraft(
        dataset_key=dataset_key(),
        account_id=account.id,
        kind=payload.kind,
        status=MAIL_DRAFT_STATUS_LOCAL,
        thread_id=payload.thread_id,
        in_reply_to_message_id=payload.in_reply_to_message_id,
        payload=data,
    )
    db.add(draft)
    return draft


def _mark_failed(
    db: Session, draft: MailDraft, message: str, account: MailAccount | None, code: str
) -> None:
    draft.status = MAIL_DRAFT_STATUS_FAILED
    draft.error = _safe_message(message)
    if account is not None and code == "auth_failed":
        account.status = MAIL_ACCOUNT_REAUTH_REQUIRED
        account.status_reason = "邮箱授权已失效，请重新授权"
    db.commit()
    logger.info("邮件发送失败 draft_id=%s code=%s", draft.id, code)


def _address_headers(payload, original: MailMessage | None, account: MailAccount):
    """计算信封收件人与回复头；返回 (to, cc, bcc, subject, headers)。"""
    to = [RemoteAddress(name="", address=str(item).strip()) for item in payload.to]
    cc = [RemoteAddress(name="", address=str(item).strip()) for item in payload.cc]
    bcc = [RemoteAddress(name="", address=str(item).strip()) for item in payload.bcc]
    headers: dict[str, str] = {}
    subject = clean_header_value(payload.subject, 500)
    self_address = account.email_address.casefold()
    if payload.kind in (MAIL_DRAFT_REPLY, MAIL_DRAFT_REPLY_ALL) and original is not None:
        if not to:
            reply_to = ""
            for item in original.reply_to_list or []:
                if isinstance(item, dict) and item.get("address"):
                    reply_to = str(item["address"])
                    break
            address = reply_to or original.from_address
            if address:
                to = [RemoteAddress(name=original.from_name or "", address=address)]
        if payload.kind == MAIL_DRAFT_REPLY_ALL and not cc:
            taken = {self_address, *(item.address.casefold() for item in to)}
            cc_addresses: list[str] = []
            for item in [*(original.to_list or []), *(original.cc_list or [])]:
                if not isinstance(item, dict):
                    continue
                address = str(item.get("address") or "").strip()
                if not address or address.casefold() in taken:
                    continue
                if address.casefold() in [existing.casefold() for existing in cc_addresses]:
                    continue
                cc_addresses.append(address)
            cc = [RemoteAddress(name="", address=address) for address in cc_addresses]
        if original.message_id:
            headers["In-Reply-To"] = f"<{original.message_id}>"
            references = [*list(original.references or []), original.message_id]
            headers["References"] = " ".join(
                f"<{str(item).strip('<>')}>" for item in references if str(item).strip()
            )
        if not subject:
            subject = _reply_subject(original.subject)
    for item in (*to, *cc, *bcc):
        if not _ADDRESS_RE.match(item.address):
            raise MailSendError("收件人地址格式不正确，请检查后重试", code="invalid_recipient")
    if not to:
        raise MailSendError("请至少填写一个收件人", code="no_recipient")
    return to, cc, bcc, subject, headers


def _reply_subject(subject: str) -> str:
    text = (subject or "").strip()
    if text.casefold().startswith(("re:", "回复:")):
        return text[:500]
    return f"Re: {text}".strip()[:500]


def _sent_folder(db: Session, account: MailAccount, provider) -> MailFolder:
    folder = (
        db.query(MailFolder)
        .filter(MailFolder.account_id == account.id, MailFolder.role == MAIL_FOLDER_SENT)
        .order_by(MailFolder.id.asc())
        .first()
    )
    if folder is not None:
        return folder
    remote_name = "Sent"
    try:
        for remote in provider.list_folders():
            if remote.role == MAIL_FOLDER_SENT:
                remote_name = remote.name
                break
    except MailProviderError:
        logger.info("发送后未能列出服务器文件夹，使用默认已发送名 account_id=%s", account.id)
    folder = MailFolder(
        dataset_key=dataset_key(),
        account_id=account.id,
        remote_name=remote_name[:255],
        display_name="已发送",
        role=MAIL_FOLDER_SENT,
    )
    db.add(folder)
    db.flush()
    return folder


def _write_local_copy(
    db: Session,
    *,
    account: MailAccount,
    payload,
    original: MailMessage | None,
    receipt,
    to: list[RemoteAddress],
    cc: list[RemoteAddress],
    bcc: list[RemoteAddress],
    subject: str,
    headers: dict[str, str],
    attachments: list[ResolvedAttachment],
    provider,
) -> tuple[MailMessage, MailThread]:
    folder = _sent_folder(db, account, provider)
    now = utcnow()
    message = MailMessage(
        dataset_key=dataset_key(),
        account_id=account.id,
        folder_id=folder.id,
        message_id=receipt.message_id,
        in_reply_to=(headers.get("In-Reply-To") or "").strip("<>"),
        references=[
            str(item).strip("<>")
            for item in (headers.get("References") or "").split(" ")
            if str(item).strip()
        ],
        subject=subject,
        from_name=(account.display_name or "")[:200],
        from_address=account.email_address[:320],
        to_list=[{"name": item.name, "address": item.address} for item in to],
        cc_list=[{"name": item.name, "address": item.address} for item in cc],
        bcc_list=[{"name": item.name, "address": item.address} for item in bcc],
        sent_at=now,
        received_at=now,
        snippet=snippet_from(payload.body_text, 200),
        body_text=payload.body_text or "",
        body_html=sanitize_html(payload.body_html or ""),
        has_attachment=bool(attachments),
        is_read=True,
        is_sent=True,
        is_draft=False,
        origin=MAIL_ORIGIN_LOCAL,
    )
    db.add(message)
    db.flush()
    for item in attachments:
        db.add(
            MailAttachment(
                dataset_key=dataset_key(),
                message_id=message.id,
                filename=item.filename[:255],
                content_type=(item.content_type or "application/octet-stream")[:128],
                size_bytes=len(item.data),
                source=item.source,
                source_ref=item.source_ref[:500],
                user_file_id=item.user_file_id,
                resume_id=item.resume_id,
                external_resume_id=item.external_resume_id,
                status=MAIL_ATTACHMENT_STATUS_CACHED,
            )
        )
    thread: MailThread
    if original is not None and original.thread_id is not None:
        message.thread_id = original.thread_id
        parent_thread = db.get(MailThread, original.thread_id)
        if parent_thread is not None:
            refresh_thread(db, parent_thread)
            thread = parent_thread
        else:
            thread = thread_merge.assign_thread(db, message)
    else:
        thread = thread_merge.assign_thread(db, message)
    db.flush()
    return message, thread


def _append_sent(provider, folder: MailFolder, outgoing: OutgoingMessage) -> tuple[bool, str]:
    try:
        raw, _message_id = build_raw(outgoing)
        provider.append(folder.remote_name, raw, flags=frozenset({MAIL_FLAG_SEEN}))
        return True, ""
    except MailProviderError as exc:
        logger.info("已发送副本 APPEND 失败 code=%s", exc.code)
        return False, "邮件已发送，但未能保存到邮箱的「已发送」文件夹"


def send_mail(db: Session, payload: MailSendIn, *, provider_factory=None) -> SendResult:
    """发送一封邮件；失败抛 `MailSendError`（草稿与附件选择保留）。"""
    account = _load_account(db, payload.account_id)
    data = _payload_dump(payload)
    draft: MailDraft | None = None
    provider = None
    try:
        draft = _load_draft(db, payload, data, account)
        draft.status = MAIL_DRAFT_STATUS_SENDING
        db.commit()
        try:
            resolved = resolve_picks(db, payload.attachments, account=account)
        except Exception as exc:  # noqa: BLE001 - 附件错误转发送错误且保留草稿
            from .attachments import MailAttachmentError

            if isinstance(exc, MailAttachmentError):
                _mark_failed(db, draft, exc.message, account, exc.code)
                raise MailSendError(
                    exc.message, saved_draft_id=draft.id, retryable=False, code=exc.code
                ) from exc
            raise
        original = None
        if payload.in_reply_to_message_id:
            original = db.get(MailMessage, int(payload.in_reply_to_message_id))
            if original is None or original.dataset_key != dataset_key():
                raise MailSendError("原邮件不存在或已删除，请重新打开回复", code="message_missing")
        to, cc, bcc, subject, headers = _address_headers(payload, original, account)
        message_id = make_message_id(account.email_address)
        headers["Message-ID"] = message_id
        outgoing = OutgoingMessage(
            from_address=account.email_address,
            to=tuple(to),
            cc=tuple(cc),
            bcc=tuple(bcc),
            subject=subject,
            body_text=payload.body_text or "",
            body_html=payload.body_html or "",
            headers=headers,
            attachments=tuple(
                OutgoingAttachment(
                    filename=item.filename, content_type=item.content_type, data=item.data
                )
                for item in resolved
            ),
        )
        provider = _provider_for(db, account, provider_factory)
        try:
            receipt = provider.send(outgoing)
        except MailProviderError as exc:
            _mark_failed(db, draft, exc.message, account, exc.code)
            raise MailSendError(
                exc.message,
                saved_draft_id=draft.id,
                retryable=exc.retryable,
                code=exc.code,
            ) from exc
        if not receipt.message_id:
            receipt.message_id = message_id
        message, thread = _write_local_copy(
            db,
            account=account,
            payload=payload,
            original=original,
            receipt=receipt,
            to=to,
            cc=cc,
            bcc=bcc,
            subject=subject,
            headers=headers,
            attachments=resolved,
            provider=provider,
        )
        delivery_record = create_mail_delivery(
            db,
            account=account,
            thread=thread,
            message=message,
            attachments=resolved,
            job_id=payload.job_id,
        )
        draft.status = MAIL_DRAFT_STATUS_SENT
        draft.error = ""
        draft.thread_id = thread.id
        draft.in_reply_to_message_id = original.id if original is not None else None
        db.commit()
        sent_at = message.sent_at or utcnow()
        folder = db.get(MailFolder, message.folder_id)
        remote_saved, warning = (False, "")
        if folder is not None:
            remote_saved, warning = _append_sent(provider, folder, outgoing)
        return SendResult(
            ok=True,
            message_id=receipt.message_id,
            sent_at=sent_at,
            local_message_id=int(message.id),
            delivery_record_id=int(delivery_record.id) if delivery_record is not None else None,
            remote_saved=remote_saved,
            warning=warning,
            thread_id=int(thread.id),
        )
    except MailSendError as exc:
        if draft is not None and draft.status != MAIL_DRAFT_STATUS_SENT:
            _mark_failed(db, draft, exc.message, account, exc.code)
            if exc.saved_draft_id is None:
                # 参数校验类失败在创建 Provider 之前就抛了：把草稿 id 补进用户可见错误，
                # 前端的"失败后继续改草稿"入口才有落点。
                raise MailSendError(
                    exc.message,
                    saved_draft_id=int(draft.id),
                    retryable=exc.retryable,
                    code=exc.code,
                ) from exc
        raise
    except MailFlagError as exc:
        if draft is not None:
            _mark_failed(db, draft, exc.message, account, exc.code)
        raise MailSendError(
            exc.message, saved_draft_id=draft.id if draft else None, code=exc.code
        ) from exc
    except Exception as exc:  # noqa: BLE001 - 未知异常也要保留草稿
        logger.exception("邮件发送出现未预期异常 account_id=%s", account.id)
        if draft is not None:
            _mark_failed(db, draft, "发送时发生内部错误，请稍后重试", account, "send_failed")
        raise MailSendError(
            "发送时发生内部错误，请稍后重试", saved_draft_id=draft.id if draft else None
        ) from exc
    finally:
        if provider is not None:
            provider.close()


__all__ = ["MailSendError", "SendResult", "send_mail"]
