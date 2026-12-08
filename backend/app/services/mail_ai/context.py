# SPDX-License-Identifier: Apache-2.0
"""邮件 AI 起草的上下文解析：这次到底看哪封邮件/哪些往来/哪个岗位。

只取"必要上下文"（任务书 2.7）：当前邮件、同会话最近 4 封、已关联岗位/进度、用户偏好。
**不读附件内容、不读凭据、不跨账户拼邮件**——附件只统计数量并在 prompt 里说明"内容不可见"。

模式语义在这里落地（与任务书 2.3 一致）：
- reply 只回发件人，Reply-To 优先；
- reply_all = 发件人 + 原 To/Cc 里的其他人，排除当前发件账户并去重（BCC 不可见、不参与）；
- forward 主题加 Fwd:；compose 用请求里的收件人/主题/当前草稿。
"""

from __future__ import annotations

from dataclasses import dataclass, replace

from sqlalchemy.orm import Session

from ...models.job import Job
from ...models.mail_account import MailAccount
from ...models.mail_content import MailAttachment, MailMessage, MailThread
from ...models.tracker import ApplicationTrack, status_label
from ...schemas.mail_ai import MailAiDraftIn

#: 上下文截断：当前邮件/当前草稿正文、会话历史单封。
MAX_CONTEXT_BODY_CHARS = 6_000
MAX_HISTORY_MESSAGES = 4
MAX_HISTORY_MESSAGE_CHARS = 1_200
#: 关联岗位描述截断（岗位解读够用即可，不要把整份 JD 灌进去）。
MAX_JOB_DESCRIPTION_CHARS = 1_500

_REPLY_PREFIXES = ("re:", "re：", "回复:", "回复：")
_FORWARD_PREFIXES = ("fwd:", "fw:", "转发:", "转发：")


@dataclass(frozen=True)
class DraftContext:
    """本次起草实际用到的上下文（只存在于本次调用，不落库）。"""

    mode: str
    subject: str = ""
    message: MailMessage | None = None
    thread: MailThread | None = None
    job: Job | None = None
    track: ApplicationTrack | None = None
    account: MailAccount | None = None
    to: tuple[str, ...] = ()
    cc: tuple[str, ...] = ()
    history: tuple[MailMessage, ...] = ()
    compose_body: str = ""
    attachments_count: int = 0
    context_used: tuple[str, ...] = ()
    material_categories: tuple[str, ...] = ()
    error: str = ""


def _dataset_key() -> str:
    from ...runtime import dataset_scope  # 函数级导入：与其它邮件服务同口径

    return dataset_scope.current_dataset_id()


def _addresses(raw: object) -> list[str]:
    addresses: list[str] = []
    if not isinstance(raw, list):
        return addresses
    for item in raw:
        if isinstance(item, dict):
            address = str(item.get("address") or "").strip().lower()
        else:
            address = str(item or "").strip().lower()
        if address and address not in addresses:
            addresses.append(address)
    return addresses


def _prefix_subject(subject: str, prefixes: tuple[str, ...], prefix: str) -> str:
    text = (subject or "").strip()
    if text.casefold().startswith(prefixes):
        return text
    return f"{prefix}{text}" if text else prefix.strip()


def _load_message(db: Session, message_id: int | None, thread_id: int | None) -> MailMessage | None:
    """按 message_id 优先、thread_id 兜底取邮件；跨数据集/墓碑一律当不存在。"""
    if message_id is not None:
        message = db.get(MailMessage, int(message_id))
        if message is None or message.dataset_key != _dataset_key():
            return None
        return message
    if thread_id is None:
        return None
    thread = db.get(MailThread, int(thread_id))
    if thread is None or thread.dataset_key != _dataset_key():
        return None
    return (
        db.query(MailMessage)
        .filter(
            MailMessage.thread_id == thread.id,
            MailMessage.remote_deleted_at.is_(None),
            MailMessage.is_sent.is_(False),
        )
        .order_by(MailMessage.received_at.desc(), MailMessage.id.desc())
        .first()
    )


def _load_history(db: Session, message: MailMessage) -> tuple[MailMessage, ...]:
    if message.thread_id is None:
        return ()
    rows = (
        db.query(MailMessage)
        .filter(
            MailMessage.thread_id == message.thread_id,
            MailMessage.id != message.id,
            MailMessage.remote_deleted_at.is_(None),
        )
        .order_by(MailMessage.received_at.desc(), MailMessage.id.desc())
        .limit(MAX_HISTORY_MESSAGES)
        .all()
    )
    return tuple(reversed(rows))


def _load_account(db: Session, account_id: int | None) -> MailAccount | None:
    if account_id is None:
        return None
    account = db.get(MailAccount, int(account_id))
    if account is None or account.dataset_key != _dataset_key():
        return None
    return account


def reply_recipients(
    message: MailMessage, account: MailAccount | None, mode: str
) -> tuple[tuple[str, ...], tuple[str, ...]]:
    """算出 (to, cc)。

    回复优先 Reply-To；reply_all 排除当前账户邮箱并去重；BCC 不可见，永不参与。
    """
    own = {account.email_address.strip().lower()} if account and account.email_address else set()
    reply_to = _addresses(message.reply_to_list)
    primary = reply_to[0] if reply_to else (message.from_address or "").strip().lower()
    others_to = [
        address
        for address in _addresses(message.to_list)
        if address not in own and address != primary
    ]
    others_cc = [
        address
        for address in _addresses(message.cc_list)
        if address not in own and address != primary
    ]
    if mode == "forward":
        return (), ()
    if mode == "reply":
        return ((primary,) if primary else ()), ()
    to = [primary] if primary else []
    to.extend(address for address in others_to if address not in to)
    cc = [address for address in others_cc if address not in to]
    return tuple(to), tuple(cc)


def _preference_labels(requirements: dict) -> tuple[str, ...]:
    if requirements.get("tone") or requirements.get("length") or requirements.get("language"):
        return ("写作偏好（本次要求优先）",)
    return ()


def _base_labels(context: DraftContext) -> list[str]:
    labels: list[str] = []
    if context.message is not None:
        labels.append(f"当前邮件：{context.message.subject or '（无主题）'}")
    if context.history:
        labels.append(f"会话历史 {len(context.history)} 封（只取最近的必要往来）")
    if context.job is not None:
        labels.append(f"关联岗位：{context.job.company} · {context.job.title}")
    if context.track is not None:
        labels.append(
            f"求职进度：{context.track.company} · {context.track.title}"
            f"（{status_label(context.track.status)}）"
        )
    if context.to or context.cc:
        labels.append(f"收件人：{', '.join((*context.to, *context.cc))}")
    if context.attachments_count:
        labels.append(f"邮件附件 {context.attachments_count} 个（未读取内容）")
    if context.compose_body:
        labels.append("用户当前草稿")
    return labels


def _build_compose_context(db: Session, request: MailAiDraftIn, requirements: dict) -> DraftContext:
    account = _load_account(db, request.account_id)
    context = DraftContext(
        mode="compose",
        subject=request.subject.strip(),
        account=account,
        to=tuple(_addresses(request.to)),
        compose_body=request.body_text or "",
        material_categories=("用户当前草稿", "用户要求"),
    )
    labels = _base_labels(context)
    labels.extend(_preference_labels(requirements))
    return replace(context, context_used=tuple(labels))


def build_context(db: Session, request: MailAiDraftIn, requirements: dict) -> DraftContext:
    """按请求解析起草上下文；找不到邮件时返回带 error 的 DraftContext。"""
    mode = request.mode
    if mode == "compose":
        return _build_compose_context(db, request, requirements)
    message = _load_message(db, request.message_id, request.thread_id)
    if message is None:
        return DraftContext(mode=mode, error="找不到要处理的邮件（可能已从服务器删除）。")
    thread = db.get(MailThread, message.thread_id) if message.thread_id else None
    account = _load_account(db, request.account_id or message.account_id)
    to, cc = reply_recipients(message, account, mode)
    if mode == "forward":
        subject = _prefix_subject(message.subject, _FORWARD_PREFIXES, "Fwd: ")
    else:
        subject = _prefix_subject(message.subject, _REPLY_PREFIXES, "Re: ")
    job = db.get(Job, thread.linked_job_id) if thread and thread.linked_job_id else None
    track: ApplicationTrack | None = None
    if thread is not None and thread.linked_track_id:
        track = db.get(ApplicationTrack, thread.linked_track_id)
        if track is not None and track.deleted_at is not None:
            track = None
    attachments_count = (
        db.query(MailAttachment).filter(MailAttachment.message_id == message.id).count()
    )
    context = DraftContext(
        mode=mode,
        subject=subject,
        message=message,
        thread=thread,
        job=job,
        track=track,
        account=account,
        to=to,
        cc=cc,
        history=_load_history(db, message),
        attachments_count=int(attachments_count),
        material_categories=("当前邮件", "会话历史", "关联岗位", "用户要求"),
    )
    labels = _base_labels(context)
    labels.extend(_preference_labels(requirements))
    return replace(context, context_used=tuple(labels))


__all__ = [
    "MAX_CONTEXT_BODY_CHARS",
    "MAX_HISTORY_MESSAGE_CHARS",
    "MAX_HISTORY_MESSAGES",
    "MAX_JOB_DESCRIPTION_CHARS",
    "DraftContext",
    "build_context",
    "reply_recipients",
]
