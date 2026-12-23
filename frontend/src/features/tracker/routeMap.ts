// SPDX-License-Identifier: Apache-2.0
/**
 * 求职线路图（015-03）的纯函数与静态坐标：不依赖 React、不取数。
 *
 * 五站与原型定稿一一对应：横向位置 10/30/50/70/90%，SVG viewBox 高 176，
 * 站点圆心 y = 96/96/70/70/44。渐变 stop 的偏移与站点横向位置对齐，避免
 * 节点颜色与主线渐变错位。
 */
import { FUNNEL_STATUSES } from "../../types";
import type { TrackStatus } from "../../types";
import { daysOverdue } from "./trackDates";

/** 主线五站的静态定义。 */
export interface RouteStationDef {
  status: TrackStatus;
  /** 线路图内横向位置（百分比，0–100）。 */
  x: number;
  /** SVG viewBox 内圆心 y 坐标（viewBox 高 176）。 */
  y: number;
  /** 主线渐变 stop 偏移（与 x 对齐）。 */
  stopOffset: string;
}

export const ROUTE_STATIONS: readonly RouteStationDef[] = [
  { status: "applied", x: 10, y: 96, stopOffset: "10%" },
  { status: "screening", x: 30, y: 96, stopOffset: "30%" },
  { status: "assessment", x: 50, y: 70, stopOffset: "50%" },
  { status: "interview", x: 70, y: 70, stopOffset: "70%" },
  { status: "offer", x: 90, y: 44, stopOffset: "90%" },
];

/** 主线（底轨 + 渐变主线 + 箭头）共用的平滑路径，viewBox 0 0 1000 176。 */
export const ROUTE_LINE_PATH =
  "M23 96H333 Q345 96 352 89L364 77 Q371 70 383 70H733 Q745 70 752 63L764 51 Q771 44 783 44H971";

/** 箭头（Offer 站）的短路径。 */
export const ROUTE_TIP_PATH = "M964 37L972 44L964 51";

/** 卡底的两个非主线筛选：待确认 / 已结束。 */
export const ROUTE_BOTTOM_STATUSES = ["unknown", "rejected"] as const;

/**
 * 主线岗位总数：只合计主线五段（不含 unknown / rejected），与线路图 caption
 * 的「主线岗位 N」口径一致。
 */
export function overallCount(
  statusCounts: Partial<Record<TrackStatus, number>> | undefined,
): number {
  return FUNNEL_STATUSES.reduce((sum, key) => sum + Math.max(0, statusCounts?.[key] ?? 0), 0);
}

/** 截止日期的归类：今天 / 明天 / 昨天 / 逾期 / 未来 / 无日期。 */
export type DueKind = "none" | "today" | "tomorrow" | "yesterday" | "overdue" | "future";

export interface RouteDue {
  kind: DueKind;
  /** MM/DD 短日期；无日期为空串。 */
  shortDate: string;
  /** 距今天数：今天 0、昨天 1、明天 -1；无日期为 -1。 */
  days: number;
}

/**
 * 解析 `next_action_date` 的相对归属。日期口径与 trackDates.ts 一致（本地年月日，
 * 不按 UTC 解析）；非法/空日期返回 `none`，不补造短日期。
 */
export function routeDue(dateText: string, now: Date = new Date()): RouteDue {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText)) {
    return { kind: "none", shortDate: "", days: -1 };
  }
  const days = daysOverdue(dateText, now);
  if (days === -1) return { kind: "none", shortDate: "", days: -1 };
  const shortDate = dateText.slice(5).replace("-", "/");
  if (days === 0) return { kind: "today", shortDate, days };
  if (days === -1) return { kind: "tomorrow", shortDate, days };
  if (days === 1) return { kind: "yesterday", shortDate, days };
  if (days > 1) return { kind: "overdue", shortDate, days };
  return { kind: "future", shortDate, days };
}
