// SPDX-License-Identifier: Apache-2.0
/**
 * 求职统计 V5 的纯展示格式化函数（不依赖 React、不读全局状态）。
 *
 * 口径与后端 `/api/analytics/dashboard` 一一对应：比率分母为 0 时不画假精度，
 * 一律回退 `—`；样本不足的标记由调用方按 `small_sample` 处理。
 */

/** 分子 / 分母 → 一位小数百分比文本；分母为 0 或非数字时回退 `—`。 */
export function ratioText(numerator: number, denominator: number): string {
  if (!denominator || !Number.isFinite(numerator) || !Number.isFinite(denominator)) return "—";
  return `${+((numerator * 100) / denominator).toFixed(1)}%`;
}

/** 圆环进度：0..100，分母为 0 时取 0（不画空环）。 */
export function ringProgress(numerator: number, denominator: number): number {
  if (!denominator) return 0;
  return Math.min(100, (numerator / denominator) * 100);
}

/** 中位天数：`null` / 缺省表示无可比样本，调用方显示 `—`；单位由语言包拼。 */
export function daysText(days: number | null | undefined): string {
  return days == null ? "—" : String(days);
}

/** 趋势环比：与上一条记录相比，持平 / 多 / 少 N 条；第一条没有上一条则返回 null。 */
export function trendDiff(
  current: number,
  previous: number | null,
): { kind: "flat" | "up" | "down"; delta: number } | null {
  if (previous === null) return null;
  const delta = current - previous;
  if (delta === 0) return { kind: "flat", delta: 0 };
  return { kind: delta > 0 ? "up" : "down", delta: Math.abs(delta) };
}

/** 本周（周一 00:00 起算）的周一 / 周日日期序号，用于周目标弹窗的文案区间。 */
export function currentWeekRange(now: Date = new Date()): { monday: number; sunday: number } {
  const day = now.getDay(); // 0 = 周日 … 6 = 周六
  const offsetToMonday = (day + 6) % 7;
  const monday = new Date(now);
  monday.setDate(now.getDate() - offsetToMonday);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return { monday: monday.getDate(), sunday: sunday.getDate() };
}

/** 阶段四色槽位（与原型环/条/耗时行一一对应），CSS 变量在 `.rv` 上定义。 */
export const TONE_VARS = [
  "--rf-analytics-blue",
  "--rf-analytics-teal",
  "--rf-analytics-purple",
  "--rf-analytics-green",
] as const;

/** 环/阶段中心图标路径（24×24 线性图标），顺序与阶段四色槽位一致。 */
export const STAGE_ICON_PATHS = [
  "M4 5h16v11H4z M8 9h5M8 12h3 M8 20h8M12 16v4",
  "M6 5H4v16h16V5h-2M9 3h6v4H9z M8 13l3 3 5-6",
  "M4 17l-1 4 5-2h8a6 6 0 0 0 6-6V9a6 6 0 0 0-6-6H8a6 6 0 0 0-6 6v3q0 3 2 5zM8 10h8M8 14h5",
  "M3 7h18v13H3zM8 7V4h8v3 M3 11l9 3 9-3 M12 13v3",
] as const;
