# SPDX-License-Identifier: Apache-2.0
"""邮件中心 E2E 环境 CLI：起服务 / 跑 Playwright / 收尾。

用法（在仓库根目录执行）：

    # 起一套隔离的"真实应用"并保持运行（调试用；Ctrl+C 结束）
    backend/.venv/Scripts/python.exe scripts/mail_evidence/start_services.py start

    # 起环境 + 真实 Chromium 跑 E2E，结束自动收尾（CI/交付口径）
    backend/.venv/Scripts/python.exe scripts/mail_evidence/start_services.py e2e

    # 只跑某一组：--grep M01，或透传额外 playwright 参数在 "--" 之后
    ... e2e --grep "M03"

    # 收尾：按 state 文件杀掉残留的后端/前端进程
    ... start_services.py stop --state-file <root>/state.json

环境变量：
    MAIL_E2E_PNPM   覆盖 pnpm 可执行文件路径（默认从 PATH 找）
"""

from __future__ import annotations

import argparse
import json
import os
import signal
import subprocess
import sys
import time
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from scripts.mail_evidence.services import (  # noqa: E402
    EVIDENCE_DIR,
    FRONTEND_DIR,
    LOGS_DIR,
    SCREENSHOTS_DIR,
    MailEvidenceHarness,
    pnpm_command,
)


def _print_state(state: dict) -> None:
    summary = {
        "frontend_url": state.get("frontend_url"),
        "backend_url": state.get("backend_url"),
        "control_url": state.get("control_url"),
        "imap": state.get("imap"),
        "smtp": state.get("smtp"),
        "db_path": state.get("db_path"),
        "state_file": str(Path(state["root"]) / "state.json"),
    }
    print(json.dumps(summary, ensure_ascii=False, indent=2), flush=True)


def _cmd_start(args: argparse.Namespace) -> int:
    harness = MailEvidenceHarness(
        root=Path(args.root) if args.root else None,
        use_frontend=not args.no_frontend,
        keep_temp=True,
        verbose=True,
    )
    try:
        state = harness.start()
        _print_state(state)
        print("环境已启动；按 Ctrl+C 结束并收尾。", flush=True)
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        print("收到中断，开始收尾…", flush=True)
    finally:
        harness.stop()
    return 0


def _cmd_e2e(args: argparse.Namespace) -> int:
    harness = MailEvidenceHarness(
        root=Path(args.root) if args.root else None,
        use_frontend=True,
        keep_temp=args.keep,
        verbose=True,
    )
    try:
        state = harness.start()
        _print_state(state)
    except Exception:
        harness.stop()
        raise
    env = os.environ.copy()
    env.update(
        {
            "MAIL_E2E_STATE": str(harness.state_path),
            "MAIL_E2E_EVIDENCE_DIR": str(EVIDENCE_DIR),
            "MAIL_E2E_SCREENSHOTS_DIR": str(SCREENSHOTS_DIR),
            "MAIL_E2E_LOGS_DIR": str(LOGS_DIR),
        }
    )
    if args.grep:
        # 过滤条件走环境变量进 Playwright 配置，避免 cmd.exe 把 "|" 当管道符。
        env["MAIL_E2E_GREP"] = args.grep
    playwright_args = ["test", "-c", "playwright.mail.config.ts", "--reporter=list"]
    if args.headed:
        playwright_args.append("--headed")
    if args.project:
        playwright_args.extend(["--project", args.project])
    playwright_args.extend(args.extra)
    command = pnpm_command() + ["exec", "playwright", *playwright_args]
    print("运行：" + " ".join(command), flush=True)
    try:
        code = subprocess.call(command, cwd=str(FRONTEND_DIR), env=env)
    finally:
        harness.stop()
    print(f"Playwright 退出码 {code}", flush=True)
    return int(code)


def _cmd_stop(args: argparse.Namespace) -> int:
    state_file = Path(args.state_file)
    if not state_file.exists():
        print(f"state 文件不存在：{state_file}", flush=True)
        return 1
    state = json.loads(state_file.read_text(encoding="utf-8"))
    for name, pid in (state.get("pids") or {}).items():
        if not pid:
            continue
        try:
            os.kill(int(pid), getattr(signal, "SIGTERM", 15))
            print(f"已发送终止信号：{name} pid={pid}", flush=True)
        except OSError as exc:
            print(f"终止 {name} pid={pid} 失败：{exc}", flush=True)
    return 0


def _cmd_status(args: argparse.Namespace) -> int:
    state_file = Path(args.state_file)
    if not state_file.exists():
        print(f"state 文件不存在：{state_file}", flush=True)
        return 1
    state = json.loads(state_file.read_text(encoding="utf-8"))
    _print_state(state)
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="邮件中心 E2E 环境编排")
    sub = parser.add_subparsers(dest="command", required=True)

    start = sub.add_parser("start", help="起隔离环境并保持运行（Ctrl+C 收尾）")
    start.add_argument("--root", default="", help="自定义临时根目录（默认系统临时目录新建）")
    start.add_argument("--no-frontend", action="store_true", help="只起后端/邮件服务，不起 Vite")

    e2e = sub.add_parser("e2e", help="起环境并跑 Playwright，结束后自动收尾")
    e2e.add_argument("--root", default="", help="自定义临时根目录（默认系统临时目录新建）")
    e2e.add_argument("--headed", action="store_true", help="有头运行 Chromium")
    e2e.add_argument("--project", default="", help="Playwright project")
    e2e.add_argument("--grep", default="", help="只跑匹配标题的用例")
    e2e.add_argument("--keep", action="store_true", help="保留临时目录（排查用）")
    e2e.add_argument("extra", nargs=argparse.REMAINDER, help="透传给 playwright test 的额外参数")

    stop = sub.add_parser("stop", help="按 state 文件终止残留进程")
    stop.add_argument("--state-file", required=True)

    status = sub.add_parser("status", help="打印 state 文件摘要")
    status.add_argument("--state-file", required=True)
    return parser


def main(argv: list[str] | None = None) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = build_parser()
    args = parser.parse_args(argv)
    handlers = {"start": _cmd_start, "e2e": _cmd_e2e, "stop": _cmd_stop, "status": _cmd_status}
    return handlers[args.command](args)


if __name__ == "__main__":
    raise SystemExit(main())
