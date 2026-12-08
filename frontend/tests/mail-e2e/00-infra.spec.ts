import fs from "node:fs";

import { expect, test } from "@playwright/test";

import { control, evidenceJson, remoteMessages, screenshot, state } from "./support";

/**
 * E2E 基础设施自检：证明本套用例跑在"真实运行的应用"上，而不是 static HTML/mock。
 * 服务由 scripts/mail_evidence/start_services.py 起好；这里只验证链路：
 * 真实 Vite 页面 → Vite /api 代理 → 真实 FastAPI → 隔离 SQLite；外加本地 IMAP/SMTP
 * 测试服务与回环控制面。
 */

test("M00 E2E 基础设施：真实 Vite + FastAPI + 本地 IMAP/SMTP 就绪", async ({ page, request }) => {
  expect(state.frontend_url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  expect(state.backend_url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);

  // 真实后端：健康检查
  const backendHealth = await request.get(`${state.backend_url}/api/health`);
  expect(backendHealth.ok()).toBeTruthy();
  const healthPayload = (await backendHealth.json()) as { status: string };
  expect(healthPayload.status).toBe("ok");

  // 真实 Vite：页面可加载，且 /api 代理真的转到后端（不是 mock）
  await page.goto(`${state.frontend_url}/`);
  await expect(page.locator("body")).toBeVisible();
  const proxiedHealth = await request.get(`${state.frontend_url}/api/health`);
  expect(proxiedHealth.ok()).toBeTruthy();
  expect(((await proxiedHealth.json()) as { status: string }).status).toBe("ok");

  // 隔离数据库：不是用户真实数据目录
  expect(state.db_path).toContain("resume_forge.db");
  expect(state.db_path.startsWith(state.data_dir)).toBeTruthy();
  expect(fs.existsSync(state.db_path)).toBeTruthy();

  // 本地真实 IMAP：种子数据确实在远端
  const remote = await remoteMessages("jobseeker");
  expect(remote.length).toBeGreaterThanOrEqual(9);
  const seenFlags = remote.flatMap((message) => message.flags);
  expect(seenFlags).toContain("\\Seen");

  // 控制面鉴权：无令牌被拒
  const unauthorized = await fetch(`${state.control_url}/state`);
  expect(unauthorized.status).toBe(401);
  const authorized = await control<{ root: string }>("/state");
  expect(authorized.root).toBe(state.root);

  const evidenceFile = evidenceJson("M00_infra_state.json", {
    frontend_url: state.frontend_url,
    backend_url: state.backend_url,
    control_url: state.control_url,
    imap: state.imap,
    smtp: state.smtp,
    db_path: state.db_path,
    remote_inbox_count: remote.length,
  });
  expect(fs.existsSync(evidenceFile)).toBeTruthy();
  await screenshot(page, "M00_infra_boot.png");
});
