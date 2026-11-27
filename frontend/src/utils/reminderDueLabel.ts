// SPDX-License-Identifier: Apache-2.0
/**
 * 提醒倒计时胶囊的文案：把后端下发的**结构化天数**按当前界面语言组合出来。
 *
 * ## 为什么不直接用 `due_label`
 *
 * 后端 `/api/reminders/upcoming` 会同时下发 `days_until`（整数）与 `due_label`
 * （后端拼好的中文，如「已逾期 1 天」「今天」「2 天后」）。`due_label` 只为兼容旧前端和
 * 其它调用方保留：直接渲染它，英文界面里这一颗 Tag 会是全屏唯一的中文。
 *
 * ## 为什么回退到 `due_label`
 *
 * `days_until` 是后加的字段：旧后端（或旧测试数据）没有它。此时宁可露出后端给的中文，
 * 也不要渲染一个空胶囊——空 Tag 会让"什么时候到期"这条信息彻底消失。
 *
 * ## 逾期三档（#06）
 *
 * `days_until` 只知道"差几天"：刚过 10 分钟也会被说成「已逾期 1 天」。后端另发
 * `overdue_minutes`（与 `days_until` 同一个 `now` 计算），逾期分支按分钟分三档：
 * <60 分钟 → 分钟；<1440 分钟（24 小时）→ 小时；否则仍按天。拿不到分钟数时退回天数档，
 * 不猜。
 */
import { t } from "../i18n";

/** 逾期分钟数低于此值按分钟说；达到此值按小时说。 */
const OVERDUE_HOURS_MINUTES = 60;
/** 逾期分钟数达到此值（24 小时）按天说。 */
const OVERDUE_DAYS_MINUTES = 1440;

/**
 * 把 `days_until` 翻成当前语言的倒计时文案。
 *
 * @param daysUntil 后端给的结构化倒计时：负数=逾期天数，0=今天，1=明天，N=N 天后。
 *   缺失（旧后端）或不是有限数时按 `fallback` 处理。
 * @param fallback 拿不到结构化天数时显示的文案，通常是后端下发的 `due_label`。
 * @param overdueMinutes 逾期分钟数（未逾期为 0/缺省）；仅逾期分支使用，用于分钟/小时档。
 * @returns 当前界面语言下的倒计时文案。
 */
export function reminderDueLabel(
  daysUntil: number | null | undefined,
  fallback: string,
  overdueMinutes?: number | null,
): string {
  if (typeof daysUntil !== "number" || !Number.isFinite(daysUntil)) return fallback;
  // 后端只发整数；下游若给出小数，截断比渲染「In 1.5 days」更像人话。
  const days = Math.trunc(daysUntil);
  if (days < 0) {
    const minutes =
      typeof overdueMinutes === "number" && Number.isFinite(overdueMinutes) && overdueMinutes > 0
        ? overdueMinutes
        : 0;
    if (minutes > 0) {
      if (minutes < OVERDUE_HOURS_MINUTES) {
        return t("homePage.reminders.due.overdueMinutes", { minutes });
      }
      if (minutes < OVERDUE_DAYS_MINUTES) {
        return t("homePage.reminders.due.overdueHours", {
          hours: Math.trunc(minutes / OVERDUE_HOURS_MINUTES),
        });
      }
    }
    return t("homePage.reminders.due.overdue", { days: -days });
  }
  if (days === 0) return t("homePage.reminders.due.today");
  if (days === 1) return t("homePage.reminders.due.tomorrow");
  return t("homePage.reminders.due.inDays", { days });
}
