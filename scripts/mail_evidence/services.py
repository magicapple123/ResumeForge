# SPDX-License-Identifier: Apache-2.0
"""邮件中心 E2E 环境编排：隔离 SQLite 数据集 + 真实 FastAPI + 真实 Vite + 本地 IMAP/SMTP。

一条命令起齐"真实运行的应用"：
- 临时目录里放隔离数据（RF_DATA_DIR / DATABASE_URL 都指向临时目录，绝不碰用户数据）；
- 进程内启动 backend/tests/mail_support 的真实 IMAP/SMTP 测试服务（随机端口）；
- 子进程启动 backend/.venv 的 uvicorn（随机端口，启动时自动跑迁移）；
- 子进程启动 frontend 的真实 Vite dev server（随机端口，VITE_BACKEND_URL 指到后端）；
- 进程内启动回环控制面（control_api.py），给 Playwright 提供改远端状态 / 读 SQLite /
  重启后端的接口；
- 把端口、令牌、种子数据、数据库路径写成 state JSON，Playwright 用例读它。

用法见 scripts/mail_evidence/README.md 与 start_services.py 的 argparse。
"""

from __future__ import annotations

import base64
import contextlib
import datetime as dt
import json
import os
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = REPO_ROOT / "backend"
FRONTEND_DIR = REPO_ROOT / "frontend"
EVIDENCE_DIR = REPO_ROOT / "邮件中心验证证据"
SCREENSHOTS_DIR = EVIDENCE_DIR / "screenshots"
LOGS_DIR = EVIDENCE_DIR / "logs"
CONTROL_HEADER = "X-Mail-E2E-Token"

#: 只读断言连接的 authorizer 白名单：只看、只读、只调用函数（以及 PRAGMA/递归 CTE）。
#: 写、DDL、ATTACH、事务控制等 opcode 一律 DENY —— 前缀校验之外的第二道闸。
_ALLOWED_SQLITE_ACTIONS: frozenset[int] = frozenset(
    action
    for action in (
        sqlite3.SQLITE_SELECT,
        sqlite3.SQLITE_READ,
        sqlite3.SQLITE_FUNCTION,
        sqlite3.SQLITE_PRAGMA,
        getattr(sqlite3, "SQLITE_RECURSIVE", None),
        getattr(sqlite3, "SQLITE_TRANSACTION", None),
    )
    if action is not None
)


def _readonly_authorizer(action: int, arg1, arg2, dbname, trigger) -> int:
    """`sqlite3.Connection.set_authorizer` 回调：不在白名单的 opcode 直接 DENY。"""
    del arg1, arg2, dbname, trigger
    return sqlite3.SQLITE_OK if action in _ALLOWED_SQLITE_ACTIONS else sqlite3.SQLITE_DENY


def venv_python() -> Path:
    if os.name == "nt":
        candidate = BACKEND_DIR / ".venv" / "Scripts" / "python.exe"
    else:
        candidate = BACKEND_DIR / ".venv" / "bin" / "python"
    if not candidate.exists():
        raise RuntimeError(f"找不到后端 venv 解释器：{candidate}")
    return candidate


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def _tail_file(path: Path | None, lines: int = 40) -> str:
    if path is None:
        return ""
    try:
        return "\n".join(path.read_text(encoding="utf-8", errors="replace").splitlines()[-lines:])
    except OSError:
        return ""


def wait_http(
    url: str,
    *,
    timeout: float = 120.0,
    interval: float = 0.5,
    validate=None,
    process: ManagedProcess | None = None,
    log_path: Path | None = None,
) -> str:
    """轮询 URL 直到拿到 200；validate(body)->None 抛异常表示还没就绪。

    传入 process 时同时监控进程存活：子进程提前退出立刻失败并回传日志尾部，
    而不是干等满整个超时（否则 Vite 启动失败会表现为"卡住"）。
    """
    deadline = time.monotonic() + timeout
    last_error = "not started"
    while time.monotonic() < deadline:
        if process is not None and not process.alive:
            raise RuntimeError(
                f"{process.name} 进程提前退出（exit={process.proc.returncode if process.proc else '?'}）；"
                f"日志尾部：\n{_tail_file(log_path or process.log_path)}"
            )
        try:
            with urllib.request.urlopen(url, timeout=5) as response:
                body = response.read().decode("utf-8", "replace")
            if response.status == 200:
                if validate is None:
                    return body
                try:
                    validate(body)
                except Exception as exc:  # noqa: BLE001 - 还没就绪，继续等
                    last_error = str(exc)
                else:
                    return body
            else:
                last_error = f"HTTP {response.status}"
        except (urllib.error.URLError, OSError, TimeoutError) as exc:
            last_error = str(exc)
        time.sleep(interval)
    raise TimeoutError(f"等待 {url} 就绪超时（最后错误：{last_error}）")


def pnpm_command() -> list[str]:
    """返回可直接 Popen 的 pnpm 前缀命令（Windows 上经 cmd.exe 包 .cmd）。"""
    override = os.environ.get("MAIL_E2E_PNPM", "").strip()
    if override:
        base = [override]
    else:
        exe = shutil.which("pnpm.cmd") or shutil.which("pnpm.exe") or shutil.which("pnpm")
        if not exe:
            raise RuntimeError("找不到 pnpm；可用环境变量 MAIL_E2E_PNPM 指定路径")
        base = [exe]
    if os.name == "nt" and base[0].lower().endswith((".cmd", ".bat")):
        return [os.environ.get("COMSPEC", "cmd.exe"), "/c", *base]
    return base


class ManagedProcess:
    """带日志文件句柄的子进程包装；stop 先 terminate 再 kill。"""

    def __init__(
        self, name: str, cmd: list[str], *, cwd: Path, env: dict[str, str], log_path: Path
    ) -> None:
        self.name = name
        self.cmd = cmd
        self.cwd = cwd
        self.env = env
        self.log_path = log_path
        self.proc: subprocess.Popen | None = None
        self._stdout = None
        self._stderr = None
        self.restarts = 0

    @property
    def pid(self) -> int | None:
        return self.proc.pid if self.proc is not None and self.proc.poll() is None else None

    @property
    def alive(self) -> bool:
        return self.proc is not None and self.proc.poll() is None

    def start(self) -> None:
        log_path = self.log_path
        log_path.parent.mkdir(parents=True, exist_ok=True)
        self._stdout = open(log_path, "ab", buffering=0)  # noqa: SIM115 - 子进程生命周期内保持打开
        self._stderr = open(log_path, "ab", buffering=0)  # noqa: SIM115
        self.proc = subprocess.Popen(
            self.cmd,
            cwd=str(self.cwd),
            env=self.env,
            stdout=self._stdout,
            stderr=self._stderr,
            stdin=subprocess.DEVNULL,
            creationflags=0,
        )

    def stop(self, *, timeout: float = 15.0) -> None:
        proc = self.proc
        self.proc = None
        if proc is not None and proc.poll() is None:
            if os.name == "nt":
                # Windows 上 Popen.terminate() 只杀直接子进程（cmd.exe），Vite/uvicorn
                # 的子进程会变成孤儿并占着端口（Vite 8 还有 command-lock 会让下一轮
                # 起不来）。必须按进程树杀。
                with _suppress(OSError):
                    subprocess.run(
                        ["taskkill", "/PID", str(proc.pid), "/T", "/F"],
                        capture_output=True,
                        timeout=15,
                    )
            else:
                proc.terminate()
            try:
                proc.wait(timeout=timeout)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait(timeout=10)
        for handle in (self._stdout, self._stderr):
            with contextlib.suppress(AttributeError, OSError):
                handle.close()
        self._stdout = self._stderr = None

    def restart(self) -> None:
        self.stop()
        self.restarts += 1
        self.start()


class MailEvidenceHarness:
    """编排全部服务；同一时刻只有一个实例（端口随机、目录隔离）。"""

    def __init__(
        self,
        *,
        root: Path | None = None,
        use_frontend: bool = True,
        keep_temp: bool = False,
        verbose: bool = True,
    ) -> None:
        self.root = Path(root) if root else Path(tempfile.mkdtemp(prefix="resumeforge_mail_e2e_"))
        self.use_frontend = use_frontend
        self.keep_temp = keep_temp
        self.verbose = verbose
        self.data_dir = self.root / "data"
        self._mail = None
        self._control = None
        self.backend: ManagedProcess | None = None
        self.frontend: ManagedProcess | None = None
        self.backend_port = 0
        self.frontend_port = 0
        self.imap = None
        self.smtp = None
        self.control = None
        self.accounts = {}
        self.seed_summary: dict = {}
        self._lock = threading.RLock()
        self._started_at = dt.datetime.now(dt.UTC).isoformat()

    # -- 生命周期 -------------------------------------------------------
    def start(self) -> dict:
        self._prepare_dirs()
        self._start_mail_servers()
        self._start_control()
        self._start_backend()
        if self.use_frontend:
            self._start_frontend()
        self._write_state()
        self._log("环境就绪：" + json.dumps(self.summary(), ensure_ascii=False))
        return self.public_state()

    def stop(self) -> None:
        if self.frontend is not None:
            self.frontend.stop()
            self.frontend = None
        if self.backend is not None:
            self.backend.stop()
            self.backend = None
        if self.control is not None:
            self.control.stop()
            self.control = None
        for server in (self.smtp, self.imap):
            if server is not None:
                with _suppress(Exception):
                    server.stop()
        self.smtp = None
        self.imap = None
        if not self.keep_temp:
            self._cleanup_temp()

    def __enter__(self) -> MailEvidenceHarness:
        self.start()
        return self

    def __exit__(self, *exc_info: object) -> None:
        self.stop()

    def _prepare_dirs(self) -> None:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        LOGS_DIR.mkdir(parents=True, exist_ok=True)
        SCREENSHOTS_DIR.mkdir(parents=True, exist_ok=True)

    def _cleanup_temp(self) -> None:
        shutil.rmtree(self.root, ignore_errors=True)

    def _log(self, message: str) -> None:
        stamp = dt.datetime.now().strftime("%H:%M:%S")
        line = f"[mail-e2e {stamp}] {message}"
        print(line, flush=True)
        try:
            with open(LOGS_DIR / "services.log", "a", encoding="utf-8") as handle:
                handle.write(line + "\n")
        except OSError:
            pass

    # -- 本地邮件服务 ---------------------------------------------------
    def _start_mail_servers(self) -> None:
        backend_path = str(BACKEND_DIR)
        if backend_path not in sys.path:
            sys.path.insert(0, backend_path)
        from tests.mail_support import (  # noqa: PLC0415 - 延迟导入，先加 sys.path
            CAREER,
            DEFAULT_ACCOUNTS,
            JOBSEEKER,
            SMTP_ACCOUNTS,
            LocalImapServer,
            LocalSmtpServer,
            register_imap_accounts,
            seed_second_account,
            seed_standard,
        )

        self._mail_support = {
            "CAREER": CAREER,
            "JOBSEEKER": JOBSEEKER,
            "DEFAULT_ACCOUNTS": DEFAULT_ACCOUNTS,
            "seed_second_account": seed_second_account,
            "seed_standard": seed_standard,
        }
        self.accounts = {"jobseeker": JOBSEEKER, "career": CAREER}
        self.imap = LocalImapServer().start()
        register_imap_accounts(self.imap)
        self.smtp = LocalSmtpServer(accounts=SMTP_ACCOUNTS).start()
        self._reseed()
        self._log(
            f"IMAP {self.imap.host}:{self.imap.port} / SMTP {self.smtp.host}:{self.smtp.port}"
        )

    def _reseed(self) -> None:
        assert self.imap is not None
        now = dt.datetime.now(dt.UTC).replace(microsecond=0)
        jobseeker = self._mail_support["JOBSEEKER"]
        career = self._mail_support["CAREER"]
        first = self._mail_support["seed_standard"](self.imap, jobseeker, now=now)
        second = self._mail_support["seed_second_account"](self.imap, career, now=now)
        self.seed_summary = {
            "now": now.isoformat(),
            "jobseeker": {
                "inbox": first.count("INBOX"),
                "sent": first.count("Sent"),
                "drafts": first.count("Drafts"),
                "archive": first.count("Archive"),
                "uids": first.folder_uids,
                "message_ids": first.message_ids,
            },
            "career": {
                "inbox": second.count("INBOX"),
                "sent": second.count("Sent"),
                "uids": second.folder_uids,
                "message_ids": second.message_ids,
            },
        }

    def _account(self, value: str):
        key = (value or "").strip().lower()
        if key in self.accounts:
            return self.accounts[key]
        for account in self.accounts.values():
            if account.address.lower() == key:
                return account
        raise KeyError(f"unknown test account: {value!r}")

    def _start_control(self) -> None:
        from .control_api import ControlServer  # noqa: PLC0415

        self.control = ControlServer(self).start()

    # -- 后端 / 前端进程 ------------------------------------------------
    def backend_env(self) -> dict[str, str]:
        db_path = (self.data_dir / "resume_forge.db").as_posix()
        env = os.environ.copy()
        env.update(
            {
                "DATABASE_URL": f"sqlite:///{db_path}",
                "RF_DATA_DIR": str(self.data_dir),
                "LOG_FILE_ENABLED": "false",
                "AUTO_BACKUP_ENABLED": "false",
                "PYTHONUTF8": "1",
                "PYTHONIOENCODING": "utf-8",
            }
        )
        env.pop("DEEPSEEK_API_KEY", None)
        return env

    def _start_backend(self) -> None:
        self.backend_port = self.backend_port or free_port()
        cmd = [
            str(venv_python()),
            "-m",
            "uvicorn",
            "app.main:app",
            "--host",
            "127.0.0.1",
            "--port",
            str(self.backend_port),
            "--log-level",
            "info",
        ]
        self.backend = ManagedProcess(
            "backend",
            cmd,
            cwd=BACKEND_DIR,
            env=self.backend_env(),
            log_path=LOGS_DIR / "backend.log",
        )
        self.backend.start()
        wait_http(
            f"{self.backend_url}/api/health",
            timeout=180,
            validate=_health_validator,
            process=self.backend,
        )
        self._log(f"后端就绪 {self.backend_url}")

    def _start_frontend(self) -> None:
        self.frontend_port = self.frontend_port or free_port()
        env = os.environ.copy()
        env.update(
            {
                "VITE_BACKEND_URL": self.backend_url,
                "BROWSER": "none",
                "CI": "1",
                "NODE_ENV": "development",
            }
        )
        cmd = pnpm_command() + [
            "dev",
            "--port",
            str(self.frontend_port),
            "--strictPort",
            "--host",
            "127.0.0.1",
        ]
        self.frontend = ManagedProcess(
            "frontend",
            cmd,
            cwd=FRONTEND_DIR,
            env=env,
            log_path=LOGS_DIR / "frontend.log",
        )
        self.frontend.start()
        wait_http(f"{self.frontend_url}/", timeout=240, process=self.frontend)
        wait_http(
            f"{self.frontend_url}/api/health",
            timeout=120,
            validate=_health_validator,
            process=self.frontend,
        )
        self._log(f"前端（真实 Vite）就绪 {self.frontend_url}")

    # -- URL / state ----------------------------------------------------
    @property
    def backend_url(self) -> str:
        return f"http://127.0.0.1:{self.backend_port}"

    @property
    def frontend_url(self) -> str:
        return f"http://127.0.0.1:{self.frontend_port}"

    @property
    def control_url(self) -> str:
        return self.control.url if self.control is not None else ""

    @property
    def control_token(self) -> str:
        return self.control.token if self.control is not None else ""

    @property
    def state_path(self) -> Path:
        return self.root / "state.json"

    def summary(self) -> dict:
        return {
            "frontend_url": self.frontend_url if self.use_frontend else "",
            "backend_url": self.backend_url,
            "control_url": self.control_url,
            "imap": f"{self.imap.host}:{self.imap.port}" if self.imap else "",
            "smtp": f"{self.smtp.host}:{self.smtp.port}" if self.smtp else "",
        }

    def public_state(self) -> dict:
        accounts = [
            {
                "key": key,
                "address": account.address,
                "display_name": account.display_name,
                "password": account.password,
                "oauth_token": account.oauth_token,
                "imap_credentials": list(account.imap_credentials),
            }
            for key, account in self.accounts.items()
        ]
        return {
            "started_at": self._started_at,
            "root": str(self.root),
            "backend_url": self.backend_url,
            "frontend_url": self.frontend_url if self.use_frontend else "",
            "control_url": self.control_url,
            "control_token": self.control_token,
            "imap": {"host": self.imap.host, "port": self.imap.port} if self.imap else None,
            "smtp": {"host": self.smtp.host, "port": self.smtp.port} if self.smtp else None,
            "accounts": accounts,
            "db_path": str(self.data_dir / "resume_forge.db"),
            "data_dir": str(self.data_dir),
            "evidence_dir": str(EVIDENCE_DIR),
            "screenshots_dir": str(SCREENSHOTS_DIR),
            "logs_dir": str(LOGS_DIR),
            "seed": self.seed_summary,
            "pids": {
                "backend": self.backend.pid if self.backend else None,
                "frontend": self.frontend.pid if self.frontend else None,
            },
        }

    def _write_state(self) -> None:
        state = self.public_state()
        payload = json.dumps(state, ensure_ascii=False, indent=2)
        self.state_path.write_text(payload + "\n", encoding="utf-8")
        (LOGS_DIR / "services_state.json").write_text(payload + "\n", encoding="utf-8")

    # -- 后端重启（M02 持久化验证） -------------------------------------
    def restart_backend(self) -> dict:
        with self._lock:
            if self.backend is None:
                raise RuntimeError("后端未启动")
            self._log("重启后端…")
            self.backend.restart()
            wait_http(f"{self.backend_url}/api/health", timeout=180, validate=_health_validator)
            self._write_state()
            self._log(f"后端已重启（第 {self.backend.restarts} 次）")
            return self.public_state()

    # -- 控制面调用的远端操作 -------------------------------------------
    def remote_messages(self, account: str, folder: str) -> list[dict]:
        assert self.imap is not None
        target = self._account(account)
        result = []
        for message in self.imap.messages(target.address, folder or "INBOX"):
            result.append(
                {
                    "uid": message.uid,
                    "flags": sorted(message.flags),
                    "internal_date": message.internal_date.isoformat(),
                    "size": len(message.raw),
                    "subject": _header_of(message.raw, "Subject"),
                    "message_id": _header_of(message.raw, "Message-ID"),
                }
            )
        return result

    def remote_set_flags(self, payload: dict) -> dict:
        assert self.imap is not None
        target = self._account(str(payload.get("account", "jobseeker")))
        flags = self.imap.set_flags(
            target.address,
            str(payload.get("folder", "INBOX")),
            int(payload["uid"]),
            add=tuple(payload.get("add", [])),
            remove=tuple(payload.get("remove", [])),
        )
        return {"uid": int(payload["uid"]), "flags": sorted(flags)}

    def remote_delete(self, payload: dict) -> dict:
        assert self.imap is not None
        target = self._account(str(payload.get("account", "jobseeker")))
        removed = self.imap.delete_message(
            target.address,
            str(payload.get("folder", "INBOX")),
            int(payload["uid"]),
        )
        return {"deleted": removed, "uid": int(payload["uid"])}

    def remote_append(self, payload: dict) -> dict:
        assert self.imap is not None
        from tests.mail_support import Attachment, build_email  # noqa: PLC0415

        target = self._account(str(payload.get("account", "jobseeker")))
        folder = str(payload.get("folder", "INBOX"))
        days_ago = float(payload.get("days_ago", 1))
        when = dt.datetime.now(dt.UTC) - dt.timedelta(days=days_ago)
        attachments = []
        for item in payload.get("attachments", []) or []:
            attachments.append(
                Attachment(
                    filename=str(item["filename"]),
                    content_type=str(item.get("content_type", "application/octet-stream")),
                    data=base64.b64decode(str(item.get("data_base64", ""))),
                )
            )
        to = payload.get("to") or [target.address]
        raw = build_email(
            from_address=str(payload.get("from_address", "hr@acme.example.test")),
            from_name=str(payload.get("from_name", "王敏")),
            to=list(to),
            cc=list(payload.get("cc") or []),
            subject=str(payload.get("subject", "E2E 新增邮件")),
            text=str(payload.get("text", "")),
            html=str(payload.get("html", "")),
            date=when,
            in_reply_to=str(payload.get("in_reply_to", "")),
            references=list(payload.get("references") or []),
            attachments=attachments,
        )
        flags = tuple(payload.get("flags", []))
        uid = self.imap.append(target.address, folder, raw, flags=flags, internal_date=when)
        return {"uid": uid, "folder": folder, "subject": payload.get("subject", "")}

    def remote_uidvalidity(self, payload: dict) -> dict:
        assert self.imap is not None
        target = self._account(str(payload.get("account", "jobseeker")))
        value = self.imap.bump_uidvalidity(
            target.address,
            str(payload.get("folder", "INBOX")),
            clear=bool(payload.get("clear", True)),
        )
        return {"uidvalidity": value}

    def remote_bulk(self, payload: dict) -> dict:
        assert self.imap is not None
        from tests.mail_support import seed_bulk  # noqa: PLC0415

        target = self._account(str(payload.get("account", "jobseeker")))
        uids = seed_bulk(self.imap, target.address, int(payload.get("count", 10)))
        return {"uids": uids}

    def remote_inject(self, payload: dict) -> dict:
        assert self.imap is not None
        self.imap.inject_disconnect(
            str(payload.get("command", "FETCH")), int(payload.get("times", 1))
        )
        return {"ok": True}

    def remote_reject_connections(self, payload: dict) -> dict:
        assert self.imap is not None
        self.imap.reject_connections = bool(payload.get("value", True))
        return {"reject_connections": self.imap.reject_connections}

    def remote_reset(self) -> dict:
        with self._lock:
            assert self.imap is not None
            from tests.mail_support import ImapAccount  # noqa: PLC0415

            for _key, account in self.accounts.items():
                self.imap.remove_account(account.address)
                self.imap.add_account(
                    ImapAccount(
                        address=account.address,
                        password=account.password,
                        oauth_token=account.oauth_token,
                        display_name=account.display_name,
                    )
                )
            if self.smtp is not None:
                self.smtp.clear()
            self._reseed()
            self._write_state()
            return {"seed": self.seed_summary}

    # -- SMTP 捕获 ------------------------------------------------------
    def smtp_messages(self) -> list[dict]:
        assert self.smtp is not None
        result = []
        for captured in self.smtp.messages:
            result.append(
                {
                    "envelope_from": captured.envelope_from,
                    "rcpt_tos": list(captured.rcpt_tos),
                    "auth_user": captured.auth_user,
                    "subject": captured.subject,
                    "message_id": captured.message_id,
                    "in_reply_to": captured.in_reply_to,
                    "references": list(captured.references),
                    "body_text": captured.body_text(),
                    "body_html": captured.body_html(),
                    "attachments": [
                        {
                            "filename": filename,
                            "content_type": content_type,
                            "size": len(data),
                            "data_base64": base64.b64encode(data).decode("ascii"),
                        }
                        for filename, content_type, data in captured.attachments()
                    ],
                    "raw_size": len(captured.raw),
                }
            )
        return result

    def smtp_reject_recipient(self, payload: dict) -> dict:
        assert self.smtp is not None
        address = str(payload.get("address", "")).strip().lower()
        if payload.get("clear"):
            self.smtp.reject_recipients.clear()
        elif address:
            self.smtp.reject_recipients.add(address)
        return {"reject_recipients": sorted(self.smtp.reject_recipients)}

    # -- SQLite 只读断言 ------------------------------------------------
    def db_query(self, sql: str) -> dict:
        """执行一条只读断言。

        这是**测试证据工具**：SQL 来自仓库里的 E2E 用例，不是终端用户输入。仍然按
        "最坏情况也是不可信输入"来防：连接是 `mode=ro`，语句只允许 SELECT/PRAGMA/WITH
        且必须单条；此外给连接装 authorizer，把 SELECT/READ/FUNCTION 之外的 opcode
        （写、DDL、ATTACH、事务控制）全部在数据库引擎层拒绝 —— 即使前缀校验被绕过，
        这条连接也写不了任何东西。
        """
        statement = (sql or "").strip()
        while statement.startswith("--"):
            statement = statement.split("\n", 1)[1].strip() if "\n" in statement else ""
        upper = statement.upper()
        if not (
            upper.startswith("SELECT") or upper.startswith("PRAGMA") or upper.startswith("WITH")
        ):
            raise ValueError("只允许 SELECT/PRAGMA/WITH 只读查询")
        if ";" in statement.rstrip(";"):
            raise ValueError("只允许单条语句")
        db_path = self.data_dir / "resume_forge.db"
        last_error: Exception | None = None
        for _ in range(10):
            try:
                connection = sqlite3.connect(
                    f"file:{db_path.as_posix()}?mode=ro", uri=True, timeout=5
                )
                connection.set_authorizer(_readonly_authorizer)
                try:
                    cursor = connection.execute(statement)
                    columns = [item[0] for item in cursor.description or []]
                    rows = [list(row) for row in cursor.fetchall()]
                finally:
                    connection.close()
                return {"columns": columns, "rows": rows, "count": len(rows)}
            except sqlite3.OperationalError as exc:
                last_error = exc
                time.sleep(0.3)
        raise RuntimeError(f"SQLite 只读查询失败：{last_error}")


class _suppress:
    """contextlib.suppress 的本地实现（避免与其他模块的导入顺序纠缠）。"""

    def __init__(self, *exceptions) -> None:
        self._exceptions = exceptions

    def __enter__(self) -> None:
        return None

    def __exit__(self, exc_type, exc, tb) -> bool:
        return exc_type is not None and issubclass(exc_type, self._exceptions)


def _health_validator(body: str) -> None:
    payload = json.loads(body)
    if payload.get("status") != "ok":
        raise ValueError(f"health not ok: {payload}")


def _header_of(raw: bytes, name: str) -> str:
    import email  # noqa: PLC0415
    import email.policy  # noqa: PLC0415

    message = email.message_from_bytes(raw, policy=email.policy.default)
    value = message.get(name)
    return str(value) if value is not None else ""
