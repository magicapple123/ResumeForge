# SPDX-License-Identifier: Apache-2.0
"""IMAP 响应解析的纯函数（无网络、可单测）。

把 imaplib 返回的"半结构化"响应拆成字段放在这里，是为了让协议细节能被离线
用例覆盖：LIST 行、STATUS、FETCH 头、internaldate、UID SEARCH、modify-UTF-7
文件夹名。`imap_smtp.py` 只负责连接与命令编排。
"""

from __future__ import annotations

import base64
import re
from datetime import UTC, datetime

from ....models.mail_account import (
    MAIL_FOLDER_ARCHIVE,
    MAIL_FOLDER_DRAFTS,
    MAIL_FOLDER_INBOX,
    MAIL_FOLDER_SENT,
    MAIL_FOLDER_SPAM,
    MAIL_FOLDER_TRASH,
)

_FLAGS_RE = re.compile(r"FLAGS\s+\(([^)]*)\)", re.IGNORECASE)
_UID_RE = re.compile(r"(?:^|[\s(])UID\s+(\d+)", re.IGNORECASE)
_SIZE_RE = re.compile(r"RFC822\.SIZE\s+(\d+)", re.IGNORECASE)
_INTERNALDATE_RE = re.compile(r'INTERNALDATE\s+"([^"]*)"', re.IGNORECASE)
_LIST_RE = re.compile(r'^\((?P<flags>[^)]*)\)\s+(?P<delim>NIL|"[^"]*")\s+(?P<name>.+)$', re.DOTALL)
_STATUS_KEYS = ("MESSAGES", "UNSEEN", "UIDNEXT", "UIDVALIDITY")
_MONTHS = (
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
)


def as_text(value: bytes | str | None) -> str:
    if value is None:
        return ""
    if isinstance(value, bytes):
        return value.decode("utf-8", "replace")
    return value


def decode_imap_utf7(value: str) -> str:
    """解码 IMAP 的 modified UTF-7 文件夹名（RFC 3501 5.1.3）。

    QQ/163 的中文文件夹名以 `&XfJT0ZAB-` 这种形态下发，直接展示会是一串
    乱码；不实现解码就只能显示编码后的名字。解码失败按原样返回，绝不抛错
    （一个文件夹名不值得让整个 folder 列表失败）。
    """
    text = value or ""
    if "&" not in text:
        return text
    out: list[str] = []
    index = 0
    while index < len(text):
        char = text[index]
        if char != "&":
            out.append(char)
            index += 1
            continue
        end = text.find("-", index + 1)
        if end == -1:
            out.append(text[index:])
            break
        segment = text[index + 1 : end]
        if not segment:
            out.append("&")
        else:
            try:
                encoded = segment.replace(",", "/")
                padded = encoded + "=" * (-len(encoded) % 4)
                out.append(base64.b64decode(padded).decode("utf-16-be", "replace"))
            except Exception:  # noqa: BLE001 - 名称解码失败按原样保留
                out.append(text[index : end + 1])
        index = end + 1
    return "".join(out)


def parse_list_line(line: bytes | str) -> tuple[tuple[str, ...], str | None, str] | None:
    """解析一行 LIST 响应：(flags, delimiter, folder_name)；无法识别返回 None。"""
    text = as_text(line).strip()
    if not text:
        return None
    match = _LIST_RE.match(text)
    if match is None:
        return None
    flags = tuple(item for item in match.group("flags").split() if item)
    delimiter_raw = match.group("delim")
    delimiter = None if delimiter_raw == "NIL" else _unquote(delimiter_raw)
    name = _unquote(match.group("name").strip())
    if not name or name.upper() == "NIL" or name.startswith("{"):
        # LIST 的 name 也可能是字面量（{5}\r\nINBOX），本适配器不处理这种形态：
        # 返回 None 而不是把 "{5}" 当文件夹名去 SELECT。
        return None
    return flags, delimiter, name


def _unquote(value: str) -> str:
    text = value.strip()
    if len(text) >= 2 and text.startswith('"') and text.endswith('"'):
        text = text[1:-1]
    return text.replace("\\\\", "\\").replace('\\"', '"')


def parse_status_response(payload: bytes | str) -> dict[str, int]:
    """解析 STATUS 响应里的四项计数（缺项不填，调用方按 0 处理）。"""
    text = as_text(payload)
    values: dict[str, int] = {}
    for key in _STATUS_KEYS:
        match = re.search(rf"\b{key}\s+(\d+)", text, re.IGNORECASE)
        if match is not None:
            values[key] = int(match.group(1))
    return values


def parse_fetch_metadata(metadata: bytes | str) -> dict:
    """解析 FETCH 响应头部的 UID/FLAGS/INTERNALDATE/RFC822.SIZE。"""
    text = as_text(metadata)
    uid_match = _UID_RE.search(text)
    flags_match = _FLAGS_RE.search(text)
    size_match = _SIZE_RE.search(text)
    date_match = _INTERNALDATE_RE.search(text)
    return {
        "uid": int(uid_match.group(1)) if uid_match is not None else 0,
        "flags": tuple(flags_match.group(1).split()) if flags_match is not None else (),
        "size": int(size_match.group(1)) if size_match is not None else 0,
        "internal_date": parse_internal_date(date_match.group(1) if date_match is not None else ""),
    }


def parse_internal_date(value: str | None) -> datetime | None:
    """把 IMAP INTERNALDATE 解析成 naive UTC（全库统一存 naive UTC）。"""
    text = (value or "").strip().strip('"')
    if not text:
        return None
    for fmt in ("%d-%b-%Y %H:%M:%S %z", "%d-%b-%Y %H:%M:%S"):
        try:
            parsed = datetime.strptime(text, fmt)
        except ValueError:
            continue
        if parsed.tzinfo is not None:
            return parsed.astimezone(UTC).replace(tzinfo=None)
        return parsed
    return None


def format_search_date(value: datetime) -> str:
    """IMAP SEARCH SINCE 的参数：`01-Jan-2024`（月份必须是英文缩写）。"""
    return f"{value.day:02d}-{_MONTHS[value.month - 1]}-{value.year:04d}"


def parse_uid_search(data: list) -> list[int]:
    """解析 UID SEARCH 响应：imaplib 把结果放在最后一格的一个空格串里。"""
    uids: list[int] = []
    for item in data or []:
        text = as_text(item)
        for token in text.split():
            try:
                uids.append(int(token))
            except ValueError:
                continue
    return sorted(set(uids))


def split_fetch_response(data: list) -> list[tuple[bytes, bytes]]:
    """把 FETCH 响应拆成 [(响应头, 字面量)]；字面量可能是 BODY[] 或 HEADER。"""
    items: list[tuple[bytes, bytes]] = []
    for entry in data or []:
        if isinstance(entry, tuple) and len(entry) == 2:
            head, payload = entry
            items.append(
                (head if isinstance(head, bytes) else as_text(head).encode(), payload or b"")
            )
    return items


def quote_mailbox(name: str) -> str:
    """把文件夹名安全地放进 IMAP 命令（转义反斜杠与双引号）。"""
    escaped = (name or "").replace("\\", "\\\\").replace('"', '\\"')
    return f'"{escaped}"'


#: 各角色的标准名称：远端文件夹缺失时用于回落展示（登录后仍以服务器为准）。
_ROLE_FALLBACK_NAMES = {
    MAIL_FOLDER_INBOX: "INBOX",
    MAIL_FOLDER_SENT: "Sent",
    MAIL_FOLDER_DRAFTS: "Drafts",
    MAIL_FOLDER_ARCHIVE: "Archive",
    MAIL_FOLDER_SPAM: "Spam",
    MAIL_FOLDER_TRASH: "Trash",
}


def fallback_folder_name(role: str) -> str:
    return _ROLE_FALLBACK_NAMES.get(role, role)


__all__ = [
    "as_text",
    "decode_imap_utf7",
    "fallback_folder_name",
    "format_search_date",
    "parse_fetch_metadata",
    "parse_internal_date",
    "parse_list_line",
    "parse_status_response",
    "parse_uid_search",
    "quote_mailbox",
    "split_fetch_response",
]
