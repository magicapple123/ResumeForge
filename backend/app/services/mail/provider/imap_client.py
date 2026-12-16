# SPDX-License-Identifier: Apache-2.0
"""IMAP 客户端能力（连接 / 认证 / 列夹 / 分页取头 / 拉正文 / 标志 / APPEND）。

作为 `ImapSmtpProvider` 的 mixin 使用：`self.server` / `self.credential` /
`self.provider_name` / `self.timeout` / `self._imap` 由主类初始化。

关键协议约束：

- 读取一律 `BODY.PEEK[...]`，同步动作不改已读状态；
- 连接与读超时显式（`self.timeout`），服务器卡住不会吊死请求线程；
- QQ/163 登录后要求 `ID` 命令，best-effort 发送；
- 所有失败统一转 `MailProviderError`（见 imap_errors.py）。
"""

from __future__ import annotations

import contextlib
import imaplib
import logging
import ssl
from datetime import UTC, datetime
from typing import cast

from ....models.mail_account import MAIL_AUTH_OAUTH2
from .base import (
    FetchPage,
    MailCredentialSecret,
    MailProviderError,
    RemoteFolder,
    RemoteMessageSummary,
)
from .imap_errors import map_imap_error
from .imap_message import summary_from_header
from .imap_parse import (
    as_text,
    decode_imap_utf7,
    format_search_date,
    parse_fetch_metadata,
    parse_list_line,
    parse_status_response,
    parse_uid_search,
    quote_mailbox,
    split_fetch_response,
)
from .presets import ServerSettings, folder_role_from_name

logger = logging.getLogger(__name__)

#: 一次 FETCH 命令最多带多少个 UID：服务器对命令长度有上限，40 是保守值。
FETCH_CHUNK = 40
#: 同步阶段取邮件头（不是整封正文）：正文在落库窗口内再按 BODY.PEEK[] 拉。
FETCH_HEADER_SPEC = "(UID FLAGS INTERNALDATE RFC822.SIZE BODY.PEEK[HEADER])"
ID_COMMAND_ARG = '("name" "ResumeForge" "version" "2.0" "vendor" "ResumeForge")'


def _chunks(values: list[int], size: int) -> list[list[int]]:
    return [values[index : index + size] for index in range(0, len(values), size)]


class ImapClientMixin:
    """IMAP 能力集合（由 ImapSmtpProvider 继承）。"""

    # 由宿主 `ImapSmtpProvider.__init__` 赋值。这里只声明类型、不写空实现：
    # 空实现会遮蔽宿主的真实值（静默返回 None 比 AttributeError 难查）。
    server: ServerSettings
    credential: MailCredentialSecret
    provider_name: str = "imap"
    timeout: float = 30.0
    _imap: imaplib.IMAP4 | None = None

    # ===== 连接 =====

    def _ensure_imap(self) -> imaplib.IMAP4:
        if self._imap is not None:
            return self._imap
        conn: imaplib.IMAP4 | None = None
        try:
            if self.server.imap_security == "ssl":
                conn = imaplib.IMAP4_SSL(
                    self.server.imap_host,
                    self.server.imap_port,
                    ssl_context=ssl.create_default_context(),
                    timeout=self.timeout,
                )
            else:
                conn = imaplib.IMAP4(
                    self.server.imap_host, self.server.imap_port, timeout=self.timeout
                )
                if self.server.imap_security == "starttls":
                    conn.starttls(ssl_context=ssl.create_default_context())
            self._imap = conn
            self._login_imap(conn)
            self._send_id(conn)
            return conn
        except MailProviderError:
            self._imap = None
            self._close_imap_connection(conn)
            raise
        except (imaplib.IMAP4.error, OSError) as exc:
            self._imap = None
            self._close_imap_connection(conn)
            raise map_imap_error(exc, "imap_connect") from exc

    def _login_imap(self, conn: imaplib.IMAP4) -> None:
        if self.credential.auth_type == MAIL_AUTH_OAUTH2:
            token = self.credential.access_token
            if not token:
                raise MailProviderError(
                    "OAuth 访问令牌缺失，请重新授权该邮箱", retryable=False, code="config"
                )
            auth_string = f"user={self.server.email_address}\x01auth=Bearer {token}\x01\x01"
            try:
                typ, _data = conn.authenticate(
                    "XOAUTH2", lambda _challenge: auth_string.encode("utf-8")
                )
            except imaplib.IMAP4.error as exc:
                raise MailProviderError(
                    "邮箱认证失败，请检查授权码或重新授权", retryable=False, code="auth_failed"
                ) from exc
            if typ != "OK":
                raise MailProviderError(
                    "邮箱认证失败，请检查授权码或重新授权", retryable=False, code="auth_failed"
                )
            return
        if not self.credential.password:
            raise MailProviderError("缺少邮箱授权码，请重新填写", retryable=False, code="config")
        try:
            conn.login(self.server.email_address, self.credential.password)
        except imaplib.IMAP4.error as exc:
            raise MailProviderError(
                "邮箱认证失败：请确认使用授权码（不是登录密码）并已开启 IMAP 服务",
                retryable=False,
                code="auth_failed",
            ) from exc

    def _send_id(self, conn: imaplib.IMAP4) -> None:
        """QQ/163 登录后要求 ID 命令；不支持/失败都不影响已建立的连接。"""
        try:
            conn.xatom("ID", ID_COMMAND_ARG)
        except Exception:  # noqa: BLE001 - ID 是可选项
            logger.debug("邮件服务器不支持 ID 命令（provider=%s）", self.provider_name)

    # ===== 列夹 =====

    def list_folders(self) -> list[RemoteFolder]:
        conn = self._ensure_imap()
        try:
            typ, data = conn.list()
            if typ != "OK":
                raise MailProviderError("无法读取邮箱文件夹列表", retryable=True, code="protocol")
            folders: list[RemoteFolder] = []
            for line in data or []:
                # imaplib 的 untagged 行类型标注是 bytes | tuple | None；LIST 只会给
                # 单行 bytes，其余形态不是文件夹行，直接跳过而不是硬塞给解析器。
                if not isinstance(line, (bytes, str)):
                    continue
                parsed = parse_list_line(line)
                if parsed is None:
                    continue
                flags, _delimiter, name = parsed
                if name.startswith("[") and name.endswith("]"):
                    continue
                display = decode_imap_utf7(name) or name
                role = folder_role_from_name(display, provider=self.provider_name)
                counts = self._status_for(conn, name)
                folders.append(
                    RemoteFolder(
                        name=name,
                        display_name=display,
                        role=role,
                        uidvalidity=counts.get("UIDVALIDITY", 0),
                        uidnext=counts.get("UIDNEXT", 0),
                        message_count=counts.get("MESSAGES", 0),
                        unread_count=counts.get("UNSEEN", 0),
                        flags=flags,
                    )
                )
        except MailProviderError:
            raise
        except (imaplib.IMAP4.error, OSError) as exc:
            raise map_imap_error(exc, "imap_list") from exc
        if not any(folder.role == "inbox" for folder in folders):
            folders.insert(
                0,
                RemoteFolder(
                    name="INBOX", display_name="INBOX", role="inbox", uidvalidity=0, uidnext=0
                ),
            )
        return folders

    @staticmethod
    def _status_for(conn: imaplib.IMAP4, name: str) -> dict[str, int]:
        try:
            typ, data = conn.status(quote_mailbox(name), "(MESSAGES UNSEEN UIDNEXT UIDVALIDITY)")
        except imaplib.IMAP4.error:
            return {}
        if typ != "OK" or not data:
            return {}
        counts: dict[str, int] = {}
        for item in data:
            counts.update(parse_status_response(item))
        return counts

    # ===== 分页取邮件头 =====

    def fetch_page(
        self,
        folder: RemoteFolder,
        *,
        since_uid: int = 0,
        since_date: datetime | None = None,
        limit: int = 200,
    ) -> FetchPage:
        conn = self._ensure_imap()
        try:
            self._select(conn, folder.name, readonly=True)
            uidvalidity = self._untagged_int(conn, "UIDVALIDITY")
            uidnext = self._untagged_int(conn, "UIDNEXT")
            uids = self._search_uids(conn, since_uid=since_uid, since_date=since_date)
            page_size = max(1, int(limit or 200))
            page = uids[:page_size]
            remaining = len(uids) > len(page)
            summaries = self._fetch_summaries(conn, page) if page else []
            fetched = {summary.uid for summary in summaries}
            complete = (not remaining) and len(fetched) == len(page)
            highest = max((summary.uid for summary in summaries), default=since_uid)
            return FetchPage(
                folder=folder.name,
                uidvalidity=uidvalidity,
                uidnext=uidnext,
                messages=summaries,
                highest_uid=highest,
                complete=complete,
            )
        except MailProviderError:
            raise
        except (imaplib.IMAP4.error, OSError) as exc:
            raise map_imap_error(exc, "imap_fetch") from exc

    def _search_uids(
        self, conn: imaplib.IMAP4, *, since_uid: int, since_date: datetime | None
    ) -> list[int]:
        if since_uid > 0:
            criterion = f"UID {int(since_uid) + 1}:*"
        elif since_date is not None:
            criterion = f"SINCE {format_search_date(since_date)}"
        else:
            criterion = "ALL"
        # typeshed 把 uid() 的可变参数声明成 `*args: str`，但 imaplib 的 SEARCH
        # 第一个位置是 charset（None = 不做字符集转换），运行时就是这么用的。
        typ, data = conn.uid("SEARCH", cast(str, None), criterion)
        if typ != "OK":
            raise MailProviderError("无法读取邮件 UID 列表", retryable=True, code="protocol")
        uids = parse_uid_search(data)
        if since_uid > 0:
            uids = [uid for uid in uids if uid > since_uid]
        return uids

    def _fetch_summaries(self, conn: imaplib.IMAP4, uids: list[int]) -> list[RemoteMessageSummary]:
        summaries: list[RemoteMessageSummary] = []
        for chunk in _chunks(uids, FETCH_CHUNK):
            uid_set = ",".join(str(uid) for uid in chunk)
            typ, data = conn.uid("FETCH", uid_set, FETCH_HEADER_SPEC)
            if typ != "OK":
                raise MailProviderError("读取邮件头失败", retryable=True, code="protocol")
            for metadata_raw, header_bytes in split_fetch_response(data):
                metadata = parse_fetch_metadata(metadata_raw)
                uid = int(metadata.get("uid") or 0)
                if uid <= 0:
                    continue
                summaries.append(summary_from_header(uid, metadata, header_bytes))
        return summaries

    # ===== 正文 / 标志 / APPEND =====

    def fetch_raw(self, folder_name: str, uid: int) -> bytes:
        conn = self._ensure_imap()
        try:
            self._select(conn, folder_name, readonly=True)
            typ, data = conn.uid("FETCH", str(int(uid)), "(BODY.PEEK[])")
            if typ != "OK":
                raise MailProviderError("读取邮件正文失败", retryable=True, code="protocol")
            items = split_fetch_response(data)
            if not items or not items[0][1]:
                raise MailProviderError(
                    "服务器上已找不到这封邮件", retryable=True, code="message_missing"
                )
            return items[0][1]
        except MailProviderError:
            raise
        except (imaplib.IMAP4.error, OSError) as exc:
            raise map_imap_error(exc, "imap_fetch_raw") from exc

    def set_flags(
        self,
        folder_name: str,
        uid: int,
        *,
        add: frozenset[str] = frozenset(),
        remove: frozenset[str] = frozenset(),
    ) -> None:
        if not add and not remove:
            return
        conn = self._ensure_imap()
        try:
            self._select(conn, folder_name, readonly=False)
            for operation, flags in (("+FLAGS.SILENT", add), ("-FLAGS.SILENT", remove)):
                if not flags:
                    continue
                typ, _data = conn.uid(
                    "STORE", str(int(uid)), operation, "(" + " ".join(sorted(flags)) + ")"
                )
                if typ != "OK":
                    raise MailProviderError(
                        "更新邮件标志失败，请稍后重试", retryable=True, code="protocol"
                    )
        except MailProviderError:
            raise
        except (imaplib.IMAP4.error, OSError) as exc:
            raise map_imap_error(exc, "imap_flags") from exc

    def move(self, folder_name: str, uid: int, dest_folder_name: str) -> None:
        """把一封邮件从源文件夹移到目标文件夹。

        优先 RFC 6851 `UID MOVE`（服务器能力含 MOVE 时，由服务器负责拷贝并清除
        源件）；不支持时回退 `UID COPY` → `UID STORE \\Deleted` → `UID EXPUNGE`
        （有 UIDPLUS 按 UID 精确清除，否则对当前选中的源文件夹整夹 EXPUNGE）。
        """
        conn = self._ensure_imap()
        try:
            self._select(conn, folder_name, readonly=False)
            target = quote_mailbox(dest_folder_name)
            capabilities = conn.capabilities or set()
            if b"MOVE" in capabilities:
                typ, _data = conn.uid("MOVE", str(int(uid)), target)
                if typ != "OK":
                    raise MailProviderError(
                        "移动邮件失败，请稍后重试", retryable=True, code="protocol"
                    )
                return
            typ, _data = conn.uid("COPY", str(int(uid)), target)
            if typ != "OK":
                raise MailProviderError("复制邮件到目标文件夹失败", retryable=True, code="protocol")
            typ, _data = conn.uid("STORE", str(int(uid)), "+FLAGS.SILENT", r"(\Deleted)")
            if typ != "OK":
                raise MailProviderError("标记源邮件删除失败", retryable=True, code="protocol")
            if b"UIDPLUS" in capabilities:
                typ, _data = conn.uid("EXPUNGE", str(int(uid)))
            else:
                typ, _data = conn.expunge()
            if typ != "OK":
                raise MailProviderError("从源文件夹移除邮件失败", retryable=True, code="protocol")
        except MailProviderError:
            raise
        except (imaplib.IMAP4.error, OSError) as exc:
            raise map_imap_error(exc, "imap_move") from exc

    def append(self, folder_name: str, raw: bytes, *, flags: frozenset[str] = frozenset()) -> None:
        conn = self._ensure_imap()
        try:
            flags_arg = "(" + " ".join(sorted(flags)) + ")" if flags else None
            typ, _data = conn.append(
                quote_mailbox(folder_name),
                flags_arg,
                # Python 3.12 起 Time2Internaldate 要求 aware datetime（naive 会抛
                # "date_time must be aware"）。
                imaplib.Time2Internaldate(datetime.now(UTC)),
                raw,
            )
            if typ != "OK":
                raise MailProviderError("保存已发送副本失败", retryable=True, code="append_failed")
        except MailProviderError:
            raise
        except (imaplib.IMAP4.error, OSError) as exc:
            raise map_imap_error(exc, "imap_append") from exc

    # ===== 选择与元数据 =====

    def _select(self, conn: imaplib.IMAP4, name: str, *, readonly: bool) -> None:
        for key in ("UIDVALIDITY", "UIDNEXT"):
            conn.untagged_responses.pop(key, None)
        try:
            typ, _data = conn.select(quote_mailbox(name), readonly=readonly)
        except imaplib.IMAP4.error as exc:
            raise MailProviderError(
                "无法打开邮箱文件夹（可能已被移动或删除）",
                retryable=True,
                code="folder_unavailable",
            ) from exc
        if typ != "OK":
            raise MailProviderError(
                "无法打开邮箱文件夹（可能已被移动或删除）",
                retryable=True,
                code="folder_unavailable",
            )

    @staticmethod
    def _untagged_int(conn: imaplib.IMAP4, key: str) -> int:
        values = conn.untagged_responses.get(key) or []
        if not values:
            return 0
        # untagged_responses 的值可能是 bytes，也可能被拆成 (前段, 后段) 元组。
        raw = values[-1]
        if isinstance(raw, tuple):
            raw = raw[0]
        try:
            return int(as_text(raw).strip().split()[0])
        except (ValueError, IndexError):
            return 0

    @staticmethod
    def _close_imap_connection(conn: imaplib.IMAP4 | None) -> None:
        if conn is None:
            return
        try:
            conn.logout()
        except Exception:  # noqa: BLE001 - 关闭失败不影响结果
            with contextlib.suppress(Exception):
                conn.shutdown()


__all__ = ["FETCH_CHUNK", "FETCH_HEADER_SPEC", "ID_COMMAND_ARG", "ImapClientMixin"]
