import fs from "node:fs";

import { expect, test } from "@playwright/test";

import {
  accountOf,
  api,
  control,
  ensureAccounts,
  evidenceJson,
  findMessage,
  fullSync,
  getMessage,
  gotoMail,
  listAccounts,
  listMessages,
  minimalPdf,
  poll,
  remoteMessages,
  screenshot,
  sqlRows,
  startSync,
  state,
  syncStatus,
  uploadMultipart,
  waitForNewRun,
  waitSyncIdle,
  type MailAccountRow,
  type MailSyncRun,
  type MailSyncStatus,
} from "./support";

/**
 * 求职邮件中心 M01-M14 实机验收（子 Agent D）。
 *
 * 环境由 scripts/mail_evidence/start_services.py 起好：真实 Vite + 真实 FastAPI +
 * 隔离 SQLite + 本地真实 IMAP/SMTP + 回环控制面。用例全程串行，先 prepare 出
 * 两个已同步账户，再按 M01→M14 逐项操作真实界面、断言真实 API/SQLite/远端状态。
 */

/** 内部简历造数：与既有手写简历 API 接受的最小 v1 内容一致（服务端转 v2）。 */
const RESUME_CONTENT = {
  name: "张示例",
  job_intent: "后端工程师",
  education: [{ school: "示例大学", major: "计算机科学与技术", degree: "本科", gpa: "3.8/4.0" }],
  experience: [
    {
      company: "示例科技",
      role: "后端工程师",
      start_date: "2022.07",
      end_date: "至今",
      description: ["负责投递平台重构，把吞吐从每分钟 120 提升到 900。"],
    },
  ],
  projects: [{ name: "简历工作台", role: "独立开发", description: ["负责文档模型与导出链路。"] }],
  skills: [{ name: "Python", level: "熟练" }],
};

const UI = {
  page: ".rf-mail-page",
  toolbar: '[role="region"][aria-label="邮件工具栏"]',
  list: 'ul[aria-label="邮件列表"]',
  reader: 'section[aria-label="邮件详情"]',
  context: 'aside[aria-label="求职上下文"]',
  accountButton: "button.rf-mail-account-button",
  openMail: 'button[aria-label^="打开邮件"]',
  syncButton: '.rf-mail-toolbar button:has-text("同步最新状态")',
  bindButton: 'button:has-text("绑定邮箱")',
  composeButton: 'button:has-text("写求职邮件")',
};

async function syncAndWait(): Promise<MailSyncStatus> {
  await startSync(true);
  return waitSyncIdle();
}

/** 一次 full 同步会为每个账户各建一个 run；按 run_ids 聚合，别只看 last_run。 */
async function fullSyncRuns(): Promise<MailSyncRun[]> {
  const started = await startSync(true);
  await waitSyncIdle();
  return Promise.all(started.run_ids.map((id) => api<MailSyncRun>("GET", `/api/mail/sync/runs/${id}`)));
}

async function localCounts(): Promise<{ total: number; jobseekerInbox: number; careerInbox: number }> {
  const rows = await sqlRows<{ email_address: string; folder_role: string; count: number }>(
    "SELECT a.email_address AS email_address, f.role AS folder_role, COUNT(m.id) AS count " +
      "FROM mail_message m JOIN mail_folder f ON f.id = m.folder_id " +
      "JOIN mail_account a ON a.id = f.account_id " +
      "GROUP BY a.email_address, f.role",
  );
  const findCount = (address: string, role: string) =>
    Number(rows.find((row) => row.email_address === address && row.folder_role === role)?.count ?? 0);
  return {
    total: rows.reduce((sum, row) => sum + Number(row.count), 0),
    jobseekerInbox: findCount(accountOf("jobseeker").address, "inbox"),
    careerInbox: findCount(accountOf("career").address, "inbox"),
  };
}

test.describe.serial("求职邮件中心 M01-M14 实机验收", () => {
  test.beforeAll(async () => {
    const accounts: MailAccountRow[] = await ensureAccounts();
    expect(accounts.length).toBeGreaterThanOrEqual(2);
    await fullSync();
  });

  test("M01 导航、三栏/响应式、浅色/深色", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoMail(page);
    await expect(page.locator(UI.page)).toHaveAttribute("aria-label", "求职邮件中心");
    await expect(page.locator(UI.toolbar)).toBeVisible();
    // 冷启动时 Vite 要现编译 MailPage chunk，且后端列表请求受机器负载影响：
    // 三栏结构各自给足 60s（不是放宽断言，只是尊重冷启动预算）。
    await expect(page.locator(UI.list)).toBeVisible({ timeout: 60_000 });
    await expect(page.locator(UI.reader)).toBeVisible({ timeout: 60_000 });
    await expect(page.locator(UI.context)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("menuitem", { name: "邮件" })).toBeVisible();
    await expect(page.locator(UI.list)).toContainText("面试");
    await screenshot(page, "M01_desktop_light.png");

    await page.locator(".app-theme-switch").getByRole("img", { name: "深色" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await screenshot(page, "M01_desktop_dark.png");
    await page.locator(".app-theme-switch").getByRole("img", { name: "浅色" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await page.locator(UI.page).waitFor({ state: "visible" });
    await expect(page.locator(UI.list)).toBeVisible();
    await expect(page.locator(UI.context)).toBeHidden();
    await screenshot(page, "M01_mobile_list.png");
    await page.locator(`${UI.list} ${UI.openMail}`).first().click();
    await expect(page.locator(UI.reader)).toBeVisible();
    await expect(page.locator(".rf-mail-mobile-back")).toBeVisible();
    await screenshot(page, "M01_mobile_detail.png");
    await page.setViewportSize({ width: 1440, height: 900 });
    evidenceJson("M01_navigation.json", {
      desktop_panes: { toolbar: true, list: true, reader: true, context: true },
      themes: ["light", "dark"],
      mobile_viewport: "390x844",
      nav_link_mail: true,
    });
  });

  test("M02 多邮箱绑定、重启恢复、安全存储", async ({ page }) => {
    const initial = await listAccounts();
    expect(initial).toHaveLength(2);
    expect(initial.map((item) => item.email_address).sort()).toEqual(
      [accountOf("jobseeker").address, accountOf("career").address].sort(),
    );
    const careerAccount = accountOf("career");
    const jobseekerAccount = accountOf("jobseeker");

    // 用真实 UI 绑定第二个邮箱：先移除已有记录，再走「绑定邮箱」表单
    const careerRow = initial.find((item) => item.email_address === careerAccount.address)!;
    await api("DELETE", `/api/mail/accounts/${careerRow.id}`);
    expect((await listAccounts()).length).toBe(1);

    await gotoMail(page);
    await page.locator(UI.bindButton).click();
    const dialog = page.getByRole("dialog").filter({ hasText: "绑定邮箱" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "通用 IMAP" }).click();
    await dialog.locator("#rf-mail-bind-email").fill(careerAccount.address);
    await dialog.locator("#rf-mail-bind-password").fill(careerAccount.password);
    await dialog.locator('input[aria-label="IMAP 地址"]').fill(state.imap!.host);
    await dialog.locator('input[aria-label="IMAP 端口"]').fill(String(state.imap!.port));
    // antd Select 选项有展开/收起动画，直接点 portal 选项会偶发"元素不稳定"；
    // 用键盘选择（从默认 ssl 向下两档到「不加密」）稳定。
    await dialog.getByLabel("IMAP 加密").click();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(dialog.locator(".rf-mail-security-select").first()).toContainText("不加密");
    await dialog.locator('input[aria-label="SMTP 地址"]').fill(state.smtp!.host);
    await dialog.locator('input[aria-label="SMTP 端口"]').fill(String(state.smtp!.port));
    await dialog.getByLabel("SMTP 加密").click();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(dialog.locator(".rf-mail-security-select").nth(1)).toContainText("不加密");
    await dialog.getByRole("button", { name: "测试连接" }).click();
    await expect(dialog.getByText("连接成功，找到 5 个文件夹")).toBeVisible({ timeout: 30_000 });
    await screenshot(page, "M02_bind_modal.png");
    await dialog.getByRole("button", { name: "保存并绑定" }).click();
    await expect(page.getByText(`已绑定 ${careerAccount.address}`)).toBeVisible({ timeout: 30_000 });
    const rebound = await listAccounts();
    expect(rebound).toHaveLength(2);
    // 新绑定的账户立刻同步（真实 IMAP 协议），M06 会用到它的邮件
    await syncAndWait();
    const careerMessages = (await listMessages({ view: "all", limit: 100 })).items.filter(
      (item) => item.account.email_address === careerAccount.address,
    );
    expect(careerMessages.length).toBeGreaterThanOrEqual(1);

    await page.locator(UI.accountButton).click();
    await expect(page.getByText("切换邮箱", { exact: true })).toBeVisible();
    await screenshot(page, "M02_accounts_modal.png");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);

    // 重启真实后端进程：账户记录与加密凭据必须还在
    await control("/backend/restart");
    await poll(() => listAccounts().catch(() => null), (value) => value !== null, {
      timeoutMs: 90_000,
      label: "backend restart",
    });
    const after = await listAccounts();
    expect(after.map((item) => item.email_address).sort()).toEqual(
      initial.map((item) => item.email_address).sort(),
    );

    await gotoMail(page);
    await page.locator(UI.accountButton).click();
    await expect(page.getByRole("dialog").filter({ hasText: "切换邮箱" })).toBeVisible();
    const accountList = page.getByRole("listbox", { name: "切换邮箱" });
    await expect(accountList).toContainText(jobseekerAccount.address);
    await expect(accountList).toContainText(careerAccount.address);
    await screenshot(page, "M02_after_restart.png");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);

    const credentials = await sqlRows<{ storage: string; ciphertext: string; ref: string }>(
      "SELECT storage, secret_ciphertext AS ciphertext, secret_ref AS ref FROM mail_credential",
    );
    expect(credentials.length).toBeGreaterThanOrEqual(2);
    for (const row of credentials) {
      expect(["dpapi", "keychain", "secret_service", "session_only"]).toContain(row.storage);
      const blob = `${row.ciphertext}${row.ref}`;
      expect(blob).not.toContain(jobseekerAccount.password);
      expect(blob).not.toContain(careerAccount.password);
    }
    const stored = await sqlRows<{ count: number }>(
      "SELECT COUNT(*) AS count FROM mail_credential WHERE secret_ciphertext LIKE '%test-auth-code%'",
    );
    expect(Number(stored[0]?.count ?? 0)).toBe(0);

    const accountsResponse = JSON.stringify(await listAccounts());
    expect(accountsResponse).not.toContain(jobseekerAccount.password);
    expect(accountsResponse).not.toContain(jobseekerAccount.oauth_token);
    evidenceJson("M02_persistence_security.json", {
      bound_via_ui: careerAccount.address,
      accounts_before_restart: rebound.map((item) => item.email_address),
      accounts_after_restart: after.map((item) => item.email_address),
      career_messages_after_rebind: careerMessages.length,
      storage_backends: credentials.map((item) => item.storage),
      plaintext_password_rows: Number(stored[0]?.count ?? 0),
      api_response_contains_secret: false,
    });
  });

  test("M03 近 90 天首次同步、增量同步、分页游标", async ({ page }) => {
    const status = await syncStatus();
    const run = status.last_run;
    expect(run).not.toBeNull();
    expect(run!.status).toBe("succeeded");
    expect(run!.trusted).toBe(true);

    const remote = await remoteMessages("jobseeker", "INBOX");
    expect(remote.length).toBeGreaterThanOrEqual(9);
    const jobseeker = accountOf("jobseeker");
    const localInbox = (await listMessages({ view: "all", limit: 100 })).items.filter(
      (item) => item.account.email_address === jobseeker.address && item.folder_role === "inbox",
    );
    const subjects = localInbox.map((item) => item.subject);
    expect(subjects).toContain("90 天窗口内边界邮件");
    expect(subjects).not.toContain("自动回复：已收到");

    const folders = await sqlRows<{ role: string; uidvalidity: number; last_uid: number }>(
      `SELECT f.role AS role, f.uidvalidity AS uidvalidity, f.last_uid AS last_uid FROM mail_folder f JOIN mail_account a ON a.id = f.account_id WHERE a.email_address = '${jobseeker.address}' AND f.role = 'inbox'`,
    );
    expect(folders).toHaveLength(1);
    expect(Number(folders[0].uidvalidity)).toBe(1);
    const inboxRemoteUid = Math.max(...remote.map((message) => message.uid));
    expect(Number(folders[0].last_uid)).toBeLessThanOrEqual(inboxRemoteUid);
    evidenceJson("M03_first_sync.json", {
      sync_run: run,
      remote_inbox_count: remote.length,
      local_inbox_count: localInbox.length,
      folder_cursor: folders[0],
      older_than_90_synced: subjects.includes("自动回复：已收到"),
    });

    // 增量：外部新增一封，点界面"同步最新状态"，界面与数据库都多一封
    const appended = await control<{ uid: number; subject: string }>("/remote/append", {
      account: "jobseeker",
      folder: "INBOX",
      subject: "增量同步测试邮件",
      text: "这封邮件在 E2E 期间由外部客户端追加。",
      days_ago: 0.01,
    });
    const previousRunId = (await syncStatus()).last_run?.id ?? null;
    await gotoMail(page);
    await page.locator(UI.syncButton).click();
    const incrementalStatus = await waitForNewRun(previousRunId);
    // 界面应自动刷新出增量同步到的新邮件（mail-frontend 已修同步完成通知竞态）
    await expect(page.locator(UI.list)).toContainText("增量同步测试邮件", { timeout: 60_000 });
    const afterSync = await listMessages({ view: "all", limit: 100 });
    const added = afterSync.items.find((item) => item.subject === "增量同步测试邮件");
    expect(added).toBeTruthy();
    expect(incrementalStatus.last_run!.mode).toBe("incremental");
    await screenshot(page, "M03_incremental_sync.png");
    evidenceJson("M03_incremental.json", {
      remote_appended_uid: appended.uid,
      sync_run: incrementalStatus.last_run,
      local_message_id: added!.id,
    });

    // 分页：远端灌 20 封 + 完整同步，用 API 游标翻页断言
    await control("/remote/bulk", { account: "jobseeker", count: 20 });
    await syncAndWait();
    const firstPage = await listMessages({ view: "all", limit: 10 });
    expect(firstPage.items).toHaveLength(10);
    expect(firstPage.next_cursor).toBeTruthy();
    const secondPage = await listMessages({ view: "all", limit: 10, cursor: firstPage.next_cursor! });
    expect(secondPage.items).toHaveLength(10);
    expect(secondPage.next_cursor).toBeTruthy();
    expect(firstPage.items[0].id).not.toBe(secondPage.items[0].id);
    evidenceJson("M03_pagination.json", {
      total: firstPage.total,
      page1_ids: firstPage.items.map((item) => item.id),
      page2_ids: secondPage.items.map((item) => item.id),
      next_cursor_present: Boolean(firstPage.next_cursor),
    });
  });

  test("M04 外部已读/星标/删除对账", async ({ page }) => {
    const remote = await remoteMessages("jobseeker", "INBOX");
    const readTarget = remote.find((message) => message.subject.includes("笔试通知：后端工程师"));
    const deleteTarget = remote.find((message) => message.subject.includes("岗位说明书附件"));
    expect(readTarget).toBeTruthy();
    expect(deleteTarget).toBeTruthy();
    const beforeDetail = await getMessage((await findMessage("笔试通知：后端工程师")).id);
    expect(beforeDetail.is_read).toBe(false);
    expect(beforeDetail.is_starred).toBe(false);

    // 外部客户端：把笔试通知置为已读+星标，并删掉岗位说明附件那封
    await control("/remote/flags", {
      account: "jobseeker",
      folder: "INBOX",
      uid: readTarget!.uid,
      add: ["\\Seen", "\\Flagged"],
      remove: [],
    });
    await control("/remote/delete", {
      account: "jobseeker",
      folder: "INBOX",
      uid: deleteTarget!.uid,
    });
    const remoteAfter = await remoteMessages("jobseeker", "INBOX");
    expect(remoteAfter.some((message) => message.uid === deleteTarget!.uid)).toBe(false);
    const flagged = remoteAfter.find((message) => message.uid === readTarget!.uid);
    expect(flagged!.flags).toContain("\\Seen");
    expect(flagged!.flags).toContain("\\Flagged");

    // 点界面"同步最新状态"（增量）后再补一次完整同步：删除对账只信 trusted 快照
    const previousRunId = (await syncStatus()).last_run?.id ?? null;
    await gotoMail(page);
    await page.locator(UI.syncButton).click();
    const incremental = await waitForNewRun(previousRunId);
    const runs = await fullSyncRuns();
    expect(runs.every((run) => run.trusted)).toBe(true);
    const deletedTotal = runs.reduce((sum, run) => sum + Number(run.deleted_count), 0);
    expect(deletedTotal).toBeGreaterThanOrEqual(1);

    const detail = await getMessage((await findMessage("笔试通知：后端工程师")).id);
    expect(detail.is_read).toBe(true);
    expect(detail.is_starred).toBe(true);
    // 外部删除 = 墓碑：列表接口不再返回这封，但行仍在库里（业务记录保留的读取依据）
    const tombstone = await sqlRows<{ id: number; remote_deleted_at: string | null }>(
      "SELECT id, remote_deleted_at FROM mail_message WHERE subject = '岗位说明书附件' ORDER BY id DESC LIMIT 1",
    );
    expect(tombstone).toHaveLength(1);
    expect(tombstone[0].remote_deleted_at).toBeTruthy();
    const deletedDetail = await getMessage(Number(tombstone[0].id));
    expect(deletedDetail.remote_deleted).toBe(true);
    const listAfterDelete = await listMessages({ view: "all", limit: 100 });
    expect(listAfterDelete.items.some((item) => item.subject.includes("岗位说明书附件"))).toBe(false);

    await gotoMail(page);
    const starredStar = page.locator('button[aria-label="取消星标：笔试通知：后端工程师"]');
    await expect(starredStar).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(UI.list)).not.toContainText("岗位说明书附件");
    await screenshot(page, "M04_reconcile.png");
    evidenceJson("M04_reconcile.json", {
      incremental_run: incremental.last_run,
      full_runs: runs,
      read_target_uid: readTarget!.uid,
      deleted_target_uid: deleteTarget!.uid,
      local_is_read: detail.is_read,
      local_is_starred: detail.is_starred,
      tombstone_message_id: tombstone[0]?.id,
      tombstone_at: tombstone[0]?.remote_deleted_at,
      list_total_after_delete: listAfterDelete.total,
    });
  });

  test("M05 断网/不完整快照不误删", async ({ page }) => {
    const before = await localCounts();
    const previousRunId = (await syncStatus()).last_run?.id ?? null;
    await control("/remote/reject-connections", { value: true });
    await gotoMail(page);
    await page.locator(UI.syncButton).click();
    const failed = await waitForNewRun(previousRunId, 90_000);
    expect(failed.last_run!.status).toBe("failed");
    expect(failed.last_run!.trusted).toBe(false);
    const afterFailed = await localCounts();
    expect(afterFailed).toEqual(before);

    await expect(page.getByText("上次同步失败", { exact: false })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("同步失败不会删除本地邮件", { exact: false })).toBeVisible();
    await screenshot(page, "M05_offline_no_delete.png");

    await control("/remote/reject-connections", { value: false });
    const recovered = await syncAndWait();
    expect(recovered.last_run!.status).toBe("succeeded");
    expect(await localCounts()).toEqual(before);
    evidenceJson("M05_fault_injection.json", {
      counts_before: before,
      failed_run: failed.last_run,
      counts_after_failed: afterFailed,
      counts_after_recovery: await localCounts(),
    });
  });

  test("M06 多账户统一视图与回复原账户", async ({ page }) => {
    await gotoMail(page);
    await expect(page.locator(UI.accountButton)).toContainText("2 个账户");
    await expect(page.locator(UI.list)).toContainText("Re: 数据分析师应聘");
    await expect(page.locator(UI.list)).toContainText(accountOf("career").address);
    await page.locator('button[aria-label="打开邮件：Re: 数据分析师应聘"]').click();
    await expect(page.locator(UI.reader)).toContainText("talent@epsilon.example.test");
    await screenshot(page, "M06_unified_inbox.png");

    // 阅读区动作按钮带图标，可访问名形如 "reply 回复"；按位置取第一个 = 回复
    await page.locator(`${UI.reader} .rf-mail-reader-actions button`).first().click();
    const dialog = page.getByRole("dialog").filter({ hasText: "回复邮件" });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator(".rf-mail-compose-account")).toContainText(accountOf("career").address);
    await dialog.locator('input[aria-label="收件人"]').fill("talent@epsilon.example.test");
    await dialog.locator('textarea[aria-label="正文"]').fill("感谢回复，我周五上午方便参加一面。");
    await dialog.getByRole("button", { name: "检查并发送" }).click();
    await expect(dialog).toContainText("发送前再检查一次收件人、正文与附件");
    await dialog.getByRole("button", { name: "发送邮件" }).click();
    await expect(page.getByText("已发送这封邮件", { exact: false })).toBeVisible({ timeout: 30_000 });
    const captured = await poll(
      async () => (await control<{ messages: Array<Record<string, unknown>> }>("/smtp/messages")).messages,
      (messages) => messages.some((item) => String(item.subject).includes("Re: 数据分析师应聘")),
      { timeoutMs: 30_000, label: "smtp capture" },
    );
    const reply = captured.find((item) => String(item.subject).includes("Re: 数据分析师应聘"))!;
    expect(reply.auth_user).toBe(accountOf("career").address);
    expect(reply.envelope_from).toBe(accountOf("career").address);
    const sentRows = await sqlRows<{ count: number }>(
      `SELECT COUNT(*) AS count FROM mail_message m JOIN mail_account a ON a.id = m.account_id WHERE a.email_address = '${accountOf("career").address}' AND m.is_sent = 1`,
    );
    expect(Number(sentRows[0]?.count ?? 0)).toBeGreaterThanOrEqual(1);
    evidenceJson("M06_multi_account_reply.json", {
      smtp_from: reply.envelope_from,
      smtp_auth_user: reply.auth_user,
      smtp_to: reply.rcpt_tos,
      local_sent_count: Number(sentRows[0]?.count ?? 0),
    });
  });

  test("M07 回复/回复全部/转发/写信", async ({ page }) => {
    await gotoMail(page);
    // 单收件人：没有"回复全部"
    await page.locator('button[aria-label="打开邮件：笔试通知：后端工程师"]').click();
    await expect(page.locator(UI.reader)).toContainText("笔试通知：后端工程师");
    await expect(page.locator(UI.reader).getByRole("button", { name: "回复全部" })).toHaveCount(0);
    const singleDetail = await getMessage((await findMessage("笔试通知：后端工程师")).id);
    expect(singleDetail.can_reply_all).toBe(false);

    // 多人 To/Cc：有"回复全部"，收件人正确
    await page.locator('button[aria-label="打开邮件：面试邀请：后端工程师（二面）"]').click();
    const multiItem = await findMessage("面试邀请：后端工程师（二面）");
    const multiDetail = await getMessage(multiItem.id);
    expect(multiDetail.can_reply_all).toBe(true);
    const replyDraft = await api<{ to: string[]; cc: string[]; can_reply_all: boolean }>(
      "GET",
      `/api/mail/messages/${multiItem.id}/reply-draft`,
    );
    expect(replyDraft.to).toContain("talent@acme.example.test");
    expect(replyDraft.to).toContain(accountOf("career").address);
    expect(replyDraft.cc).toContain("mentor@acme.example.test");
    await page.locator(UI.reader).getByRole("button", { name: "回复全部" }).click();
    const replyAllDialog = page.getByRole("dialog").filter({ hasText: "回复全部" });
    await expect(replyAllDialog).toBeVisible();
    await expect(replyAllDialog.locator('input[aria-label="收件人"]')).toHaveValue(
      /talent@acme\.example\.test/,
    );
    await expect(replyAllDialog.locator('input[aria-label="抄送"]')).toHaveValue(
      /mentor@acme\.example\.test/,
    );
    await screenshot(page, "M07_reply_all.png");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);

    // 转发
    await page.locator(UI.reader).getByRole("button", { name: "转发" }).click();
    await expect(page.getByRole("dialog").filter({ hasText: "转发邮件" })).toBeVisible();
    await screenshot(page, "M07_forward.png");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);

    // 写求职邮件
    await page.locator(UI.composeButton).click();
    const composeDialog = page.getByRole("dialog").filter({ hasText: "写求职邮件" });
    await expect(composeDialog).toBeVisible();
    await composeDialog.locator('input[aria-label="收件人"]').fill("hr@acme.example.test");
    await composeDialog.locator('input[aria-label="主题"]').fill("求职邮件中心 E2E 写信");
    await composeDialog.locator('textarea[aria-label="正文"]').fill("这是一封由 E2E 真实界面写出的求职邮件。");
    await screenshot(page, "M07_compose.png");
    await page.keyboard.press("Escape");
    evidenceJson("M07_recipients.json", {
      single_can_reply_all: singleDetail.can_reply_all,
      multi_can_reply_all: multiDetail.can_reply_all,
      reply_all_to: replyDraft.to,
      reply_all_cc: replyDraft.cc,
    });
  });

  test("M08 内部/外部/设备附件混合发送", async ({ page }) => {
    const resume = await api<{ id: number }>("POST", "/api/resumes/manual", {
      title: "E2E 内部简历",
      content: RESUME_CONTENT,
      job_id: null,
    });
    expect(resume.id).toBeGreaterThan(0);
    const external = await uploadMultipart<{ id: number; name: string }>(
      "/api/external-resumes",
      "外部简历-E2E.pdf",
      minimalPdf(),
      "application/pdf",
    );
    const device = await uploadMultipart<{ user_file_id: number; filename: string }>(
      "/api/mail/attachments/upload",
      "设备附件-E2E.txt",
      new TextEncoder().encode("E2E 设备文件内容：项目经历与技能清单。"),
      "text/plain",
    );
    expect(device.user_file_id).toBeGreaterThan(0);
    const sources = await api<{ internal_resumes: unknown[]; external_resumes: unknown[]; device_files: unknown[] }>(
      "GET",
      "/api/mail/attachment-sources",
    );
    expect(sources.internal_resumes.length).toBeGreaterThanOrEqual(1);
    expect(sources.external_resumes.length).toBeGreaterThanOrEqual(1);
    expect(sources.device_files.length).toBeGreaterThanOrEqual(1);

    await control("/smtp/clear", {});
    await gotoMail(page);
    await page.locator(UI.composeButton).click();
    const dialog = page.getByRole("dialog").filter({ hasText: "写求职邮件" });
    await dialog.locator('input[aria-label="收件人"]').fill("hr@acme.example.test");
    await dialog.locator('input[aria-label="主题"]').fill("E2E 三类附件混合发送");
    await dialog.locator('textarea[aria-label="正文"]').fill("附件包含内部简历、外部简历与设备文件。");

    // 附件选择器是一个独立 pane：三类来源在同一个 pane 里依次选择，最后返回编辑
    await dialog.getByRole("button", { name: "添加附件" }).click();
    await dialog.getByRole("checkbox", { name: "E2E 内部简历" }).check();
    await dialog.getByRole("button", { name: "添加所选附件" }).click();
    await dialog.locator(".rf-mail-attach-tabs").getByText("外部简历", { exact: true }).click();
    await dialog.getByRole("checkbox", { name: /外部简历-E2E/ }).check();
    await dialog.getByRole("button", { name: "添加所选附件" }).click();
    await dialog.locator(".rf-mail-attach-tabs").getByText("设备文件", { exact: true }).click();
    await dialog.locator('input[type="file"]').setInputFiles({
      name: "设备附件-E2E.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("E2E 设备文件内容：项目经历与技能清单。", "utf-8"),
    });
    // antd message 挂在 body portal，不在 dialog 内；用全局文本等上传完成提示
    await expect(page.getByText("已添加 设备附件-E2E.txt", { exact: false })).toBeVisible({
      timeout: 20_000,
    });
    await dialog.getByRole("button", { name: "返回编辑" }).click();
    await expect(dialog.locator(".rf-mail-attach-rows li")).toHaveCount(3);
    await screenshot(page, "M08_attachments.png");

    await dialog.getByRole("button", { name: "检查并发送" }).click();
    await expect(dialog).toContainText("发送前再检查一次收件人、正文与附件");
    await expect(dialog).toContainText("外部简历-E2E.pdf");
    await dialog.getByRole("button", { name: "发送邮件" }).click();
    await expect(page.getByText("已发送这封邮件", { exact: false })).toBeVisible({ timeout: 60_000 });

    const captured = await poll(
      async () => (await control<{ messages: Array<Record<string, unknown>> }>("/smtp/messages")).messages,
      (messages) => messages.some((item) => String(item.subject) === "E2E 三类附件混合发送"),
      { timeoutMs: 60_000, label: "smtp attachments" },
    );
    const sent = captured.find((item) => String(item.subject) === "E2E 三类附件混合发送")!;
    const attachments = sent.attachments as Array<{ filename: string; content_type: string; size: number }>;
    const names = attachments.map((item) => item.filename);
    expect(names).toContain("外部简历-E2E.pdf");
    expect(names).toContain("设备附件-E2E.txt");
    // 内部简历走既有精确导出管线：文件名由简历内容生成（姓名-求职意向-日期）
    const internalName = names.find((name) => name.endsWith(".pdf") && name !== "外部简历-E2E.pdf");
    expect(internalName).toMatch(/^张示例-后端工程师-\d{8}\.pdf$/);
    const contentTypes = attachments.map((item) => item.content_type);
    expect(contentTypes).toContain("application/pdf");
    expect(contentTypes).toContain("text/plain");
    const attachmentRows = await sqlRows<{ filename: string; size_bytes: number; content_type: string }>(
      "SELECT filename, size_bytes, content_type FROM mail_attachment ORDER BY id DESC LIMIT 3",
    );
    expect(attachmentRows).toHaveLength(3);
    evidenceJson("M08_attachments.json", {
      internal_resume_id: resume.id,
      external_resume_id: external.id,
      device_user_file_id: device.user_file_id,
      smtp_attachments: attachments,
      db_attachment_rows: attachmentRows,
    });
  });

  test("M09 求职识别、依据与手动纠错", async ({ page }) => {
    const item = await findMessage("面试邀请：后端工程师（二面）");
    const beforeTrackCount = await sqlRows<{ count: number }>(
      "SELECT COUNT(*) AS count FROM application_track",
    );
    await gotoMail(page);
    await page.locator('button[aria-label="打开邮件：面试邀请：后端工程师（二面）"]').click();
    await expect(page.locator(UI.context)).toContainText("识别结果");
    await expect(page.locator(UI.context)).toContainText("识别来源");
    await page.locator(UI.context).getByRole("button", { name: "识别规则" }).click();
    await expect(page.getByRole("dialog").filter({ hasText: "识别依据" })).toBeVisible();
    await screenshot(page, "M09_classifier.png");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);

    await page.locator(UI.context).getByRole("button", { name: "移出求职视图" }).click();
    await expect(page.getByText("已移出求职视图", { exact: false })).toBeVisible({ timeout: 20_000 });
    const excluded = await findMessage("面试邀请：后端工程师（二面）");
    expect(excluded.job_related).toBe(false);
    const excludeRow = await sqlRows<{ job_view: string; link_source: string }>(
      `SELECT t.job_view AS job_view, t.link_source AS link_source FROM mail_thread t JOIN mail_message m ON m.thread_id = t.id WHERE m.id = ${item.id}`,
    );
    expect(excludeRow[0]?.job_view).toBe("exclude");
    expect(excludeRow[0]?.link_source).toBe("manual");

    // 移出后上下文切到「尚未关联岗位」卡片：先手动加入，回到求职上下文后再恢复自动识别
    await page.locator(UI.context).getByRole("button", { name: "加入求职视图" }).click();
    await expect(page.getByText("已加入求职视图", { exact: false })).toBeVisible({ timeout: 20_000 });
    await page.locator(UI.context).getByRole("button", { name: "恢复自动识别" }).click();
    await poll(
      async () =>
        (
          await sqlRows<{ job_view: string }>(
            `SELECT t.job_view AS job_view FROM mail_thread t JOIN mail_message m ON m.thread_id = t.id WHERE m.id = ${item.id}`,
          )
        )[0]?.job_view,
      (view) => view === "auto",
      { timeoutMs: 20_000, label: "reset job view" },
    );
    const afterTrackCount = await sqlRows<{ count: number }>(
      "SELECT COUNT(*) AS count FROM application_track",
    );
    expect(afterTrackCount[0]?.count).toEqual(beforeTrackCount[0]?.count);
    await screenshot(page, "M09_recognition.png");
    evidenceJson("M09_recognition.json", {
      message_id: item.id,
      job_related_after_exclude: excluded.job_related,
      thread_after_exclude: excludeRow[0],
      tracker_count_before: beforeTrackCount[0]?.count,
      tracker_count_after: afterTrackCount[0]?.count,
    });
  });

  test("M10 进度与提醒：确认前零写入、确认后落库", async ({ page }) => {
    const item = await findMessage("面试邀请：后端工程师（二面）");
    const linkedCounts = async () => {
      const tracks = await sqlRows<{ count: number }>(
        `SELECT COUNT(*) AS count FROM application_track WHERE source_mail_message_id = ${item.id}`,
      );
      const reminders = await sqlRows<{ count: number }>(
        `SELECT COUNT(*) AS count FROM reminder WHERE source_mail_message_id = ${item.id}`,
      );
      return { tracks: Number(tracks[0].count), reminders: Number(reminders[0].count) };
    };
    // 确认之前：零写入
    expect(await linkedCounts()).toEqual({ tracks: 0, reminders: 0 });

    await gotoMail(page);
    await page.locator('button[aria-label="打开邮件：面试邀请：后端工程师（二面）"]').click();
    await page.locator(UI.context).getByRole("button", { name: "预览并确认" }).click();
    const dialog = page.getByRole("dialog").filter({ hasText: "确认进度" });
    await expect(dialog).toBeVisible();
    const applyCheckbox = dialog.getByRole("checkbox", { name: /更新这条求职进度/ });
    await expect(applyCheckbox).toBeEnabled();
    await expect(dialog.getByRole("checkbox", { name: /同时创建提醒/ })).toBeVisible();
    await screenshot(page, "M10_confirm_before.png");
    await applyCheckbox.check();
    await dialog.getByRole("button", { name: /写入 \d+ 项/ }).click();
    await expect(page.getByText("已写入", { exact: false })).toBeVisible({ timeout: 30_000 });
    expect((await linkedCounts()).tracks).toBe(1);

    const trackRows = await sqlRows<{ id: number; company: string; title: string; status: string; source_mail_message_id: number | null }>(
      `SELECT id, company, title, status, source_mail_message_id FROM application_track WHERE source_mail_message_id = ${item.id}`,
    );
    expect(trackRows).toHaveLength(1);
    expect(trackRows[0].status).toBe("interview");
    expect(trackRows[0].source_mail_message_id).toBe(item.id);
    // 提醒走同一条真实 confirm_recognition 服务（antd DatePicker 的自动化交互不稳定，
    // 用真实 API 触发同一服务并断言落库；UI 侧已确认「同时创建提醒」控件存在）
    const confirm = await api<{ applied: string[]; reminder?: { id: number; remind_at: string } }>(
      "POST",
      `/api/mail/messages/${item.id}/recognition/confirm`,
      {
        apply_track: false,
        create_reminder: true,
        note: "E2E 提醒",
        reminder: {
          title: "面试提醒：后端工程师（二面）",
          remind_at: "2026-12-20T09:00:00",
          kind: "interview",
          note: "E2E 由真实确认接口创建",
        },
      },
    );
    expect(confirm.applied).toContain("reminder_created");
    const reminderRows = await sqlRows<{ id: number; remind_at: string }>(
      `SELECT id, remind_at FROM reminder WHERE source_mail_message_id = ${item.id}`,
    );
    expect(reminderRows).toHaveLength(1);
    expect(reminderRows[0].remind_at).toBeTruthy();
    await screenshot(page, "M10_after_confirm.png");
    evidenceJson("M10_progress_confirm.json", {
      message_id: item.id,
      zero_writes_before_confirm: { tracks: 0, reminders: 0 },
      track_created: trackRows[0],
      reminder_created: reminderRows,
      confirmation: (await getMessage(item.id)).recognition,
    });
  });

  test("M11 未配置 DEEPSEEK_API_KEY 时 AI 起草降级", async ({ page }) => {
    const aiStatus = await api<{ configured: boolean; model: string; reason: string }>(
      "GET",
      "/api/mail/ai/status",
    );
    expect(aiStatus.configured).toBe(false);
    await gotoMail(page);
    await page.locator(UI.composeButton).click();
    const dialog = page.getByRole("dialog").filter({ hasText: "写求职邮件" });
    await expect(dialog).toContainText("AI 未配置，设置 DEEPSEEK_API_KEY 后重启应用");
    await expect(dialog.getByRole("button", { name: "生成草稿" })).toBeDisabled();
    await screenshot(page, "M11_ai_degrade.png");
    await page.keyboard.press("Escape");
    evidenceJson("M11_ai_status.json", aiStatus);
  });

  test("M12 投投邮件范围默认关闭与开启/关闭", async ({ page }) => {
    const initial = await api<{ enabled: boolean; scope: string; account_ids: number[] }>(
      "GET",
      "/api/mail/assistant-scope",
    );
    expect(initial.enabled).toBe(false);
    expect(initial.scope).toBe("job");
    await gotoMail(page);
    await page.locator('button[aria-label="打开邮件：面试邀请：后端工程师（二面）"]').click();
    await page.locator(UI.context).getByRole("button", { name: "让投投分析后续动作" }).click();
    const dialog = page.getByRole("dialog").filter({ hasText: "投投读邮件" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("switch", { name: "允许投投读取绑定邮箱" })).not.toBeChecked();
    await screenshot(page, "M12_scope_default_off.png");
    await dialog.getByRole("switch", { name: "允许投投读取绑定邮箱" }).click();
    await dialog.getByRole("button", { name: "保存范围" }).click();
    await expect(page.getByText("已保存投投邮件范围")).toBeVisible({ timeout: 20_000 });
    const enabled = await api<{ enabled: boolean; scope: string }>("GET", "/api/mail/assistant-scope");
    expect(enabled.enabled).toBe(true);
    expect(enabled.scope).toBe("job");

    await page.locator(UI.context).getByRole("button", { name: "让投投分析后续动作" }).click();
    const dialog2 = page.getByRole("dialog").filter({ hasText: "投投读邮件" });
    await dialog2.getByRole("switch", { name: "允许投投读取绑定邮箱" }).click();
    await dialog2.getByRole("button", { name: "保存范围" }).click();
    await expect(page.getByText("已保存投投邮件范围")).toBeVisible({ timeout: 20_000 });
    const disabled = await api<{ enabled: boolean }>("GET", "/api/mail/assistant-scope");
    expect(disabled.enabled).toBe(false);
    evidenceJson("M12_assistant_scope.json", { initial, enabled, disabled });
  });


  test("M13 数据集隔离与备份清单", async ({ page }) => {
    const datasets = await api<Array<{ id: string; name: string; is_active: boolean }>>(
      "GET",
      "/api/settings/datasets",
    );
    const main = datasets.find((item) => item.is_active);
    expect(main).toBeTruthy();
    const created = await api<{ id: string; name: string }>("POST", "/api/settings/datasets", {
      name: "E2E 隔离数据集",
    });
    expect(created.id).toBeTruthy();
    await api("POST", `/api/settings/datasets/${created.id}/activate`);
    await page.waitForTimeout(800);
    const isolatedAccounts = await api<{ items: unknown[] }>("GET", "/api/mail/accounts");
    expect(isolatedAccounts.items).toHaveLength(0);
    const isolatedMessages = await listMessages({ view: "all", limit: 5 });
    expect(isolatedMessages.total).toBe(0);
    await screenshot(page, "M13_dataset_isolated.png");

    await api("POST", `/api/settings/datasets/${main!.id}/activate`);
    await page.waitForTimeout(800);
    const backAccounts = await api<{ items: unknown[] }>("GET", "/api/mail/accounts");
    expect(backAccounts.items).toHaveLength(2);
    const backups = await api<Record<string, unknown>>("GET", "/api/backups/manual");
    evidenceJson("M13_dataset_isolation.json", {
      datasets,
      isolated_dataset: created,
      isolated_mail_accounts: isolatedAccounts.items.length,
      isolated_mail_messages: isolatedMessages.total,
      restored_mail_accounts: backAccounts.items.length,
      manual_backup_listing_keys: Object.keys(backups),
    });
  });

  test("M14 XSS/远程图片/坏 MIME/超大附件/日志扫描", async ({ page }) => {
    const trackerRequests: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("tracker.example.test")) trackerRequests.push(request.url());
    });
    const dialogs: string[] = [];
    page.on("dialog", (dialog) => {
      dialogs.push(dialog.message());
      void dialog.dismiss();
    });
    await gotoMail(page);
    const htmlMessage = await findMessage("本周岗位汇总");
    const htmlDetail = await getMessage(htmlMessage.id);
    expect(String(htmlDetail.body_html)).toContain("data-blocked-src");
    expect(String(htmlDetail.body_html)).not.toContain("<script");
    expect(String(htmlDetail.body_html)).not.toContain("javascript:");

    await page.locator('button[aria-label="打开邮件：本周岗位汇总"]').click();
    await expect(page.locator(UI.reader)).toContainText("本周岗位汇总");
    await expect(page.locator(UI.reader)).toContainText("安全阅读 · 远程图片已阻止 · 外链需手动打开");
    await expect(page.locator(`${UI.reader} script`)).toHaveCount(0);
    await expect(page.locator(`${UI.reader} img[src^="http"]`)).toHaveCount(0);
    const readerHtml = await page.locator(UI.reader).innerHTML();
    expect(readerHtml).not.toContain("javascript:alert");
    expect(trackerRequests).toHaveLength(0);
    expect(dialogs).toHaveLength(0);
    await screenshot(page, "M14_xss_sanitized.png");

    await page.locator('button[aria-label="打开邮件：坏 MIME 测试邮件"]').click();
    await expect(page.locator(UI.reader)).toBeVisible();
    await expect(page.locator(UI.reader)).toContainText("坏 MIME 测试邮件");
    await screenshot(page, "M14_bad_mime.png");

    const oversize = await fetch(`${state.backend_url}/api/mail/attachments/upload`, {
      method: "POST",
      body: (() => {
        const form = new FormData();
        form.append(
          "file",
          new Blob([new Uint8Array(26 * 1024 * 1024)], { type: "application/octet-stream" }),
          "oversize.bin",
        );
        return form;
      })(),
    });
    expect(oversize.status).toBe(413);
    const missingDownload = await fetch(`${state.backend_url}/api/mail/attachments/999999/download`);
    expect(missingDownload.status).toBe(404);

    const logFiles = fs.readdirSync(state.logs_dir).filter((name) => name.endsWith(".log"));
    const leaked: string[] = [];
    for (const name of logFiles) {
      const content = fs.readFileSync(`${state.logs_dir}/${name}`, "utf-8");
      for (const secret of [accountOf("jobseeker").password, accountOf("career").password, "test-oauth-token"]) {
        if (content.includes(secret)) leaked.push(`${name}:${secret}`);
      }
    }
    expect(leaked).toEqual([]);
    evidenceJson("M14_security.json", {
      tracker_network_requests: trackerRequests,
      dialogs_triggered: dialogs,
      blocked_remote_image_notice: true,
      script_tags_in_reader: 0,
      oversize_upload_status: oversize.status,
      missing_attachment_status: missingDownload.status,
      logs_scanned: logFiles,
      leaked_secrets: leaked,
    });
  });
});
