// SPDX-License-Identifier: Apache-2.0
/**
 * 列宽四档求解器（纯函数，不碰 DOM）。
 *
 * ## 为什么判据是"容器宽"而不是视口
 *
 * 侧栏可折叠，同一视口下表格能拿到的内容盒能差约 200px（见 `theme/breakpoints.ts` 开头
 * 那段"真正稀缺的是内容盒"）。所以三张核心表（岗位广场 / 内部简历 / 外部简历）都把
 * 自己的宿主元素宽度量出来交给这里，而不是各自读 `@media`。
 *
 * ## 四档（规则统一，结果不统一）
 *
 * | 档 | 条件 | 行为 |
 * |---|---|---|
 * | 1 全显 | 容器 ≥ Σ`ideal` | 全部列按 `ideal` 显示；更宽时浏览器在 `table-layout: fixed` 下等比放大 |
 * | 2 压缩 | Σ`min` ≤ 容器 < Σ`ideal` | 全部列，按比例压到 `min` 为止 |
 * | 3 收列 | 容器 < Σ`min` | 按 `priority` 从 2 到 1 逐列移除，每移除一列重算一次压缩系数 |
 * | 4 兜底 | 只剩 `priority 0` 仍不够 | `scroll.x = Σ priority0.min`，允许横滚，不把列压到不可读 |
 *
 * 三张表列数不同，不可能在同一宽度显示同样多的列；统一的是**逻辑**，不是列数。
 *
 * ## 阈值从列宽算出来，不是魔法数
 *
 * 每个 spec 的 `ideal` / `min` 直接来自各表真实的列宽常量，所以"这张表需要多宽"由
 * 列定义自己回答。改列宽不需要同步改任何断点。
 *
 * ## 确定性
 *
 * 同优先级按**数组从后往前**移除（specs 的书写顺序就是列在表里的顺序，越靠右的列越
 * 可牺牲），并用整数分配消除浮点抖动——同一输入永远得到同一结果，单测才守得住。
 */

/** 一列的伸缩参数。`priority` 越小越不可牺牲：0 必显，2 最先收。 */
export interface ColumnFitSpec {
  key: string;
  /** 理想宽度（`table-layout: fixed` 下全显时的列宽）。 */
  ideal: number;
  /** 可读下限：压到这里再小就已经读不清了（宁可收列，也不压穿）。 */
  min: number;
  /** 0 = 必显；1 = 次可收；2 = 最先收。 */
  priority: 0 | 1 | 2;
}

/** 求解结果：可见列、每列最终宽度、喂给 `scroll.x` 的表宽、是否落到第 4 档。 */
export interface ColumnFitResult {
  visible: Set<string>;
  widths: Record<string, number>;
  tableWidth: number;
  overflow: boolean;
}

/** 空解：没有列就没有宽度，也没有横滚（空表不该出现可滚动区域）。 */
const EMPTY: ColumnFitResult = { visible: new Set(), widths: {}, tableWidth: 0, overflow: false };

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);

/**
 * 容器宽的"安全整数"：**向下取整**，不是四舍五入。
 *
 * 浏览器在 125% 缩放/小数 DPR 下，内容盒常是 1225.6 这种非整数。四舍五入成 1226 会让
 * 表格比容器宽 0.4px —— 肉眼看不见，但浏览器判定溢出，`.ant-table-content` 立刻多出
 * 一条横向滚动条（thumb 几乎占满整条轨道，看起来就是表格底下一根灰条）。
 * 宁可少 1px 出现一条看不见的缝，也不能多 1px 出滚动条。
 */
const fitWidth = (containerWidth: number): number => Math.floor(containerWidth);

/**
 * 把浮点宽度落成整数，且**总数严格等于** `total`。
 *
 * 逐个四舍五入会让列宽之和偏离容器几像素：多出来那 2px 就够让 `scroll.x` 比容器宽、
 * 凭空多出一条横向滚动条；少了则右侧出现一条缝。这里用"最大余数"补差额，既精确又确定
 * （余数相同按列序，不依赖 `Array.sort` 的实现细节）。
 */
function distribute(total: number, raw: number[]): number[] {
  const floors = raw.map((value) => Math.floor(value));
  let remainder = Math.floor(total) - sum(floors);
  if (remainder > 0) {
    const order = raw
      .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
      .sort((left, right) => right.fraction - left.fraction || left.index - right.index);
    for (let cursor = 0; cursor < order.length && remainder > 0; cursor += 1, remainder -= 1) {
      floors[order[cursor].index] += 1;
    }
  }
  return floors;
}

/** 第 1 档：容器够宽，全部按 `ideal`；表宽取容器宽，多出来的由浏览器等比摊给各列。 */
function fitAtIdeal(columns: ColumnFitSpec[], containerWidth: number): ColumnFitResult {
  const widths: Record<string, number> = {};
  for (const column of columns) widths[column.key] = column.ideal;
  return {
    visible: new Set(columns.map((column) => column.key)),
    widths,
    // 只要放得下就把表宽钉在容器宽：多出来 1px 都会让 antd 渲染条横滚条。
    tableWidth: fitWidth(containerWidth),
    overflow: false,
  };
}

/**
 * 第 2 档：从 `ideal` 线性压向 `min`，系数 `t` 由"差多少"决定——
 * 容器恰为 Σ`min` 时 t = 1（全列都到下限），恰为 Σ`ideal` 时 t = 0。
 */
function fitCompressed(columns: ColumnFitSpec[], containerWidth: number): ColumnFitResult {
  const sumIdeal = sum(columns.map((column) => column.ideal));
  const sumMin = sum(columns.map((column) => column.min));
  const ratio = sumIdeal === sumMin ? 0 : (sumIdeal - containerWidth) / (sumIdeal - sumMin);
  const raw = columns.map((column) => column.ideal - (column.ideal - column.min) * ratio);
  const rounded = distribute(fitWidth(containerWidth), raw);
  const widths: Record<string, number> = {};
  columns.forEach((column, index) => {
    widths[column.key] = rounded[index];
  });
  // distribute() 已把列宽和钉在 floor(container)，直接用同一个值，两边不会差 1px。
  const tableWidth = fitWidth(containerWidth);
  return {
    visible: new Set(columns.map((column) => column.key)),
    widths,
    tableWidth,
    overflow: false,
  };
}

/**
 * 第 4 档：只剩必显列还放不下——按 `min` 出表宽并允许横滚。
 * 这里**不再压缩**：`priority 0` 的 `min` 就是"再小就读不清"的界线（例如「操作」列的
 * 两个文字按钮），压穿它是不可用，不是省空间。
 */
function fitOverflow(columns: ColumnFitSpec[]): ColumnFitResult {
  const widths: Record<string, number> = {};
  for (const column of columns) widths[column.key] = Math.max(0, Math.round(column.min));
  const tableWidth = sum(Object.values(widths));
  return {
    visible: new Set(columns.map((column) => column.key)),
    widths,
    tableWidth,
    overflow: true,
  };
}

/**
 * 求出这一组列在给定容器宽下怎么排。
 *
 * `containerWidth` ≤ 0（还没量到、被隐藏、jsdom）时按 0 处理——一路收到只剩必显列，
 * 由第 4 档给出可横滚的表宽。调用方若不想在"量不到"时收列，应自己传一个合理的兜底宽度
 * （见 `useElementWidth` 的 `fallback`）。
 */
export function fitColumns(specs: ColumnFitSpec[], containerWidth: number): ColumnFitResult {
  if (specs.length === 0) return { ...EMPTY, visible: new Set(), widths: {} };
  const container = Number.isFinite(containerWidth) && containerWidth > 0 ? containerWidth : 0;

  /** 下一列该收谁：先收 priority 2，再从数组**末尾**往前收；返回 -1 表示只剩必显列。 */
  const nextRemovable = (columns: ColumnFitSpec[]): number => {
    for (const priority of [2, 1] as const) {
      for (let index = columns.length - 1; index >= 0; index -= 1) {
        if (columns[index].priority === priority) return index;
      }
    }
    return -1;
  };

  let active = specs;
  for (;;) {
    const sumIdeal = sum(active.map((column) => column.ideal));
    const sumMin = sum(active.map((column) => column.min));
    if (container >= sumIdeal) return fitAtIdeal(active, container);
    if (container >= sumMin) return fitCompressed(active, container);

    const removable = nextRemovable(active);
    if (removable === -1) return fitOverflow(active);
    // 每次只收一列：收完重算压缩系数，剩余列仍有机会压在 min–ideal 之间。
    active = active.filter((_, index) => index !== removable);
  }
}

/** 所有列的 `ideal` 之和：给调用方当"量不到宽度时"的兜底宽度用。 */
export function idealWidthOf(specs: ColumnFitSpec[]): number {
  return sum(specs.map((column) => column.ideal));
}
