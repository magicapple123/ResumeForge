# SPDX-License-Identifier: Apache-2.0
"""附件解析：内部简历 / 外部简历 / 设备文件 / 远端附件。

三类来源统一由 API 接收 `MailAttachmentPick`，**发送时才解析成字节**：

- `internal_resume`：复用现有精确导出管线（`build_export_delivery`），绝不另写一套渲染；
- `external_resume`：读 `external_resume + user_file` 原件字节，不套内部导出；
- `device`：按 `user_file_id` 读已有副本（上传由 API 层调用现有 user_files 服务完成）；
- `remote`：按需从服务器下载并缓存到运行时目录（见 cache.py）。

大小边界（契约第 4 节）：单文件 25MB、合计 40MB；文件名去路径分隔符与控制字符。
"""

from __future__ import annotations

import json
import logging
from collections.abc import Iterable
from dataclasses import dataclass

from sqlalchemy.orm import Session

from ...models.external_resume import ExternalResume
from ...models.mail_account import MailFolder
from ...models.mail_content import (
    MAIL_ATTACHMENT_DEVICE,
    MAIL_ATTACHMENT_EXTERNAL_RESUME,
    MAIL_ATTACHMENT_INTERNAL_RESUME,
    MAIL_ATTACHMENT_REMOTE,
    MAIL_ATTACHMENT_STATUS_CACHED,
    MailAttachment,
    MailMessage,
)
from ...models.resume import ResumeRecord
from ...models.user_file import UserFile
from ...schemas.resume_document import DocumentValidationError
from .. import trash, user_files
from ..export_pipeline import ExportRequest, RenderContext, build_export_delivery
from ..external_resumes import ExternalResumeFileMissing, resolve_original_path
from ..resume import document_io, document_versions
from ..resume.document_conversion_types import ConversionError
from ..resume.resume_delivery import (
    canonical_content_sha256,
    default_render_context,
    page_limit_or_default,
    render_page_limit,
)
from ..resume.resume_labels import DEFAULT_RESUME_LANGUAGE
from . import cache
from .common import normalize_message_id
from .mime import parse_raw
from .outgoing import sanitize_filename
from .provider.base import MailProvider, MailProviderError

logger = logging.getLogger(__name__)

MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024
MAX_TOTAL_ATTACHMENT_BYTES = 40 * 1024 * 1024
MAX_ATTACHMENT_COUNT = 10
ALLOWED_EXPORT_FORMATS = frozenset({"pdf", "docx"})


class MailAttachmentError(Exception):
    """附件解析失败（面向用户的中文消息 + 稳定错误码）。"""

    def __init__(self, message: str, *, code: str = "attachment_error"):
        super().__init__(message)
        self.message = message
        self.code = code


class MailAttachmentUnavailable(MailAttachmentError):
    """附件字节当前取不到（远端未缓存 / 原件丢失）。"""

    def __init__(self, message: str, *, code: str = "attachment_unavailable"):
        super().__init__(message, code=code)


@dataclass
class ResolvedAttachment:
    """解析后的附件：发送用字节 + 投递账本需要的导出元数据。"""

    filename: str
    content_type: str
    data: bytes
    source: str
    source_ref: str = ""
    user_file_id: int | None = None
    resume_id: int | None = None
    external_resume_id: int | None = None
    version_id: int | None = None
    export_format: str = ""
    artifact_sha256: str = ""
    source_content_sha256: str = ""
    pages: int | None = None
    content: dict | None = None
    render_context: dict | None = None


def _pick_value(pick, name: str, default=None):
    if isinstance(pick, dict):
        return pick.get(name, default)
    return getattr(pick, name, default)


def _render_context(values: dict) -> RenderContext:
    """把存档口径的 render_context 折成渲染上下文（「不限篇幅」语义单独带下去）。"""
    context = dict(values or {})
    raw_page_limit = page_limit_or_default(context.get("page_limit"))
    return RenderContext(
        template=context.get("template") or "classic",
        template_html=context.get("template_html") or "",
        style_config=context.get("style_config") or {},
        page_limit=render_page_limit(raw_page_limit),
        font_scale=context.get("font_scale") or "standard",
        format_config=context.get("format_config") or {},
        language=context.get("language") or DEFAULT_RESUME_LANGUAGE,
        page_limit_is_unlimited=raw_page_limit <= 0,
    )


def _resolve_internal(db: Session, pick) -> ResolvedAttachment:
    resume_id = _pick_value(pick, "resume_id")
    if not resume_id:
        raise MailAttachmentError("请选择要附上的内部简历", code="resume_missing")
    version_id = _pick_value(pick, "version_id")
    export_format = str(_pick_value(pick, "export_format", "pdf") or "pdf")
    if export_format not in ALLOWED_EXPORT_FORMATS:
        export_format = "pdf"
    record = trash.get_live(db, ResumeRecord, int(resume_id))
    if record is None:
        raise MailAttachmentError("简历记录不存在或已被删除", code="resume_missing")
    try:
        if version_id:
            version = document_versions.get_version(db, int(record.id), int(version_id))
            content = dict(version.content or {})
            render_context = dict(version.render_context or {})
        else:
            content = document_io.ensure_document_version(
                record.content,
                language=record.language,
                format_config=record.format_config or {},
                custom_fields=document_io.custom_field_definitions(db),
            )
            render_context = default_render_context(db, record)
    except (ConversionError, DocumentValidationError, LookupError) as exc:
        raise MailAttachmentError(
            "简历内容无法导出，请先在制作台修正后重试", code="resume_invalid"
        ) from exc
    try:
        delivery = build_export_delivery(
            ExportRequest(format=export_format),
            content,
            _render_context(render_context),
            source_resume_id=record.id,
        )
    except (ValueError, RuntimeError) as exc:
        raise MailAttachmentError(
            "简历导出失败，请先在制作台确认版式后重试", code="export_failed"
        ) from exc
    artifact = delivery.artifact
    filename = sanitize_filename(artifact.filename, fallback=f"resume.{export_format}")
    return ResolvedAttachment(
        filename=filename,
        content_type=(artifact.media_type or "").split(";")[0].strip()
        or "application/octet-stream",
        data=artifact.content,
        source=MAIL_ATTACHMENT_INTERNAL_RESUME,
        source_ref=_source_ref(
            {"resume_id": int(record.id), "version_id": version_id, "export_format": export_format}
        ),
        resume_id=int(record.id),
        version_id=int(version_id) if version_id else None,
        export_format=export_format,
        artifact_sha256=delivery.content_sha256,
        source_content_sha256=canonical_content_sha256(content),
        pages=artifact.pages,
        content=content,
        render_context=render_context,
    )


def _resolve_external(db: Session, pick) -> ResolvedAttachment:
    external_resume_id = _pick_value(pick, "external_resume_id")
    if not external_resume_id:
        raise MailAttachmentError("请选择要附上的外部简历", code="external_resume_missing")
    row = db.get(ExternalResume, int(external_resume_id))
    if row is None or trash.is_deleted(row):
        raise MailAttachmentError("外部简历不存在或已被删除", code="external_resume_missing")
    try:
        path = resolve_original_path(db, row)
        data = path.read_bytes()
    except ExternalResumeFileMissing as exc:
        raise MailAttachmentUnavailable(
            "外部简历原件已丢失，请重新上传后再发送", code="file_missing"
        ) from exc
    except OSError as exc:
        raise MailAttachmentUnavailable(
            "读取外部简历原件失败，请稍后重试", code="file_missing"
        ) from exc
    user_file = db.get(UserFile, row.file_id)
    filename = (user_file.original_name if user_file is not None else "") or row.name or "外部简历"
    content_type = (
        user_file.mime if user_file is not None else "application/octet-stream"
    ) or "application/octet-stream"
    return ResolvedAttachment(
        filename=sanitize_filename(filename, fallback="external-resume"),
        content_type=content_type,
        data=data,
        source=MAIL_ATTACHMENT_EXTERNAL_RESUME,
        source_ref=_source_ref({"external_resume_id": int(row.id)}),
        external_resume_id=int(row.id),
    )


def _resolve_device(db: Session, pick) -> ResolvedAttachment:
    user_file_id = _pick_value(pick, "user_file_id")
    if not user_file_id:
        raise MailAttachmentError("请选择要附上的文件", code="device_missing")
    user_file = db.get(UserFile, int(user_file_id))
    if user_file is None:
        raise MailAttachmentError("文件不存在或已被清理，请重新选择", code="device_missing")
    directory = user_files.user_files_dir(db.get_bind()).resolve()
    path = (directory / user_file.disk_name).resolve()
    if path.parent != directory or not path.is_file():
        raise MailAttachmentUnavailable("文件副本已丢失，请重新选择", code="file_missing")
    try:
        data = path.read_bytes()
    except OSError as exc:
        raise MailAttachmentUnavailable("读取文件失败，请稍后重试", code="file_missing") from exc
    return ResolvedAttachment(
        filename=sanitize_filename(
            user_file.original_name or f"file-{user_file.id}", fallback="file"
        ),
        content_type=user_file.mime or "application/octet-stream",
        data=data,
        source=MAIL_ATTACHMENT_DEVICE,
        source_ref=_source_ref({"user_file_id": int(user_file.id)}),
        user_file_id=int(user_file.id),
    )


def resolve_picks(db: Session, picks: Iterable, *, account=None) -> list[ResolvedAttachment]:
    """把请求里的附件引用解析成字节；全部校验通过才返回，失败抛 MailAttachmentError。"""
    _ = account
    pick_list = list(picks or [])
    if len(pick_list) > MAX_ATTACHMENT_COUNT:
        raise MailAttachmentError(
            f"一封邮件最多添加 {MAX_ATTACHMENT_COUNT} 个附件", code="too_many_attachments"
        )
    resolved: list[ResolvedAttachment] = []
    for pick in pick_list:
        source = str(_pick_value(pick, "source", "") or "")
        if source == MAIL_ATTACHMENT_INTERNAL_RESUME:
            item = _resolve_internal(db, pick)
        elif source == MAIL_ATTACHMENT_EXTERNAL_RESUME:
            item = _resolve_external(db, pick)
        elif source == MAIL_ATTACHMENT_DEVICE:
            item = _resolve_device(db, pick)
        else:
            raise MailAttachmentError("不支持的附件来源", code="unsupported_source")
        _validate_item(item)
        resolved.append(item)
    _validate_total(resolved)
    return resolved


def _validate_item(item: ResolvedAttachment) -> None:
    if not item.data:
        raise MailAttachmentError(f"附件「{item.filename}」是空文件", code="empty_attachment")
    if len(item.data) > MAX_ATTACHMENT_BYTES:
        raise MailAttachmentError(
            f"附件「{item.filename}」超过 25 MB，无法发送", code="attachment_too_large"
        )
    item.filename = sanitize_filename(item.filename, fallback="attachment")


def _validate_total(items: list[ResolvedAttachment]) -> None:
    total = sum(len(item.data) for item in items)
    if total > MAX_TOTAL_ATTACHMENT_BYTES:
        raise MailAttachmentError(
            "附件合计超过 40 MB，请减少附件后再发送", code="attachments_too_large"
        )


def _source_ref(payload: dict) -> str:
    return json.dumps(payload, ensure_ascii=False, sort_keys=True)


def _build_provider(db: Session, account, provider_factory) -> MailProvider:
    """统一 provider 注入约定：`provider_factory(account) -> MailProvider`。"""
    if provider_factory is not None:
        return provider_factory(account)
    from .accounts import build_provider_for_account

    return build_provider_for_account(db, account)


def resolve_message_attachment_bytes(
    db: Session, attachment: MailAttachment, *, provider_factory=None
) -> tuple[bytes, str, str]:
    """读取一封邮件/本地副本某条附件的字节：(bytes, filename, content_type)。

    - 远端附件：已缓存直接读；否则从服务器 BODY.PEEK[] 拉原邮件、解析出同一附件、
      写入运行时缓存并回写 status/cache_rel_path；
    - 内部/外部/设备附件：按来源行重新解析原件字节（发送前落库的附件行也走这里）。
    """
    if attachment.source == MAIL_ATTACHMENT_REMOTE and attachment.cache_rel_path:
        try:
            data = cache.read_bytes(db, attachment.cache_rel_path)
            return data, attachment.filename, attachment.content_type
        except cache.MailCacheError:
            logger.info("邮件附件缓存缺失，转为重新下载 attachment_id=%s", attachment.id)
    if attachment.source == MAIL_ATTACHMENT_REMOTE:
        return _download_remote_attachment(db, attachment, provider_factory)
    try:
        pick = _pick_from_attachment(attachment)
        resolved = resolve_picks(db, [pick])
    except MailAttachmentError as exc:
        raise MailAttachmentUnavailable(exc.message, code=exc.code) from exc
    if not resolved:
        raise MailAttachmentUnavailable("附件来源已失效", code="attachment_missing")
    item = resolved[0]
    return item.data, item.filename, item.content_type


def _pick_from_attachment(attachment: MailAttachment) -> dict:
    payload: dict = {}
    try:
        parsed = json.loads(attachment.source_ref or "{}")
        if isinstance(parsed, dict):
            payload = parsed
    except ValueError:
        payload = {}
    pick: dict = {"source": attachment.source}
    if attachment.source == MAIL_ATTACHMENT_INTERNAL_RESUME:
        pick["resume_id"] = attachment.resume_id or payload.get("resume_id")
        pick["version_id"] = payload.get("version_id")
        pick["export_format"] = payload.get("export_format") or "pdf"
    elif attachment.source == MAIL_ATTACHMENT_EXTERNAL_RESUME:
        pick["external_resume_id"] = attachment.external_resume_id or payload.get(
            "external_resume_id"
        )
    elif attachment.source == MAIL_ATTACHMENT_DEVICE:
        pick["user_file_id"] = attachment.user_file_id or payload.get("user_file_id")
    else:
        raise MailAttachmentUnavailable("不支持的附件来源", code="unsupported_source")
    if attachment.filename:
        pick["filename"] = attachment.filename
    return pick


def _download_remote_attachment(db: Session, attachment: MailAttachment, provider_factory):
    from ...models.mail_account import MailAccount

    message = db.get(MailMessage, attachment.message_id)
    if message is None or message.remote_deleted_at is not None:
        raise MailAttachmentUnavailable("原邮件已删除，附件无法下载", code="message_deleted")
    if message.remote_uid is None:
        raise MailAttachmentUnavailable("本地副本没有服务器上的附件内容", code="attachment_missing")
    folder = db.get(MailFolder, message.folder_id)
    account = db.get(MailAccount, message.account_id)
    if folder is None or account is None:
        raise MailAttachmentUnavailable("附件所属账户或文件夹已删除", code="account_missing")
    provider = _build_provider(db, account, provider_factory)
    try:
        raw = provider.fetch_raw(folder.remote_name, int(message.remote_uid))
    except MailProviderError as exc:
        raise MailAttachmentUnavailable(exc.message, code=exc.code) from exc
    finally:
        provider.close()
    parsed = parse_raw(raw)
    match = _match_parsed_attachment(parsed, attachment)
    if match is None:
        attachment.status = "missing"
        db.commit()
        raise MailAttachmentUnavailable("原邮件里已找不到这个附件", code="attachment_missing")
    rel_path = cache.store_bytes(db, match.data, match.filename or attachment.filename)
    attachment.cache_rel_path = rel_path
    attachment.status = MAIL_ATTACHMENT_STATUS_CACHED
    attachment.size_bytes = len(match.data)
    attachment.content_type = match.content_type or attachment.content_type
    db.commit()
    return match.data, match.filename or attachment.filename, match.content_type


def _match_parsed_attachment(parsed, attachment: MailAttachment):
    wanted_id = normalize_message_id(attachment.content_id)
    for item in parsed.attachments:
        if wanted_id and normalize_message_id(item.content_id) == wanted_id:
            return item
    for item in parsed.attachments:
        if item.filename and item.filename == attachment.filename:
            return item
    return None


__all__ = [
    "ALLOWED_EXPORT_FORMATS",
    "MAX_ATTACHMENT_BYTES",
    "MAX_ATTACHMENT_COUNT",
    "MAX_TOTAL_ATTACHMENT_BYTES",
    "MailAttachmentError",
    "MailAttachmentUnavailable",
    "ResolvedAttachment",
    "resolve_message_attachment_bytes",
    "resolve_picks",
]
