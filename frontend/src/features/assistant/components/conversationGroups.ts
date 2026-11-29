// SPDX-License-Identifier: Apache-2.0
/**
 * 侧栏分组的纯函数（条目 34 / L-12）。
 *
 * 分组从 L-12 起有注册表：它既能由 `group_name` 派生，也能是一个还没有会话的空组。
 * 本文件只做聚合、排序与本地折叠状态的读写；空组由调用方把注册表的行传进来合并，
 * 不在调用点去重（同一段会话同时出现在「最近」和它的组里是有意行为）。
 */
import type { AssistantConversationBrief, AssistantConversationGroupRow } from "../../../types";
import { t } from "../../../i18n";
import { parseServerTime } from "../../../utils/serverTime";

const COLLAPSED_KEY = "assistant.sidebar.groups.collapsed.v1";
const RECENT_EXPANDED_KEY = "assistant.sidebar.recent.expanded.v1";

export interface ConversationGroup {
  name: string;
  items: AssistantConversationBrief[];
  /** 组内最新的 `updated_at`（组排序依据；不是组内第一行的 pinned 时间）。 */
  latest: string;
  /** 注册表给的会话数；空组为 0（与会话软删无关的「组还在」信号）。 */
  count: number;
  /** 没有会话的组：展开区显示空态与「在此组新建对话」。 */
  empty: boolean;
}

/**
 * 后端 `updated_at` 是不带时区的 UTC 串：裸 `new Date()` 会按设备时区解释，
 * 在东八区会凭空多出 8 小时，所以统一走 `parseServerTime`（无偏移量时补 `Z`）。
 */
function stamp(value: string): number {
  const parsed = parseServerTime(value)?.getTime() ?? Number.NaN;
  return Number.isNaN(parsed) ? 0 : parsed;
}

/** 按 `group_name` 聚合，并合并注册表里的空组；组按最新活动倒序，组内保留后端原顺序。 */
export function groupConversations(
  conversations: AssistantConversationBrief[],
  groupRows: AssistantConversationGroupRow[] = [],
): ConversationGroup[] {
  const buckets = new Map<string, AssistantConversationBrief[]>();
  for (const conversation of conversations) {
    const name = conversation.group_name.trim();
    if (!name) continue;
    const bucket = buckets.get(name);
    if (bucket) bucket.push(conversation);
    else buckets.set(name, [conversation]);
  }
  const registered = new Map(groupRows.map((row) => [row.name.trim(), row.count]));
  for (const name of registered.keys()) {
    if (name && !buckets.has(name)) buckets.set(name, []);
  }
  return [...buckets.entries()]
    .map(([name, items]) => ({
      name,
      items,
      latest: items.reduce(
        (latest, item) => (stamp(item.updated_at) > stamp(latest) ? item.updated_at : latest),
        items[0]?.updated_at ?? "",
      ),
      count: items.length || registered.get(name) || 0,
      empty: items.length === 0,
    }))
    .sort((left, right) => stamp(right.latest) - stamp(left.latest));
}

/** 置顶区：按 `updated_at` 倒序；置顶会话只在这里出现一次，不重复进最近区。 */
export function pinnedConversations(
  conversations: AssistantConversationBrief[],
): AssistantConversationBrief[] {
  return conversations
    .filter((conversation) => conversation.pinned)
    .sort((left, right) => stamp(right.updated_at) - stamp(left.updated_at));
}

/** 最近区按 `updated_at` 倒序取前 N 条；「查看更多」原位展开后返回全部。 */
export function recentConversations(
  conversations: AssistantConversationBrief[],
  expanded: boolean,
  limit = 8,
): AssistantConversationBrief[] {
  const newestFirst = conversations
    .filter((conversation) => !conversation.pinned)
    .sort((left, right) => stamp(right.updated_at) - stamp(left.updated_at));
  return expanded ? newestFirst : newestFirst.slice(0, limit);
}

/** 单行右侧的相对时间；一周以前退到 `MM-DD`。 */
export function relativeConversationTime(iso: string, now = Date.now()): string {
  const then = stamp(iso);
  if (!then) return "";
  const minutes = Math.floor(Math.max(0, now - then) / 60_000);
  if (minutes < 1) return t("assistantUi.sidebar.time.justNow");
  if (minutes < 60) return t("assistantUi.sidebar.time.minutes", { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t("assistantUi.sidebar.time.hours", { count: hours });
  const days = Math.floor(hours / 24);
  if (days <= 7) return t("assistantUi.sidebar.time.days", { count: days });
  const date = new Date(then);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${month}-${day}`;
}

/**
 * 折叠组名单；`null` = 从未改过（默认所有组折叠）。返回空数组表示用户主动全部展开，
 * 两者必须区分，否则刷新后又回到「全折叠」。
 */
export function loadCollapsedGroups(storage: Storage = window.localStorage): string[] | null {
  try {
    const raw = storage.getItem(COLLAPSED_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return null;
  }
}

export function saveCollapsedGroups(names: string[], storage: Storage = window.localStorage): void {
  try {
    storage.setItem(COLLAPSED_KEY, JSON.stringify(names));
  } catch {
    // 本地单用户偏好：存不下只影响下次展开状态，不影响分组数据。
  }
}

export function loadRecentExpanded(storage: Storage = window.localStorage): boolean {
  try {
    return storage.getItem(RECENT_EXPANDED_KEY) === "1";
  } catch {
    return false;
  }
}

export function saveRecentExpanded(
  expanded: boolean,
  storage: Storage = window.localStorage,
): void {
  try {
    storage.setItem(RECENT_EXPANDED_KEY, expanded ? "1" : "0");
  } catch {
    // 同上。
  }
}
