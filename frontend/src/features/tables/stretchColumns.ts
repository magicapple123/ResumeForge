// SPDX-License-Identifier: Apache-2.0
/**
 * 把"容器比列宽和还宽"的那部分余量**有序**分下去（条目 7 的收尾，2026-12-09）。
 *
 * `fitColumns` 只保证"放得下"：各列宽度和 ≤ 容器宽。剩下的差额如果不处理，
 * `table-layout: fixed` 会把它**均摊给所有列**——「操作」列也跟着变宽，它又是右对齐的，
 * 于是按钮上方多出一块空白（用户截图）。这里把余量按明确规则发下去：
 *
 * 1. 主体列（如「岗位」）先拿，但**封顶 40%**：全给它会让公司/城市挤到折行、中间一大片空白；
 * 2. 其余列按原宽比例摊，折行的列因此能回到单行；
 * 3. **锚定列**（如「操作」）宽度锁死——它是按钮组，宽一点没有意义，只会制造空洞。
 */
import type { ColumnFitSpec } from "./columnFit";

export interface StretchOptions {
  /** 主体列：优先吃余量（通常是最需要换行空间的那一列）。 */
  elasticKey: string;
  /** 锚定列：宽度一个字都不改（按钮组 / 勾选列这类"宽度即功能"的列）。 */
  pinnedKeys?: readonly string[];
  /** 主体列能吃掉的余量上限（相对自身宽度的比例），默认 0.4。 */
  elasticShare?: number;
}

export interface StretchInput {
  /** `fitColumns` 求解出的列宽。 */
  widths: Record<string, number>;
  /** 当前可见的列（顺序即列序，决定余量摊分顺序）。 */
  visible: readonly ColumnFitSpec[];
  /** `fit.tableWidth`（= 容器宽，或第 4 档的横滚宽）。 */
  tableWidth: number;
}

export function stretchWidths(
  { widths, visible, tableWidth }: StretchInput,
  { elasticKey, pinnedKeys = [], elasticShare = 0.4 }: StretchOptions,
): Record<string, number> {
  const total = visible.reduce((sum, column) => sum + (widths[column.key] ?? 0), 0);
  const leftover = tableWidth - total;
  const result = { ...widths };
  if (leftover <= 0) return result;
  if (!visible.some((column) => column.key === elasticKey)) return result;

  const own = widths[elasticKey] ?? 0;
  const elasticExtra = Math.min(leftover, Math.round(own * elasticShare));
  result[elasticKey] = own + elasticExtra;

  const rest = leftover - elasticExtra;
  const pinned = new Set(pinnedKeys);
  const others = visible.filter((column) => column.key !== elasticKey && !pinned.has(column.key));
  if (rest <= 0 || others.length === 0) return result;

  const otherSum = others.reduce((sum, column) => sum + (widths[column.key] ?? 0), 0);
  if (otherSum <= 0) return result;

  // 末位拿余数：四舍五入的零头不能让总宽多出 1px（多 1px 就会出横滚条）。
  let assigned = 0;
  others.forEach((column, index) => {
    const base = widths[column.key] ?? 0;
    const share =
      index === others.length - 1 ? rest - assigned : Math.round((base / otherSum) * rest);
    const delta = Math.max(0, share);
    result[column.key] = base + delta;
    assigned += delta;
  });
  return result;
}
