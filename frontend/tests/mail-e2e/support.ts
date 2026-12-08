import fs from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

/**
 * 邮件中心 E2E 共享工具（子 Agent D）。
 *
 * 环境由 scripts/mail_evidence/start_services.py 编排；它把端口、控制面令牌、
 * 种子数据写进 state JSON，并通过 MAIL_E2E_STATE 传进来。用例只读 state 文件，
 * 不假设任何固定端口。
 */

export interface HarnessAccount {
  key: string;
  address: string;
  display_name: string;
  password: string;
  oauth_token: string;
  imap_credentials: [string, string];
}

export interface HarnessState {
  root: string;
  backend_url: string;
  frontend_url: string;
  control_url: string;
  control_token: string;
  imap: { host: string; port: number } | null;
  smtp: { host: string; port: number } | null;
  accounts: HarnessAccount[];
  db_path: string;
  data_dir: string;
  evidence_dir: string;
  screenshots_dir: string;
  logs_dir: string;
  pids: { backend: number | null; frontend: number | null };
}

const stateFile = process.env.MAIL_E2E_STATE;
if (!stateFile) {
  throw new Error(
    "缺少 MAIL_E2E_STATE。请用 backend/.venv/Scripts/python.exe scripts/mail_evidence/start_services.py e2e 运行本套 E2E。",
  );
}

export const state: HarnessState = JSON.parse(fs.readFileSync(stateFile, "utf-8")) as HarnessState;
export const screenshotsDir = process.env.MAIL_E2E_SCREENSHOTS_DIR ?? state.screenshots_dir;
export const logsDir = process.env.MAIL_E2E_LOGS_DIR ?? state.logs_dir;

export function accountOf(key: "jobseeker" | "career"): HarnessAccount {
  const found = state.accounts.find((item) => item.key === key);
  if (!found) throw new Error(`state 里没有测试账户：${key}`);
  return found;
}

export async function control<T = unknown>(route: string, body?: unknown): Promise<T> {
  const response = await fetch(`${state.control_url}${route}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "X-Mail-E2E-Token": state.control_token,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`控制面 ${route} 失败（${response.status}）：${text}`);
  }
  return (text ? JSON.parse(text) : {}) as T;
}

export interface MessageRow {
  uid: number;
  flags: string[];
  internal_date: string;
  size: number;
  subject: string;
  message_id: string;
}

export async function remoteMessages(
  account: "jobseeker" | "career",
  folder = "INBOX",
): Promise<MessageRow[]> {
  const payload = await control<{ messages: MessageRow[] }>(
    `/remote/messages?account=${account}&folder=${encodeURIComponent(folder)}`,
  );
  return payload.messages;
}

export async function remoteFlags(
  account: "jobseeker" | "career",
  folder: string,
  uid: number,
  add: string[] = [],
  remove: string[] = [],
): Promise<string[]> {
  const payload = await control<{ flags: string[] }>("/remote/flags", { account, folder, uid, add, remove });
  return payload.flags;
}

export async function sqlRows<T = Record<string, unknown>>(sql: string): Promise<T[]> {
  const payload = await control<{ columns: string[]; rows: unknown[][] }>("/db/query", { sql });
  return payload.rows.map((row) => {
    const record: Record<string, unknown> = {};
    payload.columns.forEach((column, index) => {
      record[column] = row[index];
    });
    return record as T;
  });
}

export function evidenceText(name: string, content: string): string {
  fs.mkdirSync(logsDir, { recursive: true });
  const target = path.join(logsDir, name);
  fs.writeFileSync(target, content, "utf-8");
  return target;
}

export function evidenceJson(name: string, data: unknown): string {
  return evidenceText(name, `${JSON.stringify(data, null, 2)}\n`);
}

export async function screenshot(page: { screenshot: (options: { path: string; fullPage?: boolean }) => Promise<unknown> }, name: string): Promise<string> {
  fs.mkdirSync(screenshotsDir, { recursive: true });
  const target = path.join(screenshotsDir, name);
  await page.screenshot({ path: target });
  return target;
}

export async function poll<T>(fn: () => Promise<T>, predicate: (value: T) => boolean, options: { timeoutMs?: number; intervalMs?: number; label?: string } = {}): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 60_000;
  const intervalMs = options.intervalMs ?? 500;
  const deadline = Date.now() + timeoutMs;
  let lastValue: T | undefined;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      lastValue = await fn();
      if (predicate(lastValue)) return lastValue;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(
    `轮询超时（${options.label ?? "poll"}）：last=${JSON.stringify(lastValue)} error=${String(lastError)}`,
  );
}

export function localAccountPayload(key: "jobseeker" | "career") {
  const account = accountOf(key);
  if (!state.imap || !state.smtp) throw new Error("state 缺少本地 IMAP/SMTP 端口");
  return {
    provider: "imap" as const,
    email_address: account.address,
    display_name: account.display_name,
    label: "",
    auth_type: "password" as const,
    password: account.password,
    remember: true,
    first_sync_days: 90,
    settings: {
      imap_host: state.imap.host,
      imap_port: state.imap.port,
      imap_security: "none" as const,
      smtp_host: state.smtp.host,
      smtp_port: state.smtp.port,
      smtp_security: "none" as const,
    },
  };
}

// ---------------------------------------------------------------------------
// 真实后端 API 封装（用例里的数据准备与 SQLite/API 断言都走真实 HTTP）
// ---------------------------------------------------------------------------

export interface MailAccountRow {
  id: number;
  provider: string;
  email_address: string;
  display_name: string;
  label: string;
  auth_type: string;
  status: string;
  storage: string;
  has_secret: boolean;
  message_count: number;
  unread_count: number;
  last_sync_at: string | null;
  last_sync_error: string;
  settings: {
    imap_host: string;
    imap_port: number;
    imap_security: string;
    smtp_host: string;
    smtp_port: number;
    smtp_security: string;
  };
}

export interface MailMessageItem {
  id: number;
  thread_id: number | null;
  account: { id: number; email_address: string; display_name: string; label: string };
  folder_role: string;
  subject: string;
  snippet: string;
  from_name: string;
  from_address: string;
  received_at: string;
  is_read: boolean;
  is_starred: boolean;
  is_sent: boolean;
  is_draft: boolean;
  has_attachment: boolean;
  job_related: boolean;
  needs_reply: boolean;
  category: string;
  remote_deleted: boolean;
}

export interface MailMessageList {
  items: MailMessageItem[];
  total: number;
  next_cursor: string | null;
  view: string;
}

export interface MailSyncRun {
  id: number;
  account_id: number;
  trigger: string;
  mode: string;
  status: string;
  trusted: boolean;
  started_at: string;
  finished_at: string | null;
  fetched_count: number;
  updated_count: number;
  deleted_count: number;
  folder_results: Array<Record<string, unknown>>;
  error: string;
}

export interface MailSyncStatus {
  running: boolean;
  run_ids: number[];
  last_run: MailSyncRun | null;
  interval_minutes?: number;
  auto_sync_enabled?: boolean;
  last_sync_at?: string | null;
}

export async function api<T = unknown>(method: string, route: string, body?: unknown): Promise<T> {
  const response = await fetch(`${state.backend_url}${route}`, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`API ${method} ${route} 失败（${response.status}）：${text}`);
  }
  return (text ? JSON.parse(text) : {}) as T;
}

export async function listAccounts(): Promise<MailAccountRow[]> {
  const payload = await api<{ items: MailAccountRow[] }>("GET", "/api/mail/accounts");
  return payload.items;
}

/** 幂等绑定两个虚构账户（真实 API → DPAPI → 本地 IMAP 协议）。 */
export async function ensureAccounts(): Promise<MailAccountRow[]> {
  let accounts = await listAccounts();
  for (const key of ["jobseeker", "career"] as const) {
    const account = accountOf(key);
    if (!accounts.some((row) => row.email_address === account.address)) {
      await api("POST", "/api/mail/accounts", localAccountPayload(key));
      accounts = await listAccounts();
    }
  }
  return accounts;
}

export async function startSync(full: boolean): Promise<{ run_ids: number[] }> {
  return api<{ run_ids: number[] }>("POST", "/api/mail/sync", { account_ids: [], full });
}

export function syncStatus(): Promise<MailSyncStatus> {
  return api<MailSyncStatus>("GET", "/api/mail/sync/status");
}

export async function waitSyncIdle(timeoutMs = 180_000): Promise<MailSyncStatus> {
  return poll(() => syncStatus(), (value) => !value.running, {
    timeoutMs,
    intervalMs: 700,
    label: "sync idle",
  });
}

/** 完整同步（trusted 快照）：外部删除/标志对账只能由它完成。 */
export async function fullSync(): Promise<MailSyncStatus> {
  await startSync(true);
  return waitSyncIdle();
}

/** 等一次"新"同步结束（界面点同步后不知道 run_id，按 last_run.id 变化判定）。 */
export async function waitForNewRun(
  previousRunId: number | null,
  timeoutMs = 180_000,
): Promise<MailSyncStatus> {
  return poll(
    () => syncStatus(),
    (value) => !value.running && value.last_run !== null && value.last_run.id !== previousRunId,
    { timeoutMs, intervalMs: 700, label: "new sync run" },
  );
}

/** multipart 上传（外部简历 / 设备文件），走真实 HTTP 接口。 */
export async function uploadMultipart<T>(
  route: string,
  filename: string,
  content: Uint8Array,
  contentType: string,
  fields: Record<string, string> = {},
): Promise<T> {
  const form = new FormData();
  form.append("file", new Blob([content as BlobPart], { type: contentType }), filename);
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  const response = await fetch(`${state.backend_url}${route}`, { method: "POST", body: form });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`上传 ${route} 失败（${response.status}）：${text}`);
  }
  return (text ? JSON.parse(text) : {}) as T;
}

/** 生成一份最小但结构合法的 PDF（外部简历上传会真的解析它）。 */
export function minimalPdf(line = "ResumeForge E2E external resume"): Uint8Array {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${line.length + 28} >>\nstream\nBT /F1 12 Tf 72 720 Td (${line}) Tj ET\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((value, index) => {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${value}\nendobj\n`;
  });
  const xrefStart = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) body += `${String(offset).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return new TextEncoder().encode(body);
}

export async function listMessages(
  params: Record<string, string | number | boolean | undefined> = {},
): Promise<MailMessageList> {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) search.set(key, String(value));
  }
  const query = search.toString();
  return api<MailMessageList>("GET", `/api/mail/messages${query ? `?${query}` : ""}`);
}

export async function getMessage(id: number): Promise<Record<string, unknown>> {
  return api<Record<string, unknown>>("GET", `/api/mail/messages/${id}`);
}

export async function findMessage(subjectPart: string): Promise<MailMessageItem> {
  const list = await listMessages({ view: "all", limit: 100 });
  const found = list.items.find((item) => item.subject.includes(subjectPart));
  if (!found) throw new Error(`数据库里找不到主题包含「${subjectPart}」的邮件（total=${list.total}）`);
  return found;
}

/** 首次启动的引导弹窗会挡真实操作：本地应用这层是真实存在的，按用户路径点掉。 */
export async function dismissGuide(page: Page): Promise<void> {
  const guide = page.getByRole("dialog").filter({ hasText: "欢迎使用简历通" });
  const visible = await guide
    .waitFor({ state: "visible", timeout: 4_000 })
    .then(() => true)
    .catch(() => false);
  if (visible) {
    await guide.getByRole("button", { name: /稍后查看/ }).click();
    await guide.waitFor({ state: "hidden", timeout: 10_000 }).catch(() => {});
  }
}

export async function gotoMail(page: Page): Promise<void> {
  await page.goto(`${state.frontend_url}/mail`);
  // 首次访问时 Vite 要现编译 MailPage 的懒加载 chunk，给足冷启动时间。
  await page.locator(".rf-mail-page").waitFor({ state: "visible", timeout: 60_000 });
  await dismissGuide(page);
  await page.waitForLoadState("networkidle");
}

