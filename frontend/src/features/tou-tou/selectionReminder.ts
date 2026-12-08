// SPDX-License-Identifier: Apache-2.0
/**
 * 划词「加提醒」的预填规则（清单 #13C）。
 *
 * 两件事，都是纯函数（可脱离浏览器与 React 测）：
 * - 标题：选中文本的第一行截到 40 字；
 * - 时间：从文本里**找得到**才填，找不到就返回 `null` —— 绝不塞一个猜出来的时刻。
 *   弹窗拿到 `null` 时会留空并提示「请选择时间」，让用户自己选。
 *
 * 与邮件中心的 `parseCalendarInvite` 职责不同：那个解析 ICS 结构，这里只认正文里
 * 写成人话的时刻（如「12-09 16:00」「12月9日 16:00」）。两者不要硬套在一起。
 */

/** 标题最多留 40 字（弹窗里一眼能看完，也足够当作提醒名）。 */
export const REMINDER_TITLE_MAX = 40;

/** 选中文本的第一行，截到 40 字；空文本给空串（由弹窗再做必填校验）。 */
export function suggestReminderTitle(text: string): string {
  const firstLine = text.split(/\r?\n/u)[0]?.trim() ?? "";
  return firstLine.slice(0, REMINDER_TITLE_MAX);
}

interface Parts {
  year?: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const YEAR_PREFIXED = [
  // 2026-12-09 16:00 / 2026/12/09 16:00 / 2026-12-09T16:00
  /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})[T\s]+(\d{1,2}):(\d{2})/u,
];

const MONTH_DAY = [
  // 12-09 16:00 / 12/09 16:00（年份用当前年，见 `parseReminderTime`）
  /(?<!\d)(\d{1,2})[-/](\d{1,2})\s+(\d{1,2}):(\d{2})/u,
  // 12月9日 16:00（**必须带时刻**：只写"12月9日"时给个默认 9 点就是瞎猜）
  /(\d{1,2})月(\d{1,2})日\s*(\d{1,2}):(\d{2})/u,  // i18n-ok: 自然语言时间解析的中文词元（数据，不是界面文案）
];

const CLOCK_ONLY = [/(?<!\d)(\d{1,2}):(\d{2})(?!\d)/u, /(\d{1,2})点(?:(\d{1,2})分?)?/u];  // i18n-ok: 同上：点/分 是时间表达的词元

function toParts(match: RegExpMatchArray, hasYear: boolean): Parts | null {
  const numbers = match.slice(1).map((value) => (value === undefined ? Number.NaN : Number(value)));
  if (hasYear) {
    const [year, month, day, hour, minute] = numbers;
    if ([year, month, day, hour, minute].some((value) => Number.isNaN(value))) return null;
    return { year, month, day, hour, minute };
  }
  // 不带年份的两种写法都必须写全时刻：缺了就返回 null（宁可留空让用户选）。
  const [month, day, hour, minute] = numbers;
  if ([month, day, hour, minute].some((value) => Number.isNaN(value))) return null;
  return { month, day, hour, minute };
}

function isValid(parts: Parts): boolean {
  if (parts.month < 1 || parts.month > 12) return false;
  if (parts.day < 1 || parts.day > 31) return false;
  if (parts.hour < 0 || parts.hour > 23) return false;
  if (parts.minute < 0 || parts.minute > 59) return false;
  return true;
}

function build(parts: Parts, now: Date): Date | null {
  if (!isValid(parts)) return null;
  const year = parts.year ?? now.getFullYear();
  const date = new Date(year, parts.month - 1, parts.day, parts.hour, parts.minute, 0, 0);
  // JS 会把 2 月 31 日滚到 3 月：滚动过就不是用户写的那个日子，判为解析失败。
  if (date.getMonth() !== parts.month - 1 || date.getDate() !== parts.day) return null;
  return date;
}

/**
 * 从选中文本里解析一个提醒时刻；解析不出返回 `null`。
 *
 * 只有「日期 + 时刻」或「只有时刻」两种形态会成功：
 * - 只写了时刻（如「16:00」）→ 今天这个点；已经过了就顺延到明天（界面上看得见，可改）；
 * - 只写了月日（如「12-09 16:00」）→ 当前年；已经过去了就顺延到明年（跨年提醒）。
 *
 * 这两条顺延规则是**明确的**、用户能在弹窗里一眼看到并改；除此之外不做任何猜测。
 */
export function parseReminderTime(text: string, now: Date = new Date()): Date | null {
  const source = text.trim();
  if (!source) return null;

  for (const pattern of YEAR_PREFIXED) {
    const match = source.match(pattern);
    if (!match) continue;
    const parts = toParts(match, true);
    // 认出了"日期 + 时刻"的形状却没解析成功（如 2 月 31 日、25 点）：判为失败，
    // **不要**再退到"只认时刻"那条分支，否则会拿正文里的一个时刻去凑今天。
    return parts ? build(parts, now) : null;
  }

  for (const pattern of MONTH_DAY) {
    const match = source.match(pattern);
    if (!match) continue;
    const parts = toParts(match, false);
    if (!parts) return null;
    const date = build(parts, now);
    if (!date) return null;
    return date.getTime() >= now.getTime()
      ? date
      : build({ ...parts, year: now.getFullYear() + 1 }, now);
  }

  for (const pattern of CLOCK_ONLY) {
    const match = source.match(pattern);
    if (!match) continue;
    const hour = Number(match[1]);
    const minute = match[2] === undefined ? 0 : Number(match[2]);
    const parts: Parts = {
      month: now.getMonth() + 1,
      day: now.getDate(),
      hour,
      minute,
    };
    if (!isValid(parts)) return null;
    const today = build({ ...parts, year: now.getFullYear() }, now);
    if (!today) return null;
    if (today.getTime() >= now.getTime()) return today;
    const tomorrow = new Date(today.getTime());
    tomorrow.setDate(tomorrow.getDate() + 1);
    return tomorrow;
  }

  return null;
}
