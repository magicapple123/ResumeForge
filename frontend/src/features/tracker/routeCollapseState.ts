// SPDX-License-Identifier: Apache-2.0
/**
 * 线路图折叠状态的本地记忆（ISSUE-021）。
 *
 * 口径：
 * - 存 `localStorage`（键 `resumeforge.tracker.routeCollapsed`），刷新 / 重进求职进度
 *   按上次折叠状态恢复；
 * - 只有明确存过 `"1"` 才折叠；`null` / `"0"` / 任意非法串一律回落默认展开；
 * - 存储不可用（隐私模式 / 配额满）静默降级，本次会话内状态仍生效，不抛错。
 */

export const ROUTE_COLLAPSED_STORAGE_KEY = "resumeforge.tracker.routeCollapsed";

/** 读取折叠状态：缺省 / 非法值 / 存储异常都返回展开（false）。 */
export function loadRouteCollapsed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(ROUTE_COLLAPSED_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

/** 写入折叠状态：`true` 存 `"1"`，其余存 `"0"`；存储不可用静默忽略。 */
export function saveRouteCollapsed(collapsed: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ROUTE_COLLAPSED_STORAGE_KEY, collapsed ? "1" : "0");
  } catch {
    /* 存储不可用：本次会话内 state 仍生效。 */
  }
}
