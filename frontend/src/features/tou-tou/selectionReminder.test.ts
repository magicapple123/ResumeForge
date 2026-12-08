// SPDX-License-Identifier: Apache-2.0
/**
 * 「加提醒」的预填规则（清单 #13C）：标题截断与自然语言时间解析。
 *
 * 核心口径：**解析不出就返回 null**（弹窗留空并提示"请选择时间"），绝不猜一个时刻。
 * 只有两种"顺延"是明确写在产品里的：只给时刻且已过 → 明天；只给月日且已过 → 明年。
 */
import { describe, expect, it } from "vitest";
import { REMINDER_TITLE_MAX, parseReminderTime, suggestReminderTitle } from "./selectionReminder";

/** 固定"现在"，避免用例随时钟漂移。 */
const NOW = new Date(2026, 11, 8, 10, 30); // 2026-12-08 10:30 本地时间

describe("提醒标题", () => {
  it("取第一行并截到 40 字", () => {
    expect(suggestReminderTitle("12-09 16:00 一面\n线上")).toBe("12-09 16:00 一面");
    const long = "标".repeat(60);
    expect(suggestReminderTitle(long)).toHaveLength(REMINDER_TITLE_MAX);
  });

  it("空文本给空串（必填校验留给弹窗）", () => {
    expect(suggestReminderTitle("   ")).toBe("");
  });
});

describe("时间解析（认得出来才填）", () => {
  it("完整日期时间：原样采用", () => {
    expect(parseReminderTime("2026-12-09 16:00 一面", NOW)).toEqual(
      new Date(2026, 11, 9, 16, 0),
    );
    expect(parseReminderTime("2027/1/3 09:05", NOW)).toEqual(new Date(2027, 0, 3, 9, 5));
  });

  it("月-日 + 时刻：按当前年补全", () => {
    expect(parseReminderTime("12-09 16:00", NOW)).toEqual(new Date(2026, 11, 9, 16, 0));
    // 中文写法同样认。
    expect(parseReminderTime("12月9日 16:00", NOW)).toEqual(new Date(2026, 11, 9, 16, 0));
  });

  it("月-日已经过去：顺延到明年（跨年提醒）", () => {
    expect(parseReminderTime("01-05 09:00", NOW)).toEqual(new Date(2027, 0, 5, 9, 0));
  });

  it("只有时刻：今天还没到就今天，已经过了就明天", () => {
    expect(parseReminderTime("16:00 记得回电话", NOW)).toEqual(new Date(2026, 11, 8, 16, 0));
    expect(parseReminderTime("09:00", NOW)).toEqual(new Date(2026, 11, 9, 9, 0));
  });

  it("解析不出就返回 null（绝不猜）", () => {
    expect(parseReminderTime("帮我改一下简历的描述", NOW)).toBeNull();
    expect(parseReminderTime("", NOW)).toBeNull();
    // 只写日期不写时刻也算解析不出：给个默认 9 点就是瞎猜。
    expect(parseReminderTime("12月9日", NOW)).toBeNull();
  });

  it("不存在的日期（2 月 31 日）不当成 3 月", () => {
    expect(parseReminderTime("2026-02-31 10:00", NOW)).toBeNull();
  });

  it("越界的时刻不采用", () => {
    expect(parseReminderTime("2026-12-09 25:00", NOW)).toBeNull();
  });
});
