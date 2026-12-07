# SPDX-License-Identifier: Apache-2.0
"""邮件头 → `RemoteMessageSummary` 的纯解析（同步阶段只取结构信息）。

放在单独模块是为了让 `imap_client` 只管连接与命令编排，也让编码头/地址/
References 的解析能被离线用例直接覆盖。
"""

from __future__ import annotations

import re
from datetime import UTC, datetime
from email.header import decode_header, make_header
from email.parser import BytesHeaderParser
from email.utils import getaddresses

from ..common import normalize_message_id, to_naive_utc
from .base import RemoteAddress, RemoteMessageSummary

_ANGLE_ID_RE = re.compile(r"<([^<>]+)>")


def decode_header_value(value: object) -> str:
    if value is None:
        return ""
    text = str(value)
    try:
        return str(make_header(decode_header(text))).strip()
    except Exception:  # noqa: BLE001 - 畸形编码头按原文降级
        return text.strip()


def parse_addresses(values: list) -> tuple[RemoteAddress, ...]:
    result: list[RemoteAddress] = []
    seen: set[str] = set()
    for name, address in getaddresses([str(item) for item in values]):
        clean = (address or "").strip()
        if not clean or "@" not in clean or clean.casefold() in seen:
            continue
        seen.add(clean.casefold())
        result.append(RemoteAddress(name=decode_header_value(name), address=clean[:320]))
    return tuple(result)


def parse_references(values: list) -> tuple[str, ...]:
    ids: list[str] = []
    for value in values or []:
        for token in _ANGLE_ID_RE.findall(str(value or "")):
            normalized = normalize_message_id(token)
            if normalized and normalized not in ids:
                ids.append(normalized)
    return tuple(ids[:100])


def header_has_attachment(header) -> bool:
    try:
        disposition = (header.get_content_disposition() or "").casefold()
        content_type = (header.get_content_type() or "").casefold()
    except (AttributeError, TypeError):
        return False
    if disposition == "attachment":
        return True
    return content_type == "multipart/mixed"


def summary_from_header(uid: int, metadata: dict, header_bytes: bytes) -> RemoteMessageSummary:
    """用 FETCH 的响应头 + BODY.PEEK[HEADER] 字面量构造一条摘要。"""
    try:
        header = BytesHeaderParser().parsebytes(header_bytes or b"")
    except Exception:  # noqa: BLE001 - 单封头解析失败按空头处理，不拖垮分页
        header = BytesHeaderParser().parsebytes(b"")
    internal_date = metadata.get("internal_date") or datetime.now(UTC).replace(tzinfo=None)
    senders = parse_addresses([header.get("From", "")])
    return RemoteMessageSummary(
        uid=uid,
        internal_date=to_naive_utc(internal_date) or internal_date,
        flags=tuple(metadata.get("flags") or ()),
        size=int(metadata.get("size") or 0),
        message_id=normalize_message_id(header.get("Message-ID", "")),
        subject=decode_header_value(header.get("Subject", "")),
        from_name=senders[0].name if senders else "",
        from_address=senders[0].address if senders else "",
        to=parse_addresses(list(header.get_all("To", []) or [])),
        cc=parse_addresses(list(header.get_all("Cc", []) or [])),
        has_attachment=header_has_attachment(header),
        in_reply_to=normalize_message_id(header.get("In-Reply-To", "")),
        references=parse_references(list(header.get_all("References", []) or [])),
    )


__all__ = [
    "decode_header_value",
    "header_has_attachment",
    "parse_addresses",
    "parse_references",
    "summary_from_header",
]
