// SPDX-License-Identifier: Apache-2.0
/**
 * Q10「登录保持」的前端契约：状态读取、四个开关、立即保存登录、立即保活。
 *
 * 响应里**没有 Cookie / token 值**：只有布尔、时刻、结果码与剩余天数。前端也不做
 * 任何本地持久化——开关状态始终以后端为准。
 */
import { request } from "./client";

export type KeepaliveDays = 30 | 90 | 365;
/** 空串 = 还没执行过；其余与后端结果码逐字一致。 */
export type KeepaliveResult = "" | "ok" | "login_required" | "captcha" | "error" | "unknown";
export type KeepaliveTrigger = "auto" | "manual";

export interface CookieKeepaliveState {
  enabled: boolean;
  days: number;
  /** 功能首次真正生效的时刻（ISO）；空串 = 还没生效过。 */
  first_effective_at: string;
}

export interface CredentialExpiry {
  days_left: number | null;
  as_of: string;
  /** true = 浏览器正在运行、刚刚读到的实时值；false = 最近一次记录里的旧值。 */
  live: boolean;
}

export interface BossKeepaliveState {
  enabled: boolean;
  auto_launch: boolean;
  last_at: string;
  last_result: KeepaliveResult;
  /** 最近一次结果的脱敏短原因（ISSUE-007 B）；空串 = 旧记录 / 未记录。 */
  last_reason: string;
  /** 下次到期时刻（ISO）；关闭或从未执行过时为 null。 */
  due: string | null;
  browser_running: boolean;
  credential: CredentialExpiry;
}

export interface KeepaliveHistoryItem {
  at: string;
  result: KeepaliveResult;
  trigger: KeepaliveTrigger;
  duration_ms: number;
  days_left: number | null;
  /** 脱敏短原因（ISSUE-007 B）；空串 = 旧记录 / 未记录。 */
  reason: string;
}

export interface LoginKeepaliveState {
  cookie: CookieKeepaliveState;
  boss: BossKeepaliveState;
  /** 最近 20 条，新的在前。 */
  history: KeepaliveHistoryItem[];
}

export interface LoginKeepaliveUpdate {
  cookie_enabled?: boolean;
  cookie_days?: KeepaliveDays;
  boss_enabled?: boolean;
  auto_launch?: boolean;
}

export interface CookieSaveResult {
  scanned: number;
  promoted: number;
  skipped: number;
  failed: number;
  /** 只带 `域名|名字`，不带值。 */
  names: string[];
  state: LoginKeepaliveState;
}

export function getLoginKeepalive(): Promise<LoginKeepaliveState> {
  return request("/apply/login-keepalive");
}

export function updateLoginKeepalive(payload: LoginKeepaliveUpdate): Promise<LoginKeepaliveState> {
  return request("/apply/login-keepalive", { method: "PUT", body: JSON.stringify(payload) });
}

/**
 * 立即保存/续期当前登录。浏览器没开时后端会**后台拉起**（冷启动 + 页面就绪可能超过
 * 30s 的 task 预算），所以走 600s 档。
 */
export function saveLoginCookies(): Promise<CookieSaveResult> {
  return request("/apply/login-keepalive/save-cookies", { method: "POST", budget: "upload" });
}

/** 立即保活一次：结果可能是 ok / login_required / captcha / error / unknown。 */
export function runLoginKeepalive(): Promise<LoginKeepaliveState> {
  return request("/apply/login-keepalive/run", { method: "POST", budget: "upload" });
}
