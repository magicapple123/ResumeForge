// SPDX-License-Identifier: Apache-2.0
/**
 * 按**显式 `[start, end)` 区间**把一段纯文本替换进结构化值（ISSUE-006）。
 *
 * 与 `replaceRichText`（前缀 + 后缀 diff 推断插入点）不同：这条路径的选区边界是右键那一刻
 * 固化下来的纯文本偏移，不需要猜"改动发生在哪"。样式规则：
 *
 * - 选区**之前**的 run 原样保留；
 * - 选区**之后**的 run 整体平移 `inserted - removed`；
 * - 跨选区边界的 run 拆成两段，左段收在 `start`，右段收在 `end` 平移后的边界（链接因此
 *   被拆成两段，新文字不继承旧链接）；
 * - 新插入的文字**不带任何 run**（不延续加粗 / 字号 / 颜色 / 链接）；
 * - 末尾统一 `normalizeRuns` 裁越界、合并相邻同签名段。
 */
import { normalizeRuns, type RichRun, type RichValue } from "./richRuns";

/** 一次区间替换：`[start, end)` 被替换成 `insertedText`。 */
export function replaceRichRange(
  value: RichValue,
  range: { start: number; end: number },
  insertedText: string,
): RichValue {
  const oldLength = value.text.length;
  const start = Math.max(0, Math.min(range.start, oldLength));
  const end = Math.max(start, Math.min(range.end, oldLength));
  const removed = end - start;
  const inserted = insertedText.length;
  const nextText = `${value.text.slice(0, start)}${insertedText}${value.text.slice(end)}`;
  const shift = inserted - removed;

  const nextRuns: RichRun[] = [];
  for (const run of normalizeRuns(value.runs, oldLength)) {
    // 完全在选区之前：位置不动。
    if (run.end <= start) {
      nextRuns.push({ ...run });
      continue;
    }
    // 完全在选区之后：整体平移。
    if (run.start >= end) {
      nextRuns.push({ ...run, start: run.start + shift, end: run.end + shift });
      continue;
    }
    // 跨边界：左段截到 `start`；右段从 `end` 平移后接回。选区内部的样式随文字一起丢掉。
    if (run.start < start) nextRuns.push({ ...run, end: start });
    if (run.end > end) {
      nextRuns.push({ ...run, start: end + shift, end: run.end + shift });
    }
  }
  return { text: nextText, runs: normalizeRuns(nextRuns, nextText.length) };
}
