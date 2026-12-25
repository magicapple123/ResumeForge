// SPDX-License-Identifier: Apache-2.0
/**
 * 按显式 `[start, end)` 区间替换结构化值（ISSUE-006）。
 *
 * 守：①区间前的 run 原样保留、区间后的 run 整体平移；②跨边界 run 拆两段，链接因此
 * 被拆开；③新文字不带任何 run（不继承链接 / 加粗 / 字号 / 颜色）；④重复子串边界按
 * 算术区间替换，不做前缀后缀 diff 猜测。
 */
import { describe, expect, it } from "vitest";
import type { RichRun, RichValue } from "./richRuns";
import { replaceRichRange } from "./richRangeReplace";

const bold = (start: number, end: number): RichRun => ({ start, end, bold: true });
const link = (start: number, end: number, href: string): RichRun => ({
  start,
  end,
  link: href,
});

describe("replaceRichRange", () => {
  it("纯文本替换：选区前后文字按区间拼接", () => {
    const next = replaceRichRange(
      { text: "hello world", runs: [] },
      { start: 6, end: 11 },
      "there",
    );
    expect(next.text).toBe("hello there");
    expect(next.runs).toEqual([]);
  });

  it("选区前的 run 原样保留，选区后的 run 平移", () => {
    const value: RichValue = {
      text: "aaaa bbbb",
      runs: [bold(0, 4), bold(5, 9)],
    };
    // 替换 "bbbb"（5..9）为 "cc"（2 字符）：后缀没有；前缀 0..4 不动。
    const next = replaceRichRange(value, { start: 5, end: 9 }, "cc");
    expect(next.text).toBe("aaaa cc");
    expect(next.runs).toEqual([bold(0, 4)]);
  });

  it("重复子串：第二处 foo 按算术区间替换，第一处不动", () => {
    const value: RichValue = {
      text: "foo bar foo baz",
      runs: [bold(0, 3), bold(12, 15)],
    };
    // 第二个 foo 落在 8..11。
    const next = replaceRichRange(value, { start: 8, end: 11 }, "new");
    expect(next.text).toBe("foo bar new baz");
    // 前缀 0..3 不动；原后缀 12..15（baz）平移 inserted(3)-removed(3)=0。
    expect(next.runs).toEqual([bold(0, 3), bold(12, 15)]);
  });

  it("链接 run 跨边界拆两段，新文字不继承链接", () => {
    const value: RichValue = {
      text: "click me",
      runs: [link(0, 8, "https://example.com")],
    };
    // 替换 "me"（6..8）为 "us"，等长替换。
    const next = replaceRichRange(value, { start: 6, end: 8 }, "us");
    expect(next.text).toBe("click us");
    // 链接 run 终点正好落在选区边界：左段保留链接，新文字不继承链接。
    expect(next.runs).toEqual([link(0, 6, "https://example.com")]);
  });

  it("链接 run 跨选区内/外两侧：左段保留、右段平移，新文字不继承链接", () => {
    const value: RichValue = {
      text: "click here now",
      runs: [link(0, 13, "https://example.com")],
    };
    // 替换 "here"（6..10）为 "new"（3 字符）：右段 " now" 平移 -1。
    const next = replaceRichRange(value, { start: 6, end: 10 }, "new");
    expect(next.text).toBe("click new now");
    expect(next.runs).toEqual([
      link(0, 6, "https://example.com"),
      link(9, 12, "https://example.com"),
    ]);
  });

  it("新插入的文字不带样式（加粗段被替换后不再加粗）", () => {
    const value: RichValue = {
      text: "bold text",
      runs: [bold(0, 9)],
    };
    const next = replaceRichRange(value, { start: 5, end: 9 }, "word");
    expect(next.text).toBe("bold word");
    // 左段 0..5 保留加粗；新文字 5..9 无 run；右段已被选区吃掉。
    expect(next.runs).toEqual([bold(0, 5)]);
  });

  it("区间越界时夹到文本长度内", () => {
    const value: RichValue = { text: "abc", runs: [bold(0, 3)] };
    const next = replaceRichRange(value, { start: 1, end: 99 }, "xyz");
    expect(next.text).toBe("axyz");
    expect(next.runs).toEqual([bold(0, 1)]);
  });
});
