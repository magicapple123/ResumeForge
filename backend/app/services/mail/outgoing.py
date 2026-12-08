# SPDX-License-Identifier: Apache-2.0
"""出站邮件构造：`OutgoingMessage` → RFC822 字节。

发送（SMTP）与"追加到已发送文件夹"（IMAP APPEND）必须用**同一份字节**：
否则用户在服务器已发送里看到的副本和收件人收到的内容可能不一致。所以构造
只有这一处，Provider 与发送服务都调用它。

安全边界：用户输入的主题 / 显示名 / 文件名可能含 CRLF（邮件头注入），这里统一
剥掉控制字符；Message-ID 自生成时只使用安全域名。
"""

from __future__ import annotations

import re
from email.message import EmailMessage
from email.utils import formataddr, formatdate, make_msgid

from .provider.base import OutgoingMessage

_UNSAFE_HEADER_CHARS = re.compile(r"[\r\n\x00]")
_UNSAFE_FILENAME_CHARS = re.compile(r'[\\/:*?"<>|\x00-\x1f]')
_HEADER_KEY_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9-]{0,60}$")
#: 这些头由构造器自己生成，调用方传入的一律忽略（防覆盖 From/To/Date）。
_RESERVED_HEADERS = frozenset(
    {
        "from",
        "to",
        "cc",
        "bcc",
        "subject",
        "date",
        "mime-version",
        "content-type",
        "content-transfer-encoding",
    }
)


def clean_header_value(value: str, limit: int = 900) -> str:
    return _UNSAFE_HEADER_CHARS.sub(" ", value or "").strip()[:limit]


def sanitize_filename(value: str, *, fallback: str = "attachment") -> str:
    """附件文件名安全化：去路径分隔符、控制字符与首尾点，限长 200。"""
    text = _UNSAFE_HEADER_CHARS.sub("", value or "").strip()
    text = text.replace("\\", "/").rsplit("/", 1)[-1]
    text = _UNSAFE_FILENAME_CHARS.sub("_", text).strip(" .")
    return (text or fallback)[:200]


def _format_address(name: str, address: str) -> str:
    clean_address = clean_header_value(address, 320)
    clean_name = clean_header_value(name, 200)
    return formataddr((clean_name, clean_address)) if clean_name else clean_address


def _address_header(addresses) -> str:
    return ", ".join(_format_address(item.name, item.address) for item in addresses if item.address)


def _content_type_parts(content_type: str) -> tuple[str, str]:
    maintype, _, subtype = (content_type or "").partition("/")
    maintype = maintype.strip().lower() or "application"
    subtype = subtype.strip().lower() or "octet-stream"
    if not maintype.isalnum():
        maintype = "application"
    if not subtype.replace("-", "").replace(".", "").replace("+", "").isalnum():
        subtype = "octet-stream"
    return maintype, subtype


def _fallback_domain(from_address: str) -> str:
    domain = (from_address or "").rsplit("@", 1)[-1].strip()
    if _HEADER_KEY_RE.match(domain.replace(".", "-")) and "." in domain:
        return domain
    return "resumeforge.local"


def make_message_id(from_address: str) -> str:
    """生成一封新邮件的 Message-ID（发送与本地副本、APPEND 共用同一个值）。"""
    return make_msgid(domain=_fallback_domain(from_address))


def build_raw(message: OutgoingMessage) -> tuple[bytes, str]:
    """构造出站邮件字节与最终 Message-ID。

    返回的 Message-ID 会落本地副本并与已发送文件夹对账去重：调用方必须使用
    返回值，不能自己再生成一个。
    """
    email = EmailMessage()
    extra_message_id = clean_header_value(message.headers.get("Message-ID", ""), 500)
    message_id = extra_message_id or make_msgid(domain=_fallback_domain(message.from_address))
    email["Message-ID"] = message_id
    email["Date"] = formatdate(localtime=False)
    email["From"] = _format_address("", message.from_address)
    if message.to:
        email["To"] = _address_header(message.to)
    if message.cc:
        email["Cc"] = _address_header(message.cc)
    # Bcc **不写进报文**：写进去就等于把密送名单发给了所有收件人。密送地址由
    # SMTP 的收件人列表传递，本地副本的 bcc_list 存在 mail_message 列里。
    email["Subject"] = clean_header_value(message.subject, 500)

    for key, value in (message.headers or {}).items():
        header_key = clean_header_value(key, 64)
        if (
            not header_key
            or not _HEADER_KEY_RE.match(header_key)
            or header_key.casefold() in _RESERVED_HEADERS
            or header_key.casefold() == "message-id"
        ):
            continue
        email[header_key] = clean_header_value(value)

    text_body = message.body_text or ""
    if message.body_html:
        if text_body:
            email.set_content(text_body)
        else:
            email.set_content(_html_to_text(message.body_html))
        email.add_alternative(message.body_html, subtype="html")
    else:
        email.set_content(text_body)

    for attachment in message.attachments:
        maintype, subtype = _content_type_parts(attachment.content_type)
        email.add_attachment(
            attachment.data,
            maintype=maintype,
            subtype=subtype,
            filename=sanitize_filename(attachment.filename),
        )
    return email.as_bytes(policy=None), message_id


def _html_to_text(value: str) -> str:
    """只有 HTML 正文时给一个朴素的纯文本回退（不引入新依赖）。"""
    import html as html_lib

    text = re.sub(r"(?is)<(script|style)[^>]*>.*?</\1>", " ", value or "")
    text = re.sub(r"(?is)<br\s*/?>", "\n", text)
    text = re.sub(r"(?is)</p>", "\n\n", text)
    text = re.sub(r"(?s)<[^>]+>", " ", text)
    return re.sub(r"[ \t]+", " ", html_lib.unescape(text)).strip()


__all__ = ["build_raw", "clean_header_value", "make_message_id", "sanitize_filename"]
