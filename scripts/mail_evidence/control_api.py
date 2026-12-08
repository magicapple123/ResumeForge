# SPDX-License-Identifier: Apache-2.0
"""邮件中心 E2E 控制面：给 Playwright 一个操作"外部世界"的本机 HTTP 小服务。

E2E 用例必须能模拟"用户在另一个邮件客户端里改状态"（已读/星标/删除/改 UIDVALIDITY）、
读取本地 IMAP/SMTP 捕获、读 SQLite 断言、重启后端验证持久化。这些都发生在
Python 测试服务进程里，浏览器拿不到；本控制面把它们暴露成回环 HTTP 接口，
只监听 127.0.0.1，所有请求必须带 state 文件里的随机令牌。

路由（POST 一律 JSON；GET 用 query 参数）：
  GET  /health
  GET  /state
  GET  /remote/messages?account=&folder=
  POST /remote/flags           {account, folder, uid, add:[], remove:[]}
  POST /remote/delete          {account, folder, uid}
  POST /remote/append          {account, folder, ...build_email 参数}
  POST /remote/uidvalidity     {account, folder}
  POST /remote/bulk            {account, count}
  POST /remote/inject          {command, times}
  POST /remote/reject-connections {value}
  POST /remote/reset           {}
  GET  /smtp/messages
  POST /smtp/clear             {}
  POST /smtp/reject-recipient  {address}
  POST /smtp/reject-next-data  {times}
  POST /db/query               {sql}
  POST /backend/restart        {}
  GET  /evidence/state
"""

from __future__ import annotations

import json
import secrets
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

_MAX_BODY = 8 * 1024 * 1024


class ControlServer:
    """回环控制面：harness 需实现 handlers 里用到的远端/DB/后端方法。"""

    def __init__(self, harness, *, host: str = "127.0.0.1", token: str = "") -> None:
        self.harness = harness
        self.token = token or secrets.token_urlsafe(24)
        self._server = ThreadingHTTPServer((host, 0), self._build_handler())
        self._server.daemon_threads = True
        self.host, self.port = self._server.server_address[:2]
        self._thread: threading.Thread | None = None

    @property
    def url(self) -> str:
        return f"http://{self.host}:{self.port}"

    def start(self) -> ControlServer:
        self._thread = threading.Thread(
            target=self._server.serve_forever, name="mail-e2e-control", daemon=True
        )
        self._thread.start()
        return self

    def stop(self) -> None:
        self._server.shutdown()
        self._server.server_close()
        if self._thread is not None:
            self._thread.join(timeout=5)
            self._thread = None

    def _build_handler(self):
        harness = self.harness
        token = self.token

        class Handler(BaseHTTPRequestHandler):
            server_version = "MailE2EControl/1.0"
            protocol_version = "HTTP/1.1"

            def log_message(self, *args) -> None:
                return

            def handle_one_request(self) -> None:
                # 浏览器/Playwright 关闭 keep-alive 连接时不要打印整段 traceback。
                try:
                    super().handle_one_request()
                except (ConnectionResetError, ConnectionAbortedError, OSError):
                    self.close_connection = True

            def _authorized(self) -> bool:
                return self.headers.get("X-Mail-E2E-Token", "") == token

            def _send_json(self, payload, status: int = 200) -> None:
                body = json.dumps(payload, ensure_ascii=False, default=str).encode("utf-8")
                self.send_response(status)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def _read_json(self) -> dict:
                length = min(int(self.headers.get("Content-Length") or 0), _MAX_BODY)
                if length <= 0:
                    return {}
                raw = self.rfile.read(length)
                try:
                    payload = json.loads(raw.decode("utf-8"))
                except (UnicodeDecodeError, json.JSONDecodeError):
                    return {"_invalid_json": True}
                return payload if isinstance(payload, dict) else {"value": payload}

            def do_GET(self) -> None:
                if not self._authorized():
                    self._send_json({"error": "unauthorized"}, 401)
                    return
                parsed = urlparse(self.path)
                query = {key: values[0] for key, values in parse_qs(parsed.query).items()}
                try:
                    self._send_json(self._dispatch_get(parsed.path, query))
                except Exception as exc:  # noqa: BLE001 - 控制面失败要回 JSON 而不是断连
                    self._send_json({"error": f"{type(exc).__name__}: {exc}"}, 500)

            def do_POST(self) -> None:
                if not self._authorized():
                    self._send_json({"error": "unauthorized"}, 401)
                    return
                parsed = urlparse(self.path)
                payload = self._read_json()
                try:
                    self._send_json(self._dispatch_post(parsed.path, payload))
                except Exception as exc:  # noqa: BLE001
                    self._send_json({"error": f"{type(exc).__name__}: {exc}"}, 500)

            def _dispatch_get(self, path: str, query: dict):
                if path == "/health":
                    return {"ok": True}
                if path == "/state":
                    return harness.public_state()
                if path == "/remote/messages":
                    return {
                        "messages": harness.remote_messages(
                            query.get("account", ""), query.get("folder", "INBOX")
                        )
                    }
                if path == "/smtp/messages":
                    return {"messages": harness.smtp_messages()}
                if path == "/evidence/state":
                    return harness.public_state()
                return {"error": f"unknown GET path: {path}"}

            def _dispatch_post(self, path: str, payload: dict):
                if path == "/remote/flags":
                    return harness.remote_set_flags(payload)
                if path == "/remote/delete":
                    return harness.remote_delete(payload)
                if path == "/remote/append":
                    return harness.remote_append(payload)
                if path == "/remote/uidvalidity":
                    return harness.remote_uidvalidity(payload)
                if path == "/remote/bulk":
                    return harness.remote_bulk(payload)
                if path == "/remote/inject":
                    return harness.remote_inject(payload)
                if path == "/remote/reject-connections":
                    return harness.remote_reject_connections(payload)
                if path == "/remote/reset":
                    return harness.remote_reset()
                if path == "/smtp/clear":
                    harness.smtp.clear()
                    return {"ok": True}
                if path == "/smtp/reject-recipient":
                    return harness.smtp_reject_recipient(payload)
                if path == "/smtp/reject-next-data":
                    harness.smtp.reject_next_data(int(payload.get("times", 1)))
                    return {"ok": True}
                if path == "/db/query":
                    return harness.db_query(str(payload.get("sql", "")))
                if path == "/backend/restart":
                    return harness.restart_backend()
                return {"error": f"unknown POST path: {path}"}

        return Handler
