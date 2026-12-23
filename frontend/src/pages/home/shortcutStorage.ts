// SPDX-License-Identifier: Apache-2.0
/**
 * 首页快捷入口的**自定义网站链接**存储与校验（ISSUE-016）。
 *
 * - 内置入口仍走旧键 `rf.home.shortcuts`（`string[]` 路由 key），互不影响；
 * - 自定义链接独立存在 `rf.home.shortcuts.custom`，本地保存、按设备各自存；
 * - 读取时逐项校验并过滤非法项，JSON 损坏 / 缺省回退空数组。
 */

/** 自定义链接条目：名称原样显示（不翻译），URL 必须是 http/https。 */
export interface CustomShortcut {
  id: string;
  label: string;
  url: string;
}

export const CUSTOM_SHORTCUT_STORAGE_KEY = "rf.home.shortcuts.custom";
/** 自定义链接最多 12 条，防首页过长与 localStorage 无界。 */
export const MAX_CUSTOM_SHORTCUTS = 12;
/** 名称最长 20 个字符。 */
export const MAX_LABEL_CHARS = 20;
/** 网址长度上限。 */
export const MAX_URL_CHARS = 2048;

/** 生成稳定 id；`crypto.randomUUID` 不可用时退回时间戳 + 序号。 */
export function generateCustomShortcutId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `c-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * 规范化网址：去首尾空白；无协议头自动补 `https://`；只接受 `http:` / `https:`，
 * 必须有主机名；超长判非法。返回规范化后的 URL，非法时返回 `null`。
 */
export function normalizeShortcutUrl(raw: string): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed || trimmed.length > MAX_URL_CHARS) return null;
  // 自带协议头但不是 http/https：直接拒绝，不要补 https 把它伪装成合法网址。
  const schemeMatch = /^([a-z][a-z0-9+.-]*):/i.exec(trimmed);
  if (schemeMatch && schemeMatch[1] !== "http" && schemeMatch[1] !== "https") return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (!parsed.hostname) return null;
    parsed.hostname = parsed.hostname.toLowerCase();
    // 根路径尾斜杠归一，避免 `example.com/` 与 `example.com` 被当成两条。
    const normalized = parsed.pathname === "/" ? parsed.origin : parsed.toString();
    return normalized;
  } catch {
    return null;
  }
}

/** 读取已保存的自定义链接；非法项过滤，损坏 JSON / 缺省回退 `[]`。 */
export function loadCustomShortcuts(): CustomShortcut[] {
  try {
    const raw = localStorage.getItem(CUSTOM_SHORTCUT_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is CustomShortcut => {
        if (typeof entry !== "object" || entry === null) return false;
        const record = entry as Record<string, unknown>;
        return (
          typeof record.id === "string" &&
          typeof record.label === "string" &&
          typeof record.url === "string" &&
          normalizeShortcutUrl(record.url) !== null
        );
      })
      .map((entry) => ({
        id: entry.id,
        label: entry.label.trim(),
        url: normalizeShortcutUrl(entry.url) ?? "",
      }))
      .filter((entry) => entry.label !== "" && entry.url !== "");
  } catch {
    return [];
  }
}

/** 写回自定义链接（调用方先完成校验）。 */
export function saveCustomShortcuts(links: readonly CustomShortcut[]): void {
  localStorage.setItem(CUSTOM_SHORTCUT_STORAGE_KEY, JSON.stringify(links));
}

/** 单行校验结果：`ok` 为 false 时 `issue` 指向要提示的字段。 */
export interface CustomShortcutDraftIssue {
  ok: boolean;
  issue: "label" | "url" | "dup" | null;
}

/**
 * 校验一条草稿：名称必填且 ≤20 字；网址合法；与同批其它条目不重复（按规范化 URL）。
 * `existing` 为弹窗内其它草稿，用于判重。
 */
export function validateCustomShortcut(
  draft: CustomShortcut,
  existing: readonly CustomShortcut[],
): CustomShortcutDraftIssue {
  const label = draft.label.trim();
  if (label.length === 0 || label.length > MAX_LABEL_CHARS) {
    return { ok: false, issue: "label" };
  }
  const normalized = normalizeShortcutUrl(draft.url);
  if (!normalized) return { ok: false, issue: "url" };
  const duplicated = existing.some((other) => {
    if (other.id === draft.id) return false;
    return normalizeShortcutUrl(other.url) === normalized;
  });
  if (duplicated) return { ok: false, issue: "dup" };
  return { ok: true, issue: null };
}
