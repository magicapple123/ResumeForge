// SPDX-License-Identifier: Apache-2.0
/**
 * 侧栏分组的纯函数（条目 34）。
 *
 * 分组**不是**实体表：它只是 `group_name` 的派生视图。所以这里只做聚合、排序与
 * 本地折叠状态的读写，不引接口、不建组表；同一段会话会同时出现在「最近」和它的组里，
 * 这是时间视图与主题视图各管一边的有意行为（不要在调用点去重）。
 */
import type { AssistantConversationBrief } from "../../../types";
import { t } from "../../../i18n";

const COLLAPSED_KEY = "assistant.sidebar.groups.collapsed.v1";
const RECENT_EXPANDED_KEY = "assistant.sidebar.recent.expanded.v1";

export interface ConversationGroup {
  name: string;
  items: AssistantConversationBrief[];
  /** 组内最新的 `updated_at`（组排序依据；不是组内第一行的 pinned 时间）。 */
  latest: string;
}

function stamp(value: string): number {
  const parsed = new Date(value).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

/** 按 `group_name` 聚合；组按组内最新会话倒序，组内保留后端原顺序。 */
export function groupConversations(
  conversations: AssistantConversationBrief[],
): ConversationGroup[] {
  const buckets = new Map<string, AssistantConversationBrief[]>();
  for (const conversation of conversations) {
    const name = conversation.group_name.trim();
    if (!name) continue;
    const bucket = buckets.get(name);
    if (bucket) bucket.push(conversation);
    else buckets.set(name, [conversation]);
  }
  return [...buckets.entries()]
    .map(([name, items]) => ({
      name,
      items,
      latest: items.reduce(
        (latest, item) => (stamp(item.updated_at) > stamp(latest) ? item.updated_at : latest),
        items[0]?.updated_at ?? "",
      ),
    }))
    .sort((left, right) => stamp(right.latest) - stamp(left.latest));
}

/** 最近区按 `updated_at` 倒序取前 N 条；「查看更多」原位展开后返回全部。 */
export function recentConversations(
  conversations: AssistantConversationBrief[],
  expanded: boolean,
  limit = 8,
): AssistantConversationBrief[] {
  const newestFirst = [...conversations].sort(
    (left, right) => stamp(right.updated_at) - stamp(left.updated_at),
  );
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
