# scripts/mail_evidence — 邮件中心 E2E 环境编排与证据

子 Agent D 维护。一套命令起齐"真实运行的应用"，供 Playwright 验证 M01-M14：

- 隔离 SQLite 数据集（临时目录；`RF_DATA_DIR` / `DATABASE_URL` 都指向临时目录，绝不碰用户数据）
- 真实 FastAPI（`backend/.venv` 的 uvicorn 子进程，启动时自动跑迁移）
- 真实 Vite dev server（`frontend` 子进程；`/api` 代理到后端）
- 本地真实 IMAP4rev1 / SMTP 测试服务（`backend/tests/mail_support`，随机端口，进程内）
- 回环控制面（`control_api.py`）：给 Playwright 提供"外部客户端改远端 / 读 SQLite /
  SMTP 捕获 / 重启后端"的接口，令牌随机、只监听 127.0.0.1

## 用法

```powershell
# 1) 跑全套 E2E：起环境 → 真实 Chromium → 收尾（CI 口径）
cd D:\ResumeForge
$env:PYTHONUTF8 = "1"
backend\.venv\Scripts\python.exe scripts/mail_evidence/start_services.py e2e

# 只跑某一组用例（按标题 grep）
backend\.venv\Scripts\python.exe scripts/mail_evidence/start_services.py e2e --grep "M03"

# 排查时保留临时目录（state/logs 都在里面）
backend\.venv\Scripts\python.exe scripts/mail_evidence/start_services.py e2e --keep

# 2) 起环境保持运行（手动开浏览器/调试 API）
backend\.venv\Scripts\python.exe scripts/mail_evidence/start_services.py start
# 只起后端 + 邮件服务，不起 Vite
backend\.venv\Scripts\python.exe scripts/mail_evidence/start_services.py start --no-frontend

# 3) 残留进程收尾 / 查看 state
backend\.venv\Scripts\python.exe scripts/mail_evidence/start_services.py stop --state-file <root>\state.json
backend\.venv\Scripts\python.exe scripts/mail_evidence/start_services.py status --state-file <root>\state.json
```

脚本把 state JSON 写到 `<root>/state.json`，并复制到
`邮件中心验证证据/logs/services_state.json`；Playwright 通过 `MAIL_E2E_STATE`
环境变量读到它（端口/令牌/种子 UID/数据库路径）。

## 控制面接口（Playwright 侧封装见 `frontend/tests/mail-e2e/support.ts`）

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| GET | /state | 环境状态（同 state 文件） |
| GET | /remote/messages?account=&folder= | 读远端 IMAP 实际状态（uid/flags/subject） |
| POST | /remote/flags | 外部客户端改已读/星标 |
| POST | /remote/delete | 外部客户端删除邮件（物理删除，模拟远端消失） |
| POST | /remote/append | 外部客户端新增邮件（含附件/HTML/In-Reply-To） |
| POST | /remote/uidvalidity | 服务端重建文件夹（UIDVALIDITY 变化） |
| POST | /remote/bulk | 批量灌邮件（分页/增量） |
| POST | /remote/inject | 处理完指定命令后断连（不完整批次/断网） |
| POST | /remote/reject-connections | 让后续连接被拒（断网） |
| POST | /remote/reset | 清空并重灌种子 |
| GET | /smtp/messages | 捕获的投递原文/附件（M08 断言） |
| POST | /smtp/reject-recipient | 让指定收件人 RCPT 失败（发送失败保留草稿） |
| POST | /db/query | 只读 SQLite 断言（仅 SELECT/PRAGMA/WITH） |
| POST | /backend/restart | 重启后端（M02 持久化验证） |

所有请求需带 `X-Mail-E2E-Token` 头（state 文件里）。

## 证据目录

- `邮件中心验证证据/screenshots/Mxx_*.png`：真实运行截图
- `邮件中心验证证据/logs/Mxx_*.txt|json`：API/SQLite/远端状态断言输出
- `邮件中心验证证据/logs/services_state.json`：本轮环境端口/种子数据
- `邮件中心验证证据/logs/backend.log` / `frontend.log` / `services.log`：进程日志

## Playwright 配置与用例

- `frontend/playwright.mail.config.ts`（新配置，不覆盖既有 smoke 配置）
- `frontend/tests/mail-e2e/`：`support.ts`（读 state、控制面封装、证据落盘）、
  `00-infra.spec.ts`（基础设施自检）、`mail.spec.ts`（M01-M14 主路径与对账）
