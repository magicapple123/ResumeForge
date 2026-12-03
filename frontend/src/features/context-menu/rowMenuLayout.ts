// SPDX-License-Identifier: Apache-2.0
/**
 * 行级右键菜单的"摆得下"估算与语义分组（2026-12-03，岗位广场 / 简历中心）。
 *
 * 背景：`assistantConversationSidebar.css` 曾给**共用**的 `.rf-row-context-menu` 加
 * `max-height: 340px` + 滚动，助手侧栏需要那个限高，岗位广场（11 项）和简历中心
 * （9~10 项）却因此多出一条内部纵向滚动条——菜单不算高，用户还得滚。
 *
 * 本模块只做两件纯计算，不读 React、不读 DOM：
 * 1. `chooseRowMenuLayout`：按**视口可用高度**在「常规行高 → 紧凑行高 → 语义子菜单」
 *    三级里挑一级，保证一次就能看全，而不是靠限高把滚动条塞给用户；
 * 2. `applyRowMenuGroups`：把一长串平铺动作收进一层语义子菜单（保留原有次序与「删除」
 *    仍然垫底），仍然复用 `RowActionItem.children` 这条既有通路，不新增菜单能力。
 *
 * 估算口径与 `rowMenuFit.css` 里的 padding/line-height 一一对应：常规 32px 一行来自
 * antd 的 `paddingBlock(5) × 2 + lineHeight(22)`，紧凑 26px 是本仓覆盖后的 `min-height`。
 * 改那边的高度就要同步改这里的常量，否则"估算放得下、实际被夹住"
 * （`rowMenuLayout.test.ts` 有断言兜底）。
 */

import type { RowActionItem, RowMenuItem } from "../../components/common/rowActionMenu";

/** 菜单密度：常规是 antd 默认行高，紧凑只压 padding/行高，**不动字号语义**。 */
export type RowMenuDensity = "regular" | "compact";

/** 落位结论：`grouped` 会额外把长清单收进一层语义子菜单（并沿用紧凑行高）。 */
export type RowMenuLayout = RowMenuDensity | "grouped";

/** 单项高度（px）：常规 = antd 默认 32，紧凑 = 26（`rowMenuFit.css` 的 min-height）。 */
const ROW_HEIGHT: Record<RowMenuDensity, number> = { regular: 32, compact: 26 };

/** 分隔线占位：1px 线 + 上下外边距。 */
const SEPARATOR_HEIGHT: Record<RowMenuDensity, number> = { regular: 9, compact: 5 };

/**
 * 菜单自身的上下内边距：antd 的 dropdown 用 `paddingXXS`（4px）上下各一份。
 * 紧凑档同样只有这 4px，条目变矮不影响容器内边距，所以两档取同一个数。
 */
const CHROME_HEIGHT = 8;

/**
 * 视口上下各留的缝隙，与 `positioning.ts` 的 `VIEWPORT_MARGIN` 同一口径：
 * 菜单贴着窗口边框看起来像被裁掉，antd 的贴边夹取也留这么多。
 */
export const MENU_VIEWPORT_MARGIN = 8;

/**
 * 额外余量：估算只按"整数行高"算，真实标签若因译文变长折了一行就会高出几像素。
 * 留 4px 让"刚好放下"与"被夹住出滚动条"之间有一点缓冲（宁可提前一档紧凑）。
 */
export const MENU_SAFETY_BUFFER = 4;

/** 视口里真正能分给菜单的高度（上下一共让出两条缝 + 一点余量）。 */
export function availableMenuHeight(viewportHeight: number): number {
  return Math.max(0, viewportHeight - MENU_VIEWPORT_MARGIN * 2 - MENU_SAFETY_BUFFER);
}

/** 估算整块菜单的高度：分隔线按线高算，带子菜单的项仍只占自己的那一行。 */
export function estimateMenuHeight(
  items: readonly RowMenuItem[],
  density: RowMenuDensity = "regular",
): number {
  let total = CHROME_HEIGHT;
  for (const item of items) {
    total += item.type === "divider" ? SEPARATOR_HEIGHT[density] : ROW_HEIGHT[density];
  }
  return total;
}

/**
 * 挑一级密度。
 *
 * 顺序是刻意的：**常规放得下就一点都不改**（正常窗口保持现状外观），矮一点才压行高，
 * 压完还放不下才动结构（分语义子菜单）。把顺序反过来会让正常窗口无端变成子菜单。
 */
export function chooseRowMenuLayout(
  items: readonly RowMenuItem[],
  viewportHeight: number,
): RowMenuLayout {
  const available = availableMenuHeight(viewportHeight);
  if (estimateMenuHeight(items, "regular") <= available) return "regular";
  if (estimateMenuHeight(items, "compact") <= available) return "compact";
  return "grouped";
}

/** 一层语义子菜单：把 `keys` 里的动作收进名为 `label` 的条目。 */
export interface RowMenuGroupSpec {
  /** 稳定标识（只用于 React key，不进语言包）。 */
  key: string;
  /** 子菜单标题（调用方在渲染期用 `t()` 取，保证切语言即时生效）。 */
  label: string;
  /** 要收进来的菜单项 key，顺序即子菜单内的顺序。 */
  keys: readonly string[];
}

/** 去掉重复与首尾多余的分隔线：分组后中间项被抽走，很容易连着两条线或末尾留一条。 */
function tidySeparators(items: readonly RowMenuItem[]): RowMenuItem[] {
  const result: RowMenuItem[] = [];
  for (const item of items) {
    if (item.type === "divider") {
      const last = result[result.length - 1];
      if (!last || last.type === "divider") continue;
    }
    result.push(item);
  }
  while (result.length > 0 && result[result.length - 1].type === "divider") result.pop();
  return result;
}

/**
 * 把长清单收进一层语义子菜单，收不走的项**原地保留**。
 *
 * 原地保留很重要：简历行里「复制」「在岗位广场打开」夹在「编辑信息」之间，若按
 * "分组全放前面"的写法，它们会被挪到菜单末尾，用户找「在岗位广场打开」的位置每次都在变。
 * 子菜单出现在**该组第一项原来的位置**，其余顺序不变，删除这类垫底项因此仍在底部。
 *
 * `keys` 在当前清单里一项都不存在时（如岗位批量模式换成了另一套动作）不生成空子菜单，
 * 整份清单原样返回——宁可平铺，也不要出现点不开的空条目。
 */
export function applyRowMenuGroups(
  items: readonly RowMenuItem[],
  groups: readonly RowMenuGroupSpec[],
): RowMenuItem[] {
  if (groups.length === 0 || items.length === 0) return [...items];

  const byKey = new Map<string, RowActionItem>();
  for (const item of items) {
    if (item.type !== "divider") byKey.set(item.key, item);
  }

  const entryOfItem = new Map<string, RowActionItem>();
  for (const group of groups) {
    const children = group.keys
      .map((key) => byKey.get(key))
      .filter((child): child is RowActionItem => child !== undefined);
    if (children.length === 0) continue;
    const entry: RowActionItem = {
      key: `group:${group.key}`,
      label: group.label,
      children,
    };
    for (const child of children) entryOfItem.set(child.key, entry);
  }
  if (entryOfItem.size === 0) return [...items];

  const emitted = new Set<string>();
  const result: RowMenuItem[] = [];
  for (const item of items) {
    if (item.type === "divider") {
      result.push(item);
      continue;
    }
    const entry = entryOfItem.get(item.key);
    if (!entry) {
      result.push(item);
      continue;
    }
    if (emitted.has(entry.key)) continue;
    emitted.add(entry.key);
    result.push(entry);
  }
  return tidySeparators(result);
}
