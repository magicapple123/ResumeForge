# SPDX-License-Identifier: Apache-2.0
"""线程化 SMTP 捕获服务（标准库实现，零新增依赖）。

Provider 的发送链路用标准库 smtplib 走真实 SMTP 协议；本服务在 127.0.0.1 的
随机空闲端口上收信，把每封投递的原文（含 MIME 附件）完整捕获，供测试断言
服务端实际发出的字节，而不是断言 mock 的入参。

支持：EHLO/HELO、AUTH PLAIN/LOGIN（可校验账户）、MAIL FROM、RCPT TO（可按地址
拒收，用于"发送失败保留草稿"用例）、DATA（点转义还原 + 原文捕获）、RSET/NOOP/
VRFY/QUIT。不提供 STARTTLS。

典型用法::

    from tests.mail_support import LocalSmtpServer, SMTP_ACCOUNTS

    with LocalSmtpServer(accounts=SMTP_ACCOUNTS) as smtp:
        import smtplib
        client = smtplib.SMTP(smtp.host, smtp.port)
        client.login("jobseeker@qq.example.test", "test-auth-code-qq")
        client.sendmail("jobseeker@qq.example.test", ["hr@acme.example.test"], raw)
        captured = smtp.wait_for_message()
        assert captured.subject == "..."
"""

from __future__ import annotations

import base64
import datetime as dt
import email
import email.policy
import socket
import threading
import uuid
from dataclasses import dataclass, field

CRLF = b"\r\n"
_MAX_LINE = 64 * 1024


@dataclass
class CapturedMessage:
    """一封被捕获的投递：信封 + 原始字节 + 解析后的消息对象。"""

    envelope_from: str
    rcpt_tos: tuple[str, ...]
    raw: bytes
    auth_user: str = ""
    received_at: dt.datetime = field(default_factory=lambda: dt.datetime.now(dt.UTC))
    queue_id: str = ""

    @property
    def message(self) -> email.message.EmailMessage:
        return email.message_from_bytes(self.raw, policy=email.policy.default)

    def header(self, name: str) -> str:
        value = self.message.get(name)
        return str(value) if value is not None else ""

    @property
    def subject(self) -> str:
        return self.header("Subject")

    @property
    def message_id(self) -> str:
        return self.header("Message-ID") or self.header("Message-Id")

    @property
    def in_reply_to(self) -> str:
        return self.header("In-Reply-To")

    @property
    def references(self) -> tuple[str, ...]:
        return tuple(self.header("References").split())

    def body_text(self) -> str:
        message = self.message
        part = message.get_body(preferencelist=("plain",))
        return part.get_content() if part is not None else ""

    def body_html(self) -> str:
        message = self.message
        part = message.get_body(preferencelist=("html",))
        return part.get_content() if part is not None else ""

    def attachments(self) -> list[tuple[str, str, bytes]]:
        """返回 [(filename, content_type, decoded_bytes), ...]。"""
        result: list[tuple[str, str, bytes]] = []
        for part in self.message.walk():
            if part.is_multipart():
                continue
            filename = part.get_filename()
            if not filename:
                continue
            payload = part.get_payload(decode=True)
            result.append((str(filename), part.get_content_type(), payload or b""))
        return result

    def recipients(self) -> tuple[str, ...]:
        """To + Cc + Bcc 头部里的地址（与信封收件人互补）。"""
        message = self.message
        addresses: list[str] = []
        for name in ("To", "Cc", "Bcc"):
            for address in message.get_all(name, []) or []:
                text = str(address)
                addresses.extend(piece.strip() for piece in text.split(",") if piece.strip())
        return tuple(addresses)


@dataclass
class SmtpAccount:
    address: str
    password: str | None = None


class LocalSmtpServer:
    """本地线程化 SMTP 测试服务（捕获所有投递）。"""

    def __init__(
        self,
        *,
        host: str = "127.0.0.1",
        port: int = 0,
        accounts: list[SmtpAccount] | None = None,
        require_auth: bool = False,
        size_limit: int = 40 * 1024 * 1024,
    ) -> None:
        self.host = host
        self._requested_port = port
        self.port = 0
        self.accounts: dict[str, SmtpAccount] = {}
        self.require_auth = require_auth
        self.size_limit = size_limit
        self.messages: list[CapturedMessage] = []
        self.reject_recipients: set[str] = set()
        self.reject_senders: set[str] = set()
        self.command_log: list[str] = []
        self._fail_data_times = 0
        self._condition = threading.Condition()
        self._sessions: set[_SmtpSession] = set()
        self._sessions_lock = threading.Lock()
        self._stop_event = threading.Event()
        self._socket: socket.socket | None = None
        self._accept_thread: threading.Thread | None = None
        for account in accounts or []:
            self.add_account(account)

    # -- 生命周期 -------------------------------------------------------
    @property
    def address(self) -> tuple[str, int]:
        return self.host, self.port

    def start(self) -> LocalSmtpServer:
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind((self.host, self._requested_port))
        sock.listen(32)
        self.host, self.port = sock.getsockname()[:2]
        self._socket = sock
        self._stop_event.clear()
        self._accept_thread = threading.Thread(
            target=self._accept_loop, name="smtp-accept", daemon=True
        )
        self._accept_thread.start()
        return self

    def stop(self) -> None:
        self._stop_event.set()
        if self._socket is not None:
            with _suppress_oserror():
                self._socket.close()
        with self._sessions_lock:
            sessions = list(self._sessions)
        for session in sessions:
            session.close()
        if self._accept_thread is not None:
            self._accept_thread.join(timeout=5)
        self._accept_thread = None
        self._socket = None

    def __enter__(self) -> LocalSmtpServer:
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
            if self._stop_event.is_set():
                with _suppress_oserror():
                    conn.close()
                continue
            session = _SmtpSession(self, conn, addr)
            with self._sessions_lock:
                self._sessions.add(session)
            session.start()

    # -- 测试端 API -----------------------------------------------------
    def add_account(self, account: SmtpAccount) -> SmtpAccount:
        self.accounts[account.address.lower()] = account
        return account

    def clear(self) -> None:
        with self._condition:
            self.messages.clear()

    def wait_for_message(self, timeout: float = 5.0, minimum: int = 1) -> CapturedMessage:
        """等到至少 minimum 封被捕获，返回第 minimum 封（0 基是 minimum-1）。"""
        deadline = dt.datetime.now(dt.UTC).timestamp() + timeout
        with self._condition:
            while len(self.messages) < minimum:
                remaining = deadline - dt.datetime.now(dt.UTC).timestamp()
                if remaining <= 0:
                    raise TimeoutError(
                        f"expected {minimum} SMTP messages, got {len(self.messages)}"
                    )
                self._condition.wait(remaining)
            return self.messages[minimum - 1]

    def wait_for_messages(self, count: int, timeout: float = 5.0) -> list[CapturedMessage]:
        self.wait_for_message(timeout=timeout, minimum=count)
        with self._condition:
            return list(self.messages[:count])

    @property
    def raw_messages(self) -> list[bytes]:
        with self._condition:
            return [captured.raw for captured in self.messages]

    def reject_next_data(self, times: int = 1) -> None:
        """让接下来 times 次 DATA 返回 451（模拟发送阶段失败）。"""
        with self._condition:
            self._fail_data_times = times

    def consume_data_failure(self) -> bool:
        with self._condition:
            if self._fail_data_times <= 0:
                return False
            self._fail_data_times -= 1
            return True

    def record(self, captured: CapturedMessage) -> None:
        with self._condition:
            self.messages.append(captured)
            self._condition.notify_all()

    def log_command(self, text: str) -> None:
        self.command_log.append(text)
        if len(self.command_log) > 2000:
            del self.command_log[:1000]

    def disconnect_all(self) -> None:
        with self._sessions_lock:
            sessions = list(self._sessions)
        for session in sessions:
            session.close()


class _suppress_oserror:
    def __enter__(self) -> None:
        return None

    def __exit__(self, exc_type, exc, tb) -> bool:
        return exc_type is not None and issubclass(exc_type, OSError)


class _SmtpSession(threading.Thread):
    def __init__(self, server: LocalSmtpServer, conn: socket.socket, addr: tuple[str, int]) -> None:
        super().__init__(name=f"smtp-session-{addr[1]}", daemon=True)
        self.server = server
        self.conn = conn
        self.rfile = conn.makefile("rb")
        self.wfile = conn.makefile("wb")
        self.authenticated = not server.accounts
        self.auth_user = ""
        self._closed = threading.Event()
        self._envelope_from = ""
        self._rcpt_tos: list[str] = []

    def close(self) -> None:
        if self._closed.is_set():
            return
        self._closed.set()
        with _suppress_oserror():
            self.conn.shutdown(socket.SHUT_RDWR)
        with _suppress_oserror():
            self.conn.close()

    def _reply(self, text: str) -> None:
        try:
            self.wfile.write(text.encode("utf-8") + CRLF)
            self.wfile.flush()
        except (OSError, ValueError):
            self._closed.set()

    def _readline(self) -> str | None:
        try:
            line = self.rfile.readline(_MAX_LINE)
        except (OSError, ValueError):
            return None
        if not line:
            return None
        return line.decode("utf-8", "replace").rstrip("\r\n")

    def run(self) -> None:
        try:
            self._reply("220 localhost ResumeForge test SMTP ready")
            while not self._closed.is_set():
                line = self._readline()
                if line is None:
                    break
                self._handle_line(line)
        finally:
            self.close()
            with self.server._sessions_lock:
                self.server._sessions.discard(self)

    # -- 命令 -----------------------------------------------------------
    def _handle_line(self, line: str) -> None:
        # 注意：**不能**把这个方法命名成 `_handle`。Python 3.13 起
        # `threading.Thread` 自己会用 `_handle` 保存 `_thread._ThreadHandle`，
        # `Thread.start()` 之后它会把同名方法覆盖掉，`run()` 里再调用就变成
        # "TypeError: '_thread._ThreadHandle' object is not callable"。
        command, _, argument = line.partition(" ")
        command = command.upper()
        self.server.log_command(command + (" " + argument if argument else ""))
        if command in ("EHLO", "HELO"):
            self._reply("250-localhost")
            self._reply("250-SIZE " + str(self.server.size_limit))
            self._reply("250-8BITMIME")
            self._reply("250-AUTH PLAIN LOGIN")
            self._reply("250 HELP")
        elif command == "AUTH":
            self._handle_auth(argument)
        elif command == "MAIL":
            self._handle_mail(argument)
        elif command == "RCPT":
            self._handle_rcpt(argument)
        elif command == "DATA":
            self._handle_data()
        elif command == "RSET":
            self._reset_transaction()
            self._reply("250 2.0.0 Ok")
        elif command == "NOOP":
            self._reply("250 2.0.0 Ok")
        elif command == "VRFY":
            self._reply("252 2.5.2 Cannot verify user")
        elif command == "QUIT":
            self._reply("221 2.0.0 Bye")
            self.close()
        else:
            self._reply("502 5.5.2 Command not implemented")

    def _handle_auth(self, argument: str) -> None:
        mechanism, _, initial = argument.partition(" ")
        mechanism = mechanism.upper()
        if mechanism == "PLAIN":
            payload = initial.strip() or self._continuation("")
            if payload is None:
                return
            try:
                decoded = base64.b64decode(payload)
            except ValueError:
                self._reply("501 5.5.2 Cannot decode response")
                return
            pieces = decoded.split(b"\x00")
            user = pieces[1].decode("utf-8", "replace") if len(pieces) >= 2 else ""
            password = pieces[2].decode("utf-8", "replace") if len(pieces) >= 3 else ""
            self._finish_auth(user, password)
        elif mechanism == "LOGIN":
            user = self._decode_or_continuation(initial, "VXNlcm5hbWU6")
            if user is None:
                return
            password = self._decode_or_continuation("", "UGFzc3dvcmQ6")
            if password is None:
                return
            self._finish_auth(user, password)
        else:
            self._reply("504 5.5.4 Authentication mechanism not supported")

    def _decode_or_continuation(self, initial: str, prompt_b64: str) -> str | None:
        payload = initial.strip()
        if not payload:
            payload = self._continuation(prompt_b64)
        if payload is None:
            return None
        try:
            return base64.b64decode(payload).decode("utf-8", "replace")
        except ValueError:
            self._reply("501 5.5.2 Cannot decode response")
            return None

    def _continuation(self, prompt_b64: str) -> str | None:
        self._reply("334 " + prompt_b64)
        line = self._readline()
        if line is None:
            return None
        if line == "*":
            self._reply("501 5.7.0 Authentication cancelled")
            return None
        return line.strip()

    def _finish_auth(self, user: str, password: str) -> None:
        account = self.server.accounts.get(user.lower())
        if account is not None:
            if account.password is not None and account.password != password:
                self._reply("535 5.7.8 Authentication credentials invalid")
                return
        elif self.server.accounts or self.server.require_auth:
            self._reply("535 5.7.8 Authentication credentials invalid")
            return
        self.authenticated = True
        self.auth_user = user
        self._reply("235 2.7.0 Authentication successful")

    def _handle_mail(self, argument: str) -> None:
        if not self.authenticated and self.server.require_auth:
            self._reply("530 5.7.0 Authentication required")
            return
        sender = _extract_address(argument)
        if sender.lower() in {address.lower() for address in self.server.reject_senders}:
            self._reply("550 5.1.8 Sender address rejected")
            return
        self._envelope_from = sender
        self._rcpt_tos = []
        self._reply("250 2.1.0 Ok")

    def _handle_rcpt(self, argument: str) -> None:
        recipient = _extract_address(argument)
        if recipient.lower() in {address.lower() for address in self.server.reject_recipients}:
            self._reply("550 5.1.1 Recipient address rejected")
            return
        self._rcpt_tos.append(recipient)
        self._reply("250 2.1.5 Ok")

    def _handle_data(self) -> None:
        if not self._rcpt_tos:
            self._reply("503 5.5.1 Need RCPT command")
            return
        if self.server.consume_data_failure():
            self._reply("451 4.3.0 Temporary failure, try again later")
            return
        self._reply("354 End data with <CR><LF>.<CR><LF>")
        chunks: list[bytes] = []
        while True:
            try:
                raw_line = self.rfile.readline(_MAX_LINE)
            except (OSError, ValueError):
                return
            if not raw_line:
                return
            if raw_line in (b".\r\n", b".\n"):
                break
            if raw_line.startswith(b".."):
                raw_line = raw_line[1:]
            chunks.append(raw_line if raw_line.endswith(b"\n") else raw_line + CRLF)
        captured = CapturedMessage(
            envelope_from=self._envelope_from,
            rcpt_tos=tuple(self._rcpt_tos),
            raw=b"".join(chunks),
            auth_user=self.auth_user,
            queue_id=uuid.uuid4().hex[:12],
        )
        self.server.record(captured)
        self._reset_transaction()
        self._reply(f"250 2.0.0 Ok: queued as {captured.queue_id}")

    def _reset_transaction(self) -> None:
        self._envelope_from = ""
        self._rcpt_tos = []


def _extract_address(argument: str) -> str:
    match_start = argument.find("<")
    match_end = argument.find(">", match_start + 1)
    if match_start >= 0 and match_end > match_start:
        return argument[match_start + 1 : match_end].strip()
    return argument.split(" ", 1)[0].strip()
