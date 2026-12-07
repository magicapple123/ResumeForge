# SPDX-License-Identifier: Apache-2.0
"""线程化最简 IMAP4rev1 测试服务（标准库实现，零新增依赖）。

邮件中心后端 Provider / 同步的集成测试需要"真实协议"而不是 mock：本模块在
127.0.0.1 的随机空闲端口上跑一个讲 IMAP4rev1 子集的服务器，用标准库
imaplib 就能连、登录、选夹、抓取、改标志、APPEND、EXPUNGE。

设计边界
--------
- 只实现 A 的 Provider 契约所需的最小命令集（见 _dispatch）；不是完整 IMAP。
- 端口随 port=0 由系统分配，Windows 本机无特权端口要求。
- 每连接一个线程；服务器状态由 threading.RLock 保护，测试线程可在服务运行时
  直接改远端状态（append/delete_message/set_flags/bump_uidvalidity），
  等价于"外部客户端操作"，供 M04/M05 对账用例使用。
- 明文 TCP（不提供 TLS）：真实服务商走 SSL，测试服务走本地明文，Provider 的
  ssl 开关要允许关。

典型用法::

    from tests.mail_support import LocalImapServer, DEFAULT_ACCOUNTS, seed_standard

    with LocalImapServer() as server:
        seed_standard(server, DEFAULT_ACCOUNTS[0])
        import imaplib
        client = imaplib.IMAP4(server.host, server.port)
        client.login(*DEFAULT_ACCOUNTS[0].imap_credentials)
        typ, data = client.select("INBOX")
        typ, data = client.uid("FETCH", "1:*", "(FLAGS INTERNALDATE RFC822.SIZE BODY.PEEK[HEADER])")
"""

from __future__ import annotations

import base64
import contextlib
import datetime as dt
import email
import re
import socket
import threading
from dataclasses import dataclass, field

CRLF = b"\r\n"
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
_FLAGS = ("\\Answered", "\\Flagged", "\\Deleted", "\\Seen", "\\Draft")
_SPECIAL_USE = {
    "sent": "\\Sent",
    "drafts": "\\Drafts",
    "junk": "\\Junk",
    "trash": "\\Trash",
    "archive": "\\Archive",
    "flagged": "\\Flagged",
    "all": "\\All",
}
_LITERAL_RE = re.compile(rb"\{(\d+)\+?\}$")


def format_internaldate(value: dt.datetime) -> str:
    """IMAP INTERNALDATE 格式（手写月份名，避免 Windows 非英文 locale 漂移）。"""
    if value.tzinfo is None:
        value = value.replace(tzinfo=dt.UTC)
    offset = value.utcoffset() or dt.timedelta(0)
    total = int(offset.total_seconds())
    sign = "+" if total >= 0 else "-"
    total = abs(total)
    hours, minutes = divmod(total // 60, 60)
    month = _MONTHS[value.month - 1]
    return f"{value.day:02d}-{month}-{value.year} {value.hour:02d}:{value.minute:02d}:{value.second:02d} {sign}{hours:02d}{minutes:02d}"


def parse_imap_date(text: str) -> dt.date | None:
    """解析 7-Dec-2026 / 07-Dec-2026（SEARCH SINCE/BEFORE）。"""
    match = re.match(r"^\s*(\d{1,2})-([A-Za-z]{3})-(\d{4})\s*$", text)
    if not match:
        return None
    month = _MONTHS.index(match.group(2).title()) + 1
    return dt.date(int(match.group(3)), month, int(match.group(1)))


@dataclass
class StoredMessage:
    """一条远端邮件（raw 为完整 RFC822 字节）。"""

    uid: int
    raw: bytes
    flags: set[str] = field(default_factory=set)
    internal_date: dt.datetime = field(default_factory=lambda: dt.datetime.now(dt.UTC))

    def flags_text(self) -> str:
        ordered = [flag for flag in _FLAGS if flag in self.flags]
        ordered.extend(sorted(self.flags - set(_FLAGS)))
        return "(" + " ".join(ordered) + ")"


@dataclass
class Mailbox:
    name: str
    uidvalidity: int = 1
    next_uid: int = 1
    messages: dict[int, StoredMessage] = field(default_factory=dict)
    special_use: str = ""

    def sorted_messages(self) -> list[StoredMessage]:
        return [self.messages[uid] for uid in sorted(self.messages)]

    def next_message(self) -> int:
        uid = self.next_uid
        self.next_uid = uid + 1
        return uid


@dataclass
class ImapAccount:
    address: str
    password: str | None = None
    oauth_token: str | None = None
    display_name: str = ""
    mailboxes: dict[str, Mailbox] = field(default_factory=dict)

    def mailbox(self, name: str) -> Mailbox:
        for existing in self.mailboxes:
            if existing.upper() == name.upper():
                return self.mailboxes[existing]
        raise KeyError(name)


def _default_mailboxes() -> dict[str, Mailbox]:
    boxes: dict[str, Mailbox] = {}
    for uidvalidity, name in enumerate(("INBOX", "Sent", "Drafts", "Archive", "Trash"), start=1):
        boxes[name] = Mailbox(
            name=name, uidvalidity=uidvalidity, special_use=_SPECIAL_USE.get(name.lower(), "")
        )
    return boxes


def _split_header_body(raw: bytes) -> tuple[bytes, bytes]:
    for separator in (b"\r\n\r\n", b"\n\n"):
        index = raw.find(separator)
        if index >= 0:
            return raw[: index + len(separator)], raw[index + len(separator) :]
    return raw, b""


def _quote(value: str) -> str:
    return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'


class _TokenReader:
    """把 imaplib 发来的一行命令切成参数，遇到 {n} 字面量时回 + 继续读。"""

    def __init__(self, session, line: bytes) -> None:
        self._session = session
        self._line = line.rstrip(b"\r\n")

    def read(self) -> list[bytes]:
        tokens: list[bytes] = []
        line = self._line
        while True:
            found, literal_size = _tokenize_line(line)
            tokens.extend(found)
            if literal_size is None:
                return tokens
            self._session.write_line(b"+ Ready for literal data")
            tokens.append(self._session.read_exact(literal_size))
            line = self._session.rfile.readline()
            if not line:
                raise ConnectionError("client closed during literal")
            line = line.rstrip(b"\r\n")


def _tokenize_line(line: bytes) -> tuple[list[bytes], int | None]:
    """返回 (tokens, trailing_literal_size)。括号作为独立 token 保留。"""
    tokens: list[bytes] = []
    index = 0
    length = len(line)
    literal_size: int | None = None
    while index < length:
        char = line[index : index + 1]
        if char in (b" ", b"\t"):
            index += 1
            continue
        if char == b'"':
            value = bytearray()
            index += 1
            while index < length:
                current = line[index : index + 1]
                if current == b"\\" and index + 1 < length:
                    value += line[index + 1 : index + 2]
                    index += 2
                    continue
                if current == b'"':
                    index += 1
                    break
                value += current
                index += 1
            tokens.append(bytes(value))
            continue
        if char in (b"(", b")"):
            tokens.append(char)
            index += 1
            continue
        match = _LITERAL_RE.match(line, index)
        if match and match.end() == length:
            literal_size = int(match.group(1))
            break
        end = index
        while end < length and line[end : end + 1] not in (b" ", b"\t", b"(", b")"):
            end += 1
        tokens.append(line[index:end])
        index = end
    return tokens, literal_size


class LocalImapServer:
    """本地线程化 IMAP4rev1 测试服务。"""

    def __init__(
        self, *, host: str = "127.0.0.1", port: int = 0, accounts: list[ImapAccount] | None = None
    ) -> None:
        self.host = host
        self._requested_port = port
        self.port = 0
        self.accounts: dict[str, ImapAccount] = {}
        self.command_log: list[str] = []
        self._lock = threading.RLock()
        self._log_lock = threading.Lock()
        self._sessions: set[_ImapSession] = set()
        self._sessions_lock = threading.Lock()
        self._stop_event = threading.Event()
        self._socket: socket.socket | None = None
        self._accept_thread: threading.Thread | None = None
        self._reject_connections = False
        self._injections: dict[str, int] = {}
        for account in accounts or []:
            self.add_account(account)

    # -- 生命周期 -------------------------------------------------------
    @property
    def address(self) -> tuple[str, int]:
        return self.host, self.port

    def start(self) -> LocalImapServer:
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind((self.host, self._requested_port))
        sock.listen(32)
        self.host, self.port = sock.getsockname()[:2]
        self._socket = sock
        self._stop_event.clear()
        self._accept_thread = threading.Thread(
            target=self._accept_loop, name="imap-accept", daemon=True
        )
        self._accept_thread.start()
        return self

    def stop(self) -> None:
        self._stop_event.set()
        if self._socket is not None:
            with contextlib.suppress(OSError):
                self._socket.close()
        with self._sessions_lock:
            sessions = list(self._sessions)
        for session in sessions:
            session.close()
        if self._accept_thread is not None:
            self._accept_thread.join(timeout=5)
        self._accept_thread = None
        self._socket = None

    def __enter__(self) -> LocalImapServer:
        return self.start()

    def __exit__(self, *exc_info: object) -> None:
        self.stop()

    def _accept_loop(self) -> None:
        assert self._socket is not None
        while not self._stop_event.is_set():
            try:
                conn, addr = self._socket.accept()
            except OSError:
                break
            if self._reject_connections or self._stop_event.is_set():
                with contextlib.suppress(OSError):
                    conn.close()
                continue
            session = _ImapSession(self, conn, addr)
            with self._sessions_lock:
                self._sessions.add(session)
            session.start()

    # -- 测试端直接操作远端状态的 API -----------------------------------
    def add_account(self, account: ImapAccount) -> ImapAccount:
        with self._lock:
            if not account.mailboxes:
                account.mailboxes = _default_mailboxes()
            self.accounts[account.address.lower()] = account
        return account

    def remove_account(self, address: str) -> None:
        with self._lock:
            self.accounts.pop(address.lower(), None)

    def find_account(self, login: str) -> ImapAccount | None:
        with self._lock:
            if login.lower() in self.accounts:
                return self.accounts[login.lower()]
            for account in self.accounts.values():
                if account.address.lower() == login.lower():
                    return account
        return None

    def folders(self, address: str) -> list[str]:
        with self._lock:
            return list(self._account(address).mailboxes)

    def create_folder(self, address: str, name: str, *, special_use: str = "") -> Mailbox:
        with self._lock:
            account = self._account(address)
            mailbox = Mailbox(
                name=name, uidvalidity=self._next_uidvalidity(account), special_use=special_use
            )
            account.mailboxes[name] = mailbox
            return mailbox

    def append(
        self,
        address: str,
        folder: str,
        raw: bytes,
        *,
        flags: tuple[str, ...] | list[str] | set[str] = (),
        internal_date: dt.datetime | None = None,
    ) -> int:
        with self._lock:
            mailbox = self._account(address).mailbox(folder)
            return _append_locked(mailbox, raw, flags, internal_date)

    def delete_message(self, address: str, folder: str, uid: int) -> bool:
        with self._lock:
            return self._account(address).mailbox(folder).messages.pop(uid, None) is not None

    def set_flags(
        self,
        address: str,
        folder: str,
        uid: int,
        *,
        add: tuple[str, ...] | list[str] = (),
        remove: tuple[str, ...] | list[str] = (),
    ) -> set[str]:
        with self._lock:
            message = self._account(address).mailbox(folder).messages[uid]
            message.flags.update(_canonical_flags(add))
            message.flags.difference_update(_canonical_flags(remove))
            return set(message.flags)

    def bump_uidvalidity(self, address: str, folder: str, *, clear: bool = True) -> int:
        """模拟服务端重建文件夹：UIDVALIDITY 变化，旧 UID 作废。"""
        with self._lock:
            account = self._account(address)
            mailbox = account.mailbox(folder)
            mailbox.uidvalidity = self._next_uidvalidity(account)
            mailbox.next_uid = 1
            if clear:
                mailbox.messages.clear()
            return mailbox.uidvalidity

    def messages(self, address: str, folder: str) -> list[StoredMessage]:
        with self._lock:
            return [
                StoredMessage(
                    uid=message.uid,
                    raw=message.raw,
                    flags=set(message.flags),
                    internal_date=message.internal_date,
                )
                for message in self._account(address).mailbox(folder).sorted_messages()
            ]

    def raw_message(self, address: str, folder: str, uid: int) -> bytes:
        with self._lock:
            return self._account(address).mailbox(folder).messages[uid].raw

    def uidvalidity(self, address: str, folder: str) -> int:
        with self._lock:
            return self._account(address).mailbox(folder).uidvalidity

    def message_count(self, address: str, folder: str = "INBOX") -> int:
        with self._lock:
            return len(self._account(address).mailbox(folder).messages)

    # -- 故障注入 -------------------------------------------------------
    @property
    def reject_connections(self) -> bool:
        return self._reject_connections

    @reject_connections.setter
    def reject_connections(self, value: bool) -> None:
        self._reject_connections = value

    def inject_disconnect(self, command: str, times: int = 1) -> None:
        """在 command 命令处理完后主动断开连接（模拟网络中断/不完整批次）。"""
        with self._lock:
            self._injections[command.upper()] = times

    def disconnect_all(self) -> None:
        with self._sessions_lock:
            sessions = list(self._sessions)
        for session in sessions:
            session.close()

    def clear_command_log(self) -> None:
        with self._log_lock:
            self.command_log.clear()

    # -- 内部工具 -------------------------------------------------------
    def _account(self, address: str) -> ImapAccount:
        account = self.accounts.get(address.lower())
        if account is None:
            raise KeyError(f"unknown account: {address}")
        return account

    def _next_uidvalidity(self, account: ImapAccount) -> int:
        existing = [mailbox.uidvalidity for mailbox in account.mailboxes.values()]
        return (max(existing) if existing else 0) + 1

    def log_command(self, text: str) -> None:
        with self._log_lock:
            self.command_log.append(text)
            if len(self.command_log) > 2000:
                del self.command_log[:1000]

    def consume_injection(self, command: str) -> bool:
        with self._lock:
            remaining = self._injections.get(command.upper(), 0)
            if remaining <= 0:
                return False
            self._injections[command.upper()] = remaining - 1
            return True


def _canonical_flags(values) -> set[str]:
    result: set[str] = set()
    for value in values:
        text = value if value.startswith("\\") else "\\" + value
        for known in _FLAGS:
            if known.lower() == text.lower():
                result.add(known)
                break
        else:
            result.add(text)
    return result


def _append_locked(mailbox: Mailbox, raw: bytes, flags, internal_date: dt.datetime | None) -> int:
    uid = mailbox.next_message()
    mailbox.messages[uid] = StoredMessage(
        uid=uid,
        raw=raw,
        flags=_canonical_flags(flags),
        internal_date=internal_date or dt.datetime.now(dt.UTC),
    )
    return uid


class _ImapSession(threading.Thread):
    """单连接会话：读一行、执行一条命令。"""

    def __init__(self, server: LocalImapServer, conn: socket.socket, addr: tuple[str, int]) -> None:
        super().__init__(name=f"imap-session-{addr[1]}", daemon=True)
        self.server = server
        self.conn = conn
        self.addr = addr
        self.rfile = conn.makefile("rb")
        self.wfile = conn.makefile("wb")
        self.account: ImapAccount | None = None
        self.mailbox: Mailbox | None = None
        self.readonly = False
        self._closed = threading.Event()

    # -- IO -------------------------------------------------------------
    def write_line(self, line: bytes) -> None:
        self._write(line + CRLF)

    def _write(self, data: bytes) -> None:
        try:
            self.wfile.write(data)
            self.wfile.flush()
        except (OSError, ValueError):
            self._closed.set()

    def read_exact(self, size: int) -> bytes:
        chunks: list[bytes] = []
        remaining = size
        while remaining > 0:
            chunk = self.rfile.read(remaining)
            if not chunk:
                raise ConnectionError("connection closed in literal")
            chunks.append(chunk)
            remaining -= len(chunk)
        return b"".join(chunks)

    def close(self) -> None:
        if self._closed.is_set():
            return
        self._closed.set()
        with contextlib.suppress(OSError):
            self.conn.shutdown(socket.SHUT_RDWR)
        with contextlib.suppress(OSError):
            self.conn.close()

    # -- 主循环 ---------------------------------------------------------
    def run(self) -> None:
        try:
            self._untagged(
                "OK [CAPABILITY IMAP4rev1 AUTH=PLAIN AUTH=XOAUTH2 UIDPLUS UNSELECT] ResumeForge test IMAP ready"
            )
            while not self._closed.is_set():
                line = self.rfile.readline()
                if not line:
                    break
                self._handle_line(line)
        except (ConnectionError, OSError, ValueError):
            pass
        finally:
            self.close()
            with self.server._sessions_lock:
                self.server._sessions.discard(self)

    def _handle_line(self, line: bytes) -> None:
        try:
            tokens = _TokenReader(self, line).read()
        except ConnectionError:
            self.close()
            return
        if not tokens:
            return
        tag = _text(tokens[0])
        if len(tokens) < 2:
            self._send(tag, "BAD", "missing command")
            return
        command = _text(tokens[1]).upper()
        args = tokens[2:]
        uid_mode = False
        if command == "UID":
            if not args:
                self._send(tag, "BAD", "UID needs a command")
                return
            uid_mode = True
            command = _text(args[0]).upper()
            args = args[1:]
        label = ("UID " if uid_mode else "") + command
        self.server.log_command(" ".join([tag, label] + [_text(a) for a in args]))
        try:
            self._dispatch(tag, command, args, uid_mode)
        except KeyError as exc:
            self._send(tag, "NO", f"no such mailbox: {exc}")
        except (ValueError, IndexError) as exc:
            self._send(tag, "BAD", f"invalid command: {exc}")
        if self.server.consume_injection(command):
            self._untagged("BYE injected disconnect")
            self.close()

    # -- 响应辅助 -------------------------------------------------------
    def _untagged(self, text: str) -> None:
        self._write(b"* " + text.encode("utf-8") + CRLF)

    def _send(self, tag: str, status: str, text: str) -> None:
        self._write(f"{tag} {status} {text}".encode() + CRLF)

    def _send_ok(self, tag: str, text: str = "completed", code: str | None = None) -> None:
        prefix = f"[{code}] " if code else ""
        self._send(tag, "OK", prefix + text)

    # -- 命令分发 -------------------------------------------------------
    def _dispatch(self, tag: str, command: str, args: list[bytes], uid_mode: bool) -> None:
        if command == "CAPABILITY":
            self._untagged("CAPABILITY IMAP4rev1 AUTH=PLAIN AUTH=XOAUTH2 UIDPLUS UNSELECT")
            self._send_ok(tag, "CAPABILITY completed")
        elif command == "NOOP":
            self._send_ok(tag, "NOOP completed")
        elif command == "LOGIN":
            self._cmd_login(tag, args)
        elif command == "AUTHENTICATE":
            self._cmd_authenticate(tag, args)
        elif command == "LOGOUT":
            self._untagged("BYE logging out")
            self._send_ok(tag, "LOGOUT completed")
            self.close()
        elif command == "LIST":
            self._cmd_list(tag, args)
        elif command == "STATUS":
            self._cmd_status(tag, args)
        elif command in ("SELECT", "EXAMINE"):
            self._cmd_select(tag, args, readonly=command == "EXAMINE")
        elif command == "FETCH":
            self._cmd_fetch(tag, args, uid_mode=uid_mode)
        elif command == "STORE":
            self._cmd_store(tag, args, uid_mode=uid_mode)
        elif command == "APPEND":
            self._cmd_append(tag, args)
        elif command == "EXPUNGE":
            self._cmd_expunge(tag, args if uid_mode else [])
        elif command == "CLOSE":
            if self.mailbox is not None and not self.readonly:
                self._expunge_locked()
            self.mailbox = None
            self.readonly = False
            self._send_ok(tag, "CLOSE completed")
        elif command == "UNSELECT":
            self.mailbox = None
            self.readonly = False
            self._send_ok(tag, "UNSELECT completed")
        elif command == "SEARCH":
            self._cmd_search(tag, args, uid_mode=uid_mode)
        elif command == "CHECK":
            self._send_ok(tag, "CHECK completed")
        else:
            self._send(tag, "BAD", f"unsupported command: {command}")

    # -- 认证 -----------------------------------------------------------
    def _cmd_login(self, tag: str, args: list[bytes]) -> None:
        if len(args) < 2:
            self._send(tag, "BAD", "LOGIN needs user and password")
            return
        login = _text(args[0])
        password = _text(args[1])
        account = self.server.find_account(login)
        if account is None or account.password is None or account.password != password:
            self._send(tag, "NO", "[AUTHENTICATIONFAILED] Invalid credentials")
            return
        self.account = account
        self._send_ok(tag, "LOGIN completed")

    def _cmd_authenticate(self, tag: str, args: list[bytes]) -> None:
        mechanism = _text(args[0]).upper() if args else ""
        if mechanism not in ("XOAUTH2", "PLAIN"):
            self._send(tag, "NO", "unsupported AUTHENTICATE mechanism")
            return
        self.write_line(b"+ ")
        payload_line = self.rfile.readline()
        if not payload_line:
            raise ConnectionError("client closed during authenticate")
        payload = base64.b64decode(payload_line.strip() or b"")
        login = password = token = ""
        if mechanism == "XOAUTH2":
            for piece in payload.split(b"\x01"):
                if piece.startswith(b"user="):
                    login = piece[5:].decode("utf-8", "replace")
                elif piece.startswith(b"auth=Bearer "):
                    token = piece[len(b"auth=Bearer ") :].decode("utf-8", "replace")
        else:
            pieces = payload.split(b"\x00")
            if len(pieces) >= 3:
                login = pieces[1].decode("utf-8", "replace")
                password = pieces[2].decode("utf-8", "replace")
        account = self.server.find_account(login) if login else None
        valid = account is not None and (
            (
                mechanism == "XOAUTH2"
                and account.oauth_token is not None
                and account.oauth_token == token
            )
            or (
                mechanism == "PLAIN"
                and account.password is not None
                and account.password == password
            )
        )
        if not valid:
            self._send(tag, "NO", "[AUTHENTICATIONFAILED] Invalid credentials")
            return
        self.account = account
        self._send_ok(tag, "AUTHENTICATE completed")

    # -- 目录 -----------------------------------------------------------
    def _cmd_list(self, tag: str, args: list[bytes]) -> None:
        if self.account is None:
            self._send(tag, "BAD", "not authenticated")
            return
        pattern = _text(args[1]) if len(args) > 1 else "*"
        if not pattern:
            self._untagged('LIST (\\Noselect) "/" ""')
            self._send_ok(tag, "LIST completed")
            return
        regex = _imap_pattern_to_regex(pattern)
        for name, mailbox in self.account.mailboxes.items():
            if not regex.match(name):
                continue
            attrs = ["\\HasNoChildren"]
            if mailbox.special_use:
                attrs.append(mailbox.special_use)
            self._untagged(f'LIST ({" ".join(attrs)}) "/" {_quote(name)}')
        self._send_ok(tag, "LIST completed")

    def _cmd_status(self, tag: str, args: list[bytes]) -> None:
        if self.account is None:
            self._send(tag, "BAD", "not authenticated")
            return
        name = _text(args[0])
        requested = [_text(token).upper() for token in args[1:] if token not in (b"(", b")")]
        mailbox = self.account.mailbox(name)
        unread = sum(1 for message in mailbox.messages.values() if "\\Seen" not in message.flags)
        values = {
            "MESSAGES": len(mailbox.messages),
            "RECENT": 0,
            "UIDNEXT": mailbox.next_uid,
            "UIDVALIDITY": mailbox.uidvalidity,
            "UNSEEN": unread,
        }
        items = " ".join(f"{item} {values[item]}" for item in requested if item in values)
        self._untagged(f"STATUS {_quote(mailbox.name)} ({items})")
        self._send_ok(tag, "STATUS completed")

    # -- 选夹 -----------------------------------------------------------
    def _cmd_select(self, tag: str, args: list[bytes], *, readonly: bool) -> None:
        if self.account is None:
            self._send(tag, "BAD", "not authenticated")
            return
        mailbox = self.account.mailbox(_text(args[0]))
        self.mailbox = mailbox
        self.readonly = readonly
        with self.server._lock:
            messages = mailbox.sorted_messages()
            unseen_seq = next(
                (
                    index
                    for index, message in enumerate(messages, start=1)
                    if "\\Seen" not in message.flags
                ),
                0,
            )
            self._untagged("FLAGS (\\Answered \\Flagged \\Deleted \\Seen \\Draft)")
            self._untagged(
                "OK [PERMANENTFLAGS (\\Answered \\Flagged \\Deleted \\Seen \\Draft \\*)] Flags permitted"
            )
            self._untagged(f"{len(messages)} EXISTS")
            self._untagged("0 RECENT")
            self._untagged(f"OK [UIDVALIDITY {mailbox.uidvalidity}] UIDs valid")
            self._untagged(f"OK [UIDNEXT {mailbox.next_uid}] Predicted next UID")
            if unseen_seq:
                self._untagged(f"OK [UNSEEN {unseen_seq}] First unseen")
            mode = "READ-ONLY" if readonly else "READ-WRITE"
        self._send_ok(tag, f"[{mode}] {'EXAMINE' if readonly else 'SELECT'} completed")

    # -- 抓取 -----------------------------------------------------------
    def _selected(self, tag: str) -> list[StoredMessage] | None:
        if self.mailbox is None:
            self._send(tag, "BAD", "no mailbox selected")
            return None
        with self.server._lock:
            return self.mailbox.sorted_messages()

    def _resolve_set(
        self, spec: str, messages: list[StoredMessage], uid_mode: bool
    ) -> list[StoredMessage]:
        maximum = (
            max((message.uid for message in messages), default=0) if uid_mode else len(messages)
        )
        wanted = _expand_sequence_set(spec, maximum)
        if uid_mode:
            return [message for message in messages if message.uid in wanted]
        return [message for index, message in enumerate(messages, start=1) if index in wanted]

    def _cmd_fetch(self, tag: str, args: list[bytes], *, uid_mode: bool) -> None:
        messages = self._selected(tag)
        if messages is None:
            return
        if not args:
            self._send(tag, "BAD", "FETCH needs a sequence set")
            return
        selected = self._resolve_set(_text(args[0]), messages, uid_mode)
        items = [token for token in args[1:] if token not in (b"(", b")")]
        if not items:
            self._send(tag, "BAD", "FETCH needs data items")
            return
        with self.server._lock:
            sequences = {id(message): index for index, message in enumerate(messages, start=1)}
            for message in selected:
                sequence = sequences[id(message)]
                fragments: list[bytes] = []
                mark_seen = False
                for item in items:
                    fragment, sets_seen = self._fetch_item(message, _text(item))
                    if fragment is None:
                        self._send(tag, "BAD", f"unsupported data item: {_text(item)}")
                        return
                    fragments.append(fragment)
                    mark_seen = mark_seen or sets_seen
                if mark_seen and not self.readonly and "\\Seen" not in message.flags:
                    message.flags.add("\\Seen")
                    fragments.append(b"FLAGS " + message.flags_text().encode("ascii"))
                self._write(
                    b"* "
                    + str(sequence).encode()
                    + b" FETCH ("
                    + b" ".join(fragments)
                    + b")"
                    + CRLF
                )
        self._send_ok(tag, "FETCH completed")

    def _fetch_item(self, message: StoredMessage, item: str) -> tuple[bytes | None, bool]:
        upper = item.upper()
        if upper == "UID":
            return b"UID " + str(message.uid).encode(), False
        if upper == "FLAGS":
            return b"FLAGS " + message.flags_text().encode("ascii"), False
        if upper == "INTERNALDATE":
            return b'INTERNALDATE "' + format_internaldate(
                message.internal_date
            ).encode() + b'"', False
        if upper == "RFC822.SIZE":
            return b"RFC822.SIZE " + str(len(message.raw)).encode(), False
        if upper in ("RFC822", "RFC822.HEADER", "RFC822.TEXT"):
            data = _whole_message_section(message.raw, upper)
            if data is None:
                return None, False
            return _literal_item(upper, data), upper != "RFC822.HEADER"
        if upper == "BODYSTRUCTURE":
            return b"BODYSTRUCTURE " + _bodystructure(message.raw).encode("utf-8"), False
        match = re.match(r"^BODY(?:\.PEEK)?\[(.*)\]$", item, re.IGNORECASE)
        if match:
            section = match.group(1)
            data = _section_bytes(message.raw, section)
            if data is None:
                return None, False
            name = "BODY[" + section + "]"
            peek = ".PEEK" in upper
            return _literal_item(name, data), not peek
        return None, False

    # -- 标志 -----------------------------------------------------------
    def _cmd_store(self, tag: str, args: list[bytes], *, uid_mode: bool) -> None:
        messages = self._selected(tag)
        if messages is None:
            return
        if self.readonly:
            self._send(tag, "NO", "mailbox is read-only")
            return
        if len(args) < 2:
            self._send(tag, "BAD", "STORE needs a sequence set")
            return
        selected = self._resolve_set(_text(args[0]), messages, uid_mode)
        operation = _text(args[1]).upper()
        silent = operation.endswith(".SILENT")
        base = operation[: -len(".SILENT")] if silent else operation
        if base not in ("+FLAGS", "-FLAGS", "FLAGS"):
            self._send(tag, "BAD", f"unsupported STORE operation: {operation}")
            return
        flags = _canonical_flags([_text(token) for token in args[2:] if token not in (b"(", b")")])
        with self.server._lock:
            sequences = {id(message): index for index, message in enumerate(messages, start=1)}
            for message in selected:
                if base == "+FLAGS":
                    message.flags.update(flags)
                elif base == "-FLAGS":
                    message.flags.difference_update(flags)
                else:
                    message.flags = set(flags)
                if not silent:
                    sequence = sequences[id(message)]
                    self._write(
                        b"* "
                        + str(sequence).encode()
                        + b" FETCH (UID "
                        + str(message.uid).encode()
                        + b" FLAGS "
                        + message.flags_text().encode("ascii")
                        + b")"
                        + CRLF
                    )
        self._send_ok(tag, "STORE completed")

    # -- 追加 -----------------------------------------------------------
    def _cmd_append(self, tag: str, args: list[bytes]) -> None:
        if self.account is None:
            self._send(tag, "BAD", "not authenticated")
            return
        if not args:
            self._send(tag, "BAD", "APPEND needs a mailbox")
            return
        name = _text(args[0])
        flags: set[str] = set()
        internal_date: dt.datetime | None = None
        raw: bytes | None = None
        index = 1
        while index < len(args):
            token = args[index]
            if token == b"(":
                index += 1
                while index < len(args) and args[index] != b")":
                    flags |= _canonical_flags([_text(args[index])])
                    index += 1
                index += 1
                continue
            parsed_date = _parse_optional_date(_text(token))
            if parsed_date is not None:
                internal_date = parsed_date
            else:
                raw = token
            index += 1
        if raw is None:
            self._send(tag, "BAD", "APPEND needs message literal")
            return
        with self.server._lock:
            mailbox = self.account.mailbox(name)
            uid = _append_locked(mailbox, raw, flags, internal_date)
            uidvalidity = mailbox.uidvalidity
        self._send_ok(tag, "APPEND completed", code=f"APPENDUID {uidvalidity} {uid}")

    # -- 删除/清理 ------------------------------------------------------
    def _expunge_locked(self) -> None:
        assert self.mailbox is not None
        deleted = [
            message.uid
            for message in self.mailbox.sorted_messages()
            if "\\Deleted" in message.flags
        ]
        for uid in deleted:
            self.mailbox.messages.pop(uid, None)

    def _cmd_expunge(self, tag: str, uid_args: list[bytes]) -> None:
        messages = self._selected(tag)
        if messages is None:
            return
        if self.readonly:
            self._send(tag, "NO", "mailbox is read-only")
            return
        with self.server._lock:
            allowed_uids: set[int] | None = None
            if uid_args:
                allowed_uids = {
                    message.uid for message in self._resolve_set(_text(uid_args[0]), messages, True)
                }
            sequences = []
            for sequence, message in enumerate(messages, start=1):
                if "\\Deleted" not in message.flags:
                    continue
                if allowed_uids is not None and message.uid not in allowed_uids:
                    continue
                sequences.append(sequence)
            for sequence in reversed(sequences):
                current = self.mailbox.sorted_messages()
                if sequence - 1 < len(current):
                    self.mailbox.messages.pop(current[sequence - 1].uid, None)
            for sequence in reversed(sequences):
                self._untagged(f"{sequence} EXPUNGE")
        self._send_ok(tag, "EXPUNGE completed")

    # -- 搜索 -----------------------------------------------------------
    def _cmd_search(self, tag: str, args: list[bytes], *, uid_mode: bool) -> None:
        messages = self._selected(tag)
        if messages is None:
            return
        tokens = [_text(token) for token in args if token not in (b"(", b")")]
        try:
            predicate = _build_search_predicate(tokens)
        except ValueError as exc:
            self._send(tag, "BAD", f"invalid SEARCH: {exc}")
            return
        with self.server._lock:
            if uid_mode:
                values = [message.uid for message in messages if predicate(message)]
            else:
                values = [
                    index for index, message in enumerate(messages, start=1) if predicate(message)
                ]
        self._untagged("SEARCH " + " ".join(str(value) for value in values))
        self._send_ok(tag, "SEARCH completed")


# -- 模块级解析/序列化工具 ---------------------------------------------


def _text(token: bytes) -> str:
    return token.decode("utf-8", "replace")


def _literal_item(name: str, data: bytes) -> bytes:
    return name.encode("ascii") + b" {" + str(len(data)).encode() + b"}" + CRLF + data


def _whole_message_section(raw: bytes, item: str) -> bytes | None:
    if item == "RFC822":
        return raw
    header, body = _split_header_body(raw)
    return header if item == "RFC822.HEADER" else body


def _section_bytes(raw: bytes, section: str) -> bytes | None:
    section = section.strip()
    if not section:
        return raw
    upper = section.upper()
    header, body = _split_header_body(raw)
    if upper == "HEADER":
        return header
    if upper == "TEXT":
        return body
    if upper.startswith("HEADER.FIELDS"):
        fields_match = re.search(r"\(([^)]*)\)", section)
        wanted = {
            part.lower()
            for part in re.findall(r"[A-Za-z0-9-]+", fields_match.group(1) if fields_match else "")
        }
        if not wanted:
            return header
        lines = [
            line
            for line in header.split(b"\r\n")
            if line and line.split(b":", 1)[0].strip().decode("ascii", "ignore").lower() in wanted
        ]
        return b"\r\n".join(lines) + b"\r\n\r\n"
    parts = upper.split(".")
    suffixes = {"MIME", "TEXT", "HEADER"}
    numbers: list[int] = []
    suffix = ""
    for part in parts:
        if part in suffixes:
            suffix = part
        else:
            try:
                numbers.append(int(part))
            except ValueError:
                return None
    message = email.message_from_bytes(raw)
    node = message
    for number in numbers:
        payload = node.get_payload()
        if not isinstance(payload, list) or number < 1 or number > len(payload):
            return None
        node = payload[number - 1]
    if not numbers:
        return None
    data = node.as_bytes()
    if suffix == "MIME":
        return _split_header_body(data)[0]
    if suffix == "TEXT":
        return _split_header_body(data)[1]
    if suffix == "HEADER":
        return _split_header_body(data)[0]
    if numbers == [1] and not message.is_multipart():
        return body
    if node.is_multipart():
        return data
    return _split_header_body(data)[1]


def _encode_param(value: str) -> str:
    return _quote(value) if value else "NIL"


def _bodystructure(raw: bytes) -> str:
    message = email.message_from_bytes(raw)

    def describe(part: email.message.Message) -> str:
        if part.is_multipart():
            inner = " ".join(describe(child) for child in part.get_payload())
            return f"({inner} {_quote(part.get_content_subtype().upper())})"
        ctype = part.get_content_type()
        maintype, _, subtype = ctype.partition("/")
        params = part.get_params(failobj=[]) or []
        pairs: list[str] = []
        for name, value in params[1:]:
            pairs.extend([_quote(name.upper()), _encode_param(str(value))])
        params_text = "(" + " ".join(pairs) + ")" if pairs else "NIL"
        encoding = (part.get("Content-Transfer-Encoding") or "7bit").upper()
        try:
            payload = part.get_payload(decode=True)
        except Exception:
            payload = None
        size = len(payload) if isinstance(payload, bytes) else len(part.as_bytes())
        fields = [
            _quote(maintype.upper()),
            _quote(subtype.upper()),
            params_text,
            _encode_param(str(part.get("Content-ID") or "")),
            _encode_param(str(part.get("Content-Description") or "")),
            _quote(encoding),
            str(size),
        ]
        if maintype.upper() == "TEXT":
            try:
                text = part.get_payload(decode=True) or b""
            except Exception:
                text = b""
            fields.append(str(text.count(b"\n")))
        if ctype == "message/rfc822":
            fields.extend(["NIL", "NIL", "0"])
        return "(" + " ".join(fields) + ")"

    return describe(message)


def _expand_sequence_set(spec: str, maximum: int) -> set[int]:
    result: set[int] = set()
    for chunk in spec.split(","):
        chunk = chunk.strip()
        if not chunk:
            continue
        if ":" in chunk:
            raw_low, raw_high = chunk.split(":", 1)
            low = maximum if raw_low.strip() == "*" else int(raw_low)
            high = maximum if raw_high.strip() == "*" else int(raw_high)
            if low > high:
                low, high = high, low
            result.update(range(max(low, 1), high + 1))
        else:
            value = maximum if chunk == "*" else int(chunk)
            if value >= 1:
                result.add(value)
    return result


def _imap_pattern_to_regex(pattern: str) -> re.Pattern[str]:
    escaped = ""
    for char in pattern:
        if char == "*":
            escaped += ".*"
        elif char == "%":
            escaped += "[^/]*"
        else:
            escaped += re.escape(char)
    return re.compile("^" + escaped + "$", re.IGNORECASE)


def _parse_optional_date(text: str) -> dt.datetime | None:
    for fmt in ("%d-%b-%Y %H:%M:%S %z", "%d-%b-%Y %H:%M:%S"):
        try:
            parsed = dt.datetime.strptime(text, fmt)
        except ValueError:
            continue
        return parsed.replace(tzinfo=parsed.tzinfo or dt.UTC)
    return None


def _build_search_predicate(tokens: list[str]):
    """把 SEARCH 条件编译成 StoredMessage -> bool（AND 语义，支持 NOT）。"""

    def header_of(message: StoredMessage, name: str) -> str:
        headers, _ = _split_header_body(message.raw)
        parsed = email.message_from_bytes(headers)
        return str(parsed.get(name, ""))

    def make(index: int):
        if index >= len(tokens):
            raise ValueError("missing criterion")
        token = tokens[index].upper()
        negate = False
        if token == "NOT":
            negate = True
            index += 1
            if index >= len(tokens):
                raise ValueError("NOT without criterion")
            token = tokens[index].upper()

        def wrapper(check):
            return (lambda message: not check(message)) if negate else check

        if token == "ALL":
            return wrapper(lambda message: True), index + 1
        if token == "SEEN":
            return wrapper(lambda message: "\\Seen" in message.flags), index + 1
        if token == "UNSEEN":
            return wrapper(lambda message: "\\Seen" not in message.flags), index + 1
        if token == "FLAGGED":
            return wrapper(lambda message: "\\Flagged" in message.flags), index + 1
        if token == "UNFLAGGED":
            return wrapper(lambda message: "\\Flagged" not in message.flags), index + 1
        if token == "DELETED":
            return wrapper(lambda message: "\\Deleted" in message.flags), index + 1
        if token == "UNDELETED":
            return wrapper(lambda message: "\\Deleted" not in message.flags), index + 1
        if token in ("ANSWERED", "UNANSWERED", "DRAFT", "UNDRAFT"):
            flag = "\\Answered" if "ANSWERED" in token else "\\Draft"
            want = not token.startswith("UN")
            return wrapper(lambda message: (flag in message.flags) == want), index + 1
        if token in ("SINCE", "BEFORE", "ON"):
            if index + 1 >= len(tokens):
                raise ValueError(f"{token} needs a date")
            target = parse_imap_date(tokens[index + 1])
            if target is None:
                raise ValueError(f"bad date: {tokens[index + 1]}")
            if token == "SINCE":
                check = lambda message: message.internal_date.date() >= target  # noqa: E731
            elif token == "BEFORE":
                check = lambda message: message.internal_date.date() < target  # noqa: E731
            else:
                check = lambda message: message.internal_date.date() == target  # noqa: E731
            return wrapper(check), index + 2
        if token == "UID":
            if index + 1 >= len(tokens):
                raise ValueError("UID needs a set")
            spec = tokens[index + 1]

            def uid_check(message: StoredMessage) -> bool:
                return any(_uid_in_set(message.uid, chunk) for chunk in spec.split(","))

            return wrapper(uid_check), index + 2
        if token in ("FROM", "TO", "CC", "SUBJECT"):
            if index + 1 >= len(tokens):
                raise ValueError(f"{token} needs a value")
            needle = tokens[index + 1].lower()
            header_name = {"FROM": "From", "TO": "To", "CC": "Cc", "SUBJECT": "Subject"}[token]
            check = lambda message: needle in header_of(message, header_name).lower()  # noqa: E731
            return wrapper(check), index + 2
        raise ValueError(f"unsupported criterion: {tokens[index]}")

    predicates = []
    index = 0
    while index < len(tokens):
        predicate, index = make(index)
        predicates.append(predicate)
    return lambda message: all(predicate(message) for predicate in predicates)


def _uid_in_set(uid: int, chunk: str) -> bool:
    chunk = chunk.strip()
    if not chunk:
        return False
    if ":" in chunk:
        low, high = chunk.split(":", 1)
        low_value = 10**9 if low.strip() == "*" else int(low)
        high_value = 10**9 if high.strip() == "*" else int(high)
        if low_value > high_value:
            low_value, high_value = high_value, low_value
        return low_value <= uid <= high_value
    return uid == int(chunk)
