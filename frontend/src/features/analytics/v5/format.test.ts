// SPDX-License-Identifier: Apache-2.0
/** V5 纯展示格式化函数：零分母不画假精度、趋势环比、本周区间。 */
import { describe, expect, it } from "vitest";
import { currentWeekRange, daysText, ratioText, ringProgress, trendDiff } from "./format";

describe("ratioText", () => {
  it("分子 / 分母格式化为百分比（整数去掉多余小数）", () => {
    expect(ratioText(1, 2)).toBe("50%");
    expect(ratioText(2, 4)).toBe("50%");
    expect(ratioText(1, 3)).toBe("33.3%");
  });

  it("分母为 0 或非数字时回退「—」，不画假精度", () => {
    expect(ratioText(1, 0)).toBe("—");
    expect(ratioText(NaN, 2)).toBe("—");
    expect(ratioText(2, Number.POSITIVE_INFINITY)).toBe("—");
  });
});

describe("ringProgress", () => {
  it("按比例返回 0..100，分母为 0 取 0，超出钳到 100", () => {
    expect(ringProgress(2, 4)).toBe(50);
    expect(ringProgress(1, 0)).toBe(0);
    expect(ringProgress(12, 6)).toBe(100);
  });
});

describe("daysText", () => {
  it("null / 缺省显示「—」，否则返回天数数值（单位由语言包拼）", () => {
    expect(daysText(null)).toBe("—");
    expect(daysText(undefined)).toBe("—");
    expect(daysText(3)).toBe("3");
  });
});

describe("trendDiff", () => {
  it("第一条没有上一条时返回 null", () => {
    expect(trendDiff(3, null)).toBeNull();
  });

  it("持平 / 多 / 少三态", () => {
    expect(trendDiff(2, 2)).toEqual({ kind: "flat", delta: 0 });
    expect(trendDiff(5, 3)).toEqual({ kind: "up", delta: 2 });
    expect(trendDiff(3, 5)).toEqual({ kind: "down", delta: 2 });
  });
});

describe("currentWeekRange", () => {
  it("以周一为一周起点，返回周一 / 周日日期序号", () => {
    // 2026-12-25 是周五；本周一 21、周日 27。
    const range = currentWeekRange(new Date(2026, 11, 25));
    expect(range.monday).toBe(21);
    expect(range.sunday).toBe(27);
  });
});
