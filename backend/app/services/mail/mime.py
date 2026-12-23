# SPDX-License-Identifier: Apache-2.0
"""RFC822 解析：把一封原始邮件变成 `ParsedMessage`。

要求（契约第 4 节）：

- 编码头（RFC 2047）与畸形日期都能处理；
- 嵌套 multipart（alternative / mixed / message/rfc822）逐层走；
- 正文 **text/plain 优先**；没有纯文本才把 HTML 压成文本兜底；
- HTML 入库前走 :func:`sanitize_html`（去脚本、远程图片改 data-blocked-src、保留 cid:）；
- 附件元数据（文件名、类型、大小、content-id、是否内嵌）齐全；
- **单封坏 MIME 不拖垮同步**：解析异常返回带 `parse_error=True` 的空消息，由同步层
  记录计数并继续下一封。
"""

from __future__ import annotations

import email
import re
from dataclasses import dataclass, field, replace
from datetime import datetime
from email.header import decode_header, make_header
from email.message import Message
from email.policy import default as default_policy
from email.utils import getaddresses, parsedate_to_datetime
from urllib.parse import unquote

from .common import normalize_message_id, snippet_from, to_naive_utc
from .html_sanitize import html_to_text, sanitize_html

MAX_BODY_CHARS = 2_000_000
MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024
_ATTACHMENT_NAME_LIMIT = 200

#: 正文里 `src="cid:..."` 与 CSS `url(cid:...)` 两种引用形态。
_CID_RE = re.compile(r"cid\s*:\s*([^\s\"'<>()]+)", re.IGNORECASE)


def _normalize_cid(value: str) -> str:
    """归一化 Content-ID / cid 引用：去尖括号与引号、URL 解码、大小写不敏感。"""
    token = unquote(str(value or "")).strip().strip("<>").strip("\"'").strip()
    return token.casefold()


def _collect_cid_references(html: str) -> set[str]:
    """从正文 HTML 提取全部被引用的 cid（归一化后）。"""
    referenced: set[str] = set()
    for match in _CID_RE.finditer(html or ""):
        normalized = _normalize_cid(match.group(1))
        if normalized:
            referenced.add(normalized)
    return referenced


@dataclass(frozen=True)
class ParsedAddress:
    name: str
    address: str


@dataclass(frozen=True)
class ParsedAttachment:
    filename: str
    content_type: str
    size_bytes: int
    content_id: str = ""
    is_inline: bool = False
    data: bytes = b""


@dataclass
class ParsedMessage:
    message_id: str = ""
    in_reply_to: str = ""
    references: tuple[str, ...] = ()
    subject: str = ""
    from_name: str = ""
    from_address: str = ""
    to: tuple[ParsedAddress, ...] = ()
    cc: tuple[ParsedAddress, ...] = ()
    bcc: tuple[ParsedAddress, ...] = ()
    reply_to: tuple[ParsedAddress, ...] = ()
    sent_at: datetime | None = None
    body_text: str = ""
    body_html: str = ""
    has_attachment: bool = False
    attachments: tuple[ParsedAttachment, ...] = ()
    snippet: str = ""
    raw_size: int = 0
    parse_error: bool = False
    headers: dict[str, str] = field(default_factory=dict)


def parse_raw(raw: bytes) -> ParsedMessage:
    """解析一封完整 RFC822 邮件；任何异常都降级为 `parse_error=True` 的空消息。"""
    message = ParsedMessage(raw_size=len(raw or b""))
    if not raw:
        message.parse_error = True
        return message
    try:
        parsed = email.message_from_bytes(raw, policy=default_policy)
    except Exception:  # noqa: BLE001 - 坏 MIME 单封容错
        message.parse_error = True
        return message
    try:
        return _parse_message(parsed, message)
    except Exception:  # noqa: BLE001 - 坏 MIME 单封容错
        message.parse_error = True
        return message


def _parse_message(parsed: Message, result: ParsedMessage) -> ParsedMessage:
    result.message_id = normalize_message_id(_header(parsed, "Message-ID"))
    result.in_reply_to = normalize_message_id(_header(parsed, "In-Reply-To"))
    result.references = _reference_ids(parsed.get_all("References", []) or [])
    result.subject = _decode_header(_header(parsed, "Subject"))
    senders = _addresses(parsed.get_all("From", []) or [])
    if senders:
        result.from_name, result.from_address = senders[0].name, senders[0].address
    result.to = _addresses(parsed.get_all("To", []) or [])
    result.cc = _addresses(parsed.get_all("Cc", []) or [])
    result.bcc = _addresses(parsed.get_all("Bcc", []) or [])
    result.reply_to = _addresses(parsed.get_all("Reply-To", []) or [])
    result.sent_at = _parse_date(_header(parsed, "Date"))
    for name in ("List-Id", "List-Unsubscribe", "X-Mailer"):
        value = _header(parsed, name)
        if value:
            result.headers[name] = value[:500]

    text_parts: list[str] = []
    html_parts: list[str] = []
    attachments: list[ParsedAttachment] = []
    for part in parsed.walk():
        if part.is_multipart():
            continue
        content_type = (part.get_content_type() or "application/octet-stream").casefold()
        disposition = (part.get_content_disposition() or "").casefold()
        filename = _decode_header(part.get_filename() or "")
        content_id = str(part.get("Content-ID") or "").strip().strip("<>")
        is_inline = disposition == "inline" and bool(content_id or filename)
        if (
            disposition == "attachment"
            or filename
            or (is_inline and content_type.startswith("image/"))
        ):
            attachments.append(_attachment(part, filename, content_type, content_id, is_inline))
            continue
        if content_type == "text/plain":
            text_parts.append(_text_of(part))
        elif content_type == "text/html":
            html_parts.append(_text_of(part))
        elif content_id and content_type.startswith("image/"):
            attachments.append(_attachment(part, filename, content_type, content_id, True))

    raw_html = "\n".join(part for part in html_parts if part.strip())
    body_text = "\n\n".join(part.strip() for part in text_parts if part.strip())
    if not body_text and raw_html:
        body_text = html_to_text(raw_html)
    # 被正文 `cid:` 引用的图片 part 即内联图：不论其 Content-Disposition 是
    # attachment / inline / 缺失，都从普通附件里识别出来（飞书模板常把内联图
    # 标成 attachment  disposition）。未被引用的图片仍按普通附件。
    referenced_cids = _collect_cid_references(raw_html)
    resolved: list[ParsedAttachment] = []
    for item in attachments:
        inline = item.is_inline
        if (
            not inline
            and item.content_type.startswith("image/")
            and _normalize_cid(item.content_id) in referenced_cids
        ):
            inline = True
        resolved.append(replace(item, is_inline=inline))
    result.body_text = body_text[:MAX_BODY_CHARS]
    # 本地副本也要存安全 HTML：界面读的是这一列，不能赌前端一定再清洗一次。
    result.body_html = sanitize_html(raw_html)[:MAX_BODY_CHARS]
    result.attachments = tuple(resolved)
    result.has_attachment = any(not item.is_inline for item in resolved)
    result.snippet = snippet_from(result.body_text or html_to_text(raw_html), 200)
    return result


def _header(parsed: Message, name: str) -> str:
    try:
        return str(parsed.get(name) or "")
    except (TypeError, ValueError):
        return ""


def _decode_header(value: str) -> str:
    if not value:
        return ""
    try:
        return str(make_header(decode_header(value))).strip()
    except Exception:  # noqa: BLE001 - 畸形编码头按原文降级
        return value.strip()


def _addresses(values: list) -> tuple[ParsedAddress, ...]:
    result: list[ParsedAddress] = []
    seen: set[str] = set()
    for name, address in getaddresses([str(item) for item in values]):
        clean = (address or "").strip()
        if not clean or "@" not in clean or clean.casefold() in seen:
            continue
        seen.add(clean.casefold())
        result.append(ParsedAddress(name=_decode_header(name), address=clean[:320]))
    return tuple(result)


def _reference_ids(values: list) -> tuple[str, ...]:
    ids: list[str] = []
    for value in values:
        for token in str(value or "").replace("<", " <").split():
            normalized = normalize_message_id(token)
            if normalized and normalized not in ids:
                ids.append(normalized)
    return tuple(ids[:100])


def _parse_date(value: str) -> datetime | None:
    text = (value or "").strip()
    if not text:
        return None
    try:
        parsed = parsedate_to_datetime(text)
    except (TypeError, ValueError, OverflowError):
        return None
    return to_naive_utc(parsed)


def _text_of(part: Message) -> str:
    payload = part.get_payload(decode=True)
    # get_payload(decode=True) 的静态类型是 bytes | Message | list | None：只有
    # bytes 才是解码后的正文，其余形态（未解码的 str、多段容器、空）走下面的回退。
    if not isinstance(payload, bytes):
        raw = part.get_payload()
        return raw if isinstance(raw, str) else ""
    charset = (part.get_content_charset() or "").strip() or "utf-8"
    for candidate in (charset, "utf-8", "gb18030", "latin-1"):
        try:
            return payload.decode(candidate, "replace")
        except (LookupError, UnicodeDecodeError):
            continue
    return payload.decode("utf-8", "replace")


def _attachment(
    part: Message, filename: str, content_type: str, content_id: str, is_inline: bool
) -> ParsedAttachment:
    payload = part.get_payload(decode=True)
    data = payload if isinstance(payload, bytes) else b""
    if len(data) > MAX_ATTACHMENT_BYTES:
        data = data[:MAX_ATTACHMENT_BYTES]
    safe_name = _safe_name(filename or content_id or "attachment")
    return ParsedAttachment(
        filename=safe_name,
        content_type=content_type or "application/octet-stream",
        size_bytes=len(data),
        content_id=content_id[:255],
        is_inline=is_inline,
        data=data,
    )


def _safe_name(value: str) -> str:
    text = (value or "").replace("\\", "/").rsplit("/", 1)[-1]
    text = "".join(char for char in text if char >= " " and char not in ':*?"<>|')
    return (text.strip(" .") or "attachment")[:_ATTACHMENT_NAME_LIMIT]


__all__ = [
    "MAX_ATTACHMENT_BYTES",
    "MAX_BODY_CHARS",
    "ParsedAddress",
    "ParsedAttachment",
    "ParsedMessage",
    "parse_raw",
]
