// SPDX-License-Identifier: Apache-2.0
/**
 * 并行日程时间轴纯函数单测（ISSUE-015 · 015-04）。
 * 固定今天为 2026-12-24，跨月 / 跨年 / 缺失 / 夹取 / 刻度步长都在这里钉死。
 */
import { describe, expect, it } from "vitest";
import {
  addDaysStamp,
  allMissingDates,
  diffDays,
  easeOutCubic,
  formatShort,
  isTimelineSpan,
  isToday,
  lerpWindow,
  outsideEdges,
  parseLocalDate,
  pointInWindow,
  sameDay,
  segmentInWindow,
  shiftOffset,
  spanSpec,
  tickOffsets,
  tickPercent,
  tickPercentText,
  ticksFor,
  windowBounds,
} from "./trackTimeline";

const TODAY = "2026-12-24";

describe("parseLocalDate", () => {
  it("accepts a valid local date", () => {
    const date = parseLocalDate("2026-12-24");
    expect(date?.getFullYear()).toBe(2026);
    expect(date?.getMonth()).toBe(11);
    expect(date?.getDate()).toBe(24);
  });

  it("returns null for empty, null, undefined and malformed input", () => {
    expect(parseLocalDate("")).toBeNull();
    expect(parseLocalDate(null)).toBeNull();
    expect(parseLocalDate(undefined)).toBeNull();
    expect(parseLocalDate("2026/12/24")).toBeNull();
    expect(parseLocalDate("2026-12-24T08:00:00")).toBeNull();
    expect(parseLocalDate("not-a-date")).toBeNull();
  });

  it("rejects impossible calendar dates", () => {
    expect(parseLocalDate("2026-13-01")).toBeNull();
    expect(parseLocalDate("2026-12-40")).toBeNull();
    expect(parseLocalDate("2026-02-29")).toBeNull();
  });
});

describe("addDaysStamp", () => {
  it("adds and subtracts whole days", () => {
    expect(addDaysStamp(TODAY, 1)).toBe("2026-12-25");
    expect(addDaysStamp(TODAY, -1)).toBe("2026-12-23");
    expect(addDaysStamp(TODAY, 0)).toBe(TODAY);
  });

  it("crosses month and year boundaries", () => {
    expect(addDaysStamp("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysStamp("2027-01-01", -1)).toBe("2026-12-31");
    expect(addDaysStamp("2026-02-28", 1)).toBe("2026-03-01");
  });

  it("returns null for invalid base", () => {
    expect(addDaysStamp("", 3)).toBeNull();
    expect(addDaysStamp("nope", 3)).toBeNull();
  });
});

describe("diffDays", () => {
  it("computes whole-day difference local time", () => {
    expect(diffDays("2026-12-25", TODAY)).toBe(1);
    expect(diffDays("2026-12-23", TODAY)).toBe(-1);
    expect(diffDays(TODAY, TODAY)).toBe(0);
  });

  it("crosses month boundary", () => {
    expect(diffDays("2027-01-01", "2026-12-31")).toBe(1);
  });

  it("returns null when either side is invalid", () => {
    expect(diffDays("", TODAY)).toBeNull();
    expect(diffDays(TODAY, "bad")).toBeNull();
  });
});

describe("span specs", () => {
  it("matches the prototype tick arrays", () => {
    expect(spanSpec(14).baseTicks).toEqual([-8, -6, -4, -2, 0, 2, 4, 6]);
    expect(spanSpec(28).baseTicks).toEqual([-20, -16, -12, -8, -4, 0, 4, 8]);
    expect(spanSpec(42).baseTicks).toEqual([-28, -21, -14, -7, 0, 7, 14]);
  });

  it("picks the step per span", () => {
    expect(spanSpec(14).step).toBe(2);
    expect(spanSpec(28).step).toBe(4);
    expect(spanSpec(42).step).toBe(7);
    expect(isTimelineSpan(14)).toBe(true);
    expect(isTimelineSpan(15)).toBe(false);
  });

  it("falls back to the 28-day spec for an unknown span", () => {
    expect(spanSpec(30 as 28)).toBe(spanSpec(28));
  });
});

describe("ticks and bounds", () => {
  it("builds date stamps for every tick", () => {
    expect(ticksFor(14, 0, TODAY)).toEqual([
      "2026-12-16",
      "2026-12-18",
      "2026-12-20",
      "2026-12-22",
      TODAY,
      "2026-12-26",
      "2026-12-28",
      "2026-12-30",
    ]);
    expect(ticksFor(42, 0, TODAY)).toEqual([
      "2026-11-26",
      "2026-12-03",
      "2026-12-10",
      "2026-12-17",
      TODAY,
      "2026-12-31",
      "2027-01-07",
    ]);
  });

  it("applies offset to bounds and tick offsets", () => {
    expect(windowBounds(28, 0)).toEqual({ leftDiff: -20, rightDiff: 8 });
    expect(windowBounds(28, 4)).toEqual({ leftDiff: -16, rightDiff: 12 });
    expect(tickOffsets(14, 2)).toEqual([-6, -4, -2, 0, 2, 4, 6, 8]);
  });
});

describe("tickPercent", () => {
  it("maps a middle value to 50%", () => {
    expect(tickPercent(0, -8, 8)).toBe(50);
  });

  it("clamps outside values to 0 and 100", () => {
    expect(tickPercent(-20, -8, 8)).toBe(0);
    expect(tickPercent(20, -8, 8)).toBe(100);
  });
});

describe("shiftOffset", () => {
  it("moves by one step in either direction", () => {
    expect(shiftOffset(0, 14, 1)).toBe(2);
    expect(shiftOffset(0, 28, -1)).toBe(-4);
    expect(shiftOffset(0, 42, 1)).toBe(7);
    expect(shiftOffset(3, 14, -1)).toBe(1);
  });
});

describe("date helpers", () => {
  it("formats MM/DD and detects today", () => {
    expect(formatShort("2026-12-24")).toBe("12/24");
    expect(formatShort("bad")).toBe("");
    expect(isToday(TODAY, TODAY)).toBe(true);
    expect(isToday("2026-12-25", TODAY)).toBe(false);
  });

  it("detects same day", () => {
    expect(sameDay(TODAY, "2026-12-24")).toBe(true);
    expect(sameDay(TODAY, "2026-12-25")).toBe(false);
    expect(sameDay("", TODAY)).toBe(false);
  });

  it("reports whether every date is missing", () => {
    expect(allMissingDates(["", "", ""])).toBe(true);
    expect(allMissingDates(["", TODAY, ""])).toBe(false);
  });

  it("flags outside edges without counting missing dates", () => {
    expect(outsideEdges([-20, 3, null], -8, 8)).toEqual({ before: true, after: false });
    expect(outsideEdges([-2, 20, null], -8, 8)).toEqual({ before: false, after: true });
    expect(outsideEdges([-4, 4, null], -8, 8)).toEqual({ before: false, after: false });
    expect(outsideEdges([null, null], -8, 8)).toEqual({ before: false, after: false });
  });
});

describe("segmentInWindow", () => {
  it("returns null when an endpoint is missing or the two dates coincide", () => {
    expect(segmentInWindow(null, 0, -20, 8)).toBeNull();
    expect(segmentInWindow(0, null, -20, 8)).toBeNull();
    expect(segmentInWindow(0, 0, -20, 8)).toBeNull();
  });

  it("returns null when the whole segment lies outside one side", () => {
    expect(segmentInWindow(-30, -25, -20, 8)).toBeNull();
    expect(segmentInWindow(12, 20, -20, 8)).toBeNull();
  });

  it("clips an endpoint outside the right edge to the boundary", () => {
    const seg = segmentInWindow(0, 18, -20, 8);
    expect(seg).not.toBeNull();
    expect(seg?.left).toBe(tickPercentText(0, -20, 8));
    // 右端点 18 夹取到 100%，right 锚点落在 0（时间轴右边界），不越出列。
    expect(seg?.right).toBe(`calc(100% - ${tickPercentText(18, -20, 8)})`);
  });

  it("clips an endpoint outside the left edge to the boundary", () => {
    const seg = segmentInWindow(-30, -10, -20, 8);
    expect(seg).not.toBeNull();
    expect(seg?.left).toBe(tickPercentText(-30, -20, 8));
    expect(seg?.right).toBe(`calc(100% - ${tickPercentText(-10, -20, 8)})`);
  });
});

describe("pointInWindow", () => {
  it("keeps in-window nodes and drops outside / missing ones", () => {
    expect(pointInWindow(0, -20, 8)).toBe(true);
    expect(pointInWindow(-20, -20, 8)).toBe(true);
    expect(pointInWindow(8, -20, 8)).toBe(true);
    expect(pointInWindow(-21, -20, 8)).toBe(false);
    expect(pointInWindow(9, -20, 8)).toBe(false);
    expect(pointInWindow(null, -20, 8)).toBe(false);
  });
});

describe("easeOutCubic", () => {
  it("is exact at both endpoints", () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(-0.5)).toBe(0);
    expect(easeOutCubic(1.5)).toBe(1);
  });

  it("is monotonic and lands at 0.875 at the halfway point", () => {
    const samples = [0, 0.25, 0.5, 0.75, 1].map(easeOutCubic);
    for (let i = 1; i < samples.length; i += 1) {
      expect(samples[i]).toBeGreaterThanOrEqual(samples[i - 1]);
    }
    expect(easeOutCubic(0.5)).toBeCloseTo(0.875, 6);
  });
});

describe("lerpWindow", () => {
  it("keeps the start bounds at t=0 and the target at t=1", () => {
    const from = { leftDiff: -20, rightDiff: 8 };
    const to = { leftDiff: -8, rightDiff: 6 };
    expect(lerpWindow(from, to, 0)).toEqual(from);
    expect(lerpWindow(from, to, 1)).toEqual(to);
  });

  it("interpolates both sides linearly at t=0.5", () => {
    const from = { leftDiff: -20, rightDiff: 8 };
    const to = { leftDiff: -8, rightDiff: 6 };
    expect(lerpWindow(from, to, 0.5)).toEqual({ leftDiff: -14, rightDiff: 7 });
  });

  it("stays continuous when switching 28-day to 14-day span", () => {
    const from = windowBounds(28, 0);
    const to = windowBounds(14, 0);
    const mid = lerpWindow(from, to, 0.5);
    expect(mid.leftDiff).toBeCloseTo((from.leftDiff + to.leftDiff) / 2, 6);
    expect(mid.rightDiff).toBeCloseTo((from.rightDiff + to.rightDiff) / 2, 6);
    // 窗口宽度随进度连续：不出现端点反向跳变。
    expect(mid.rightDiff - mid.leftDiff).toBeGreaterThan(0);
  });

  it("is direction-symmetric for ±1 movement", () => {
    const a = { leftDiff: -20, rightDiff: 8 };
    const b = { leftDiff: -16, rightDiff: 12 };
    expect(lerpWindow(a, b, 0.5)).toEqual(lerpWindow(b, a, 0.5));
  });
});
