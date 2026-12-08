import { defineConfig } from "@playwright/test";

/**
 * 求职邮件中心 E2E（子 Agent D）：真实 Vite + 真实 FastAPI + 隔离 SQLite 数据集
 * + 本地真实 IMAP/SMTP 测试服务，**不 mock 后端**。
 *
 * 服务由 scripts/mail_evidence/start_services.py 起好并通过 MAIL_E2E_STATE 把
 * 端口/控制面令牌传给用例；本配置不配 webServer（避免与编排脚本抢生命周期）。
 *
 * 运行方式（仓库根目录）：
 *   backend/.venv/Scripts/python.exe scripts/mail_evidence/start_services.py e2e
 *
 * 直接跑 pnpm exec playwright test -c playwright.mail.config.ts 时需要外部先起服务
 * 并设置 MAIL_E2E_STATE —— 缺变量时用例会明确失败而不是悄悄跳过。
 */
export default defineConfig({
  testDir: "./tests/mail-e2e",
  // 用环境变量传过滤条件（Windows 上 cmd /c 会把 --grep 里的 "|" 当管道符）。
  grep: process.env.MAIL_E2E_GREP ? new RegExp(process.env.MAIL_E2E_GREP) : undefined,
  timeout: 150_000,
  expect: { timeout: 20_000 },
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [
    ["list"],
    [
      "html",
      {
        outputFolder: process.env.MAIL_E2E_REPORT_DIR ?? "playwright-report/mail-e2e",
        open: "never",
      },
    ],
  ],
  use: {
    headless: true,
    locale: "zh-CN",
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
    screenshot: "off",
    video: "off",
    actionTimeout: 20_000,
    navigationTimeout: 30_000,
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});
