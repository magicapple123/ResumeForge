// SPDX-License-Identifier: Apache-2.0
/**
 * 静态预览块（`InlineMarkStatic`）的**选区链路纯函数**（ISSUE-010 / ISSUE-007）。
 *
 * 静态块不是文本域：浏览器给的是 DOM `Range`，而写回 `rich.runs` 的坐标系是**纯文本
 * UTF-16 下标**（`richSegments` 逐段拼起来恒等于 `value`）。这里负责两件事：
 *
 * 1. **DOM 选区 → 纯文本 offset**：按块内文本累计（`Range.toString().length` 天然跨段、
 *    跨嵌套高亮 span、反向拖选被浏览器归一成文档序、空段不占位）；两端只要有一端不在块内
 *    就返回 `null`（不猜部分重叠）。
 * 2. **工具栏弹出层判定**：工具条按钮 / 字号菜单 / 链接弹层 / 取色面板都在 portal 里，
 *    点它们时不能把"离开字段"误判成清选区（ISSUE-008 / ISSUE-010）。
 *
 * 纯 DOM 读写、不持有状态：状态（活动预览块、记忆选区）在 `lastFocusedTextarea` 里。
 */
import type { InlineRange } from "../layout/inlineMarks";

/**
 * 工具栏与它的弹出层（含 antd portal 弹出层与自绘行内菜单）。点这些地方保留选区高亮。
 *
 * 颜色面板是 antd `Popover`（`ColorPicker` 把 `ant-color-picker` 挂在弹层根上），
 * 字号菜单 / 链接弹层分别是 `.ant-dropdown` / `.ant-popover`。
 */
export const INLINE_MARK_TOOLBAR_LAYER_SELECTOR = [
  ".resume-typography-inline",
  ".ant-dropdown",
  ".ant-popover",
  ".ant-color-picker",
  ".ant-select-dropdown",
  ".ant-picker-dropdown",
  ".rf-inline-mark-popup",
  ".rf-inline-mark-menu",
].join(", ");

/** 节点是否位于工具栏 / 工具条弹出层里（含它自己）。 */
export function isInlineMarkToolbarLayer(node: Node | null): boolean {
  if (!node) return false;
  const element = node instanceof Element ? node : node.parentElement;
  return Boolean(element?.closest(INLINE_MARK_TOOLBAR_LAYER_SELECTOR));
}

/**
 * 块内某个 DOM 边界点（`(node, offset)`，语义同 `Range.setEnd`）相对块起点的纯文本下标。
 * 不在块内返回 `null`。`offset` 可以是子节点下标（元素边界），也可以落在文本节点内。
 */
export function domPointToTextOffset(root: HTMLElement, node: Node, offset: number): number | null {
  if (node !== root && !root.contains(node)) return null;
  const range = document.createRange();
  range.selectNodeContents(root);
  try {
    range.setEnd(node, offset);
  } catch {
    return null;
  }
  return range.toString().length;
}

/**
 * 当前 `window.getSelection()` 在 `root` 内的纯文本区间（**非空**才返回）。
 *
 * - 反向拖选：`Range` 永远是文档序（start <= end），自然得到升序区间；
 * - 两端都在块内才有效；选区只有一部分落在块里时返回 `null`（宁可不画，不错画）；
 * - `root` 必须仍在文档里（已卸载的静态块不参与）。
 */
export function selectionRangeInElement(root: HTMLElement | null | undefined): InlineRange | null {
  if (!root || !root.isConnected) return null;
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  const startContainer = range.startContainer;
  const endContainer = range.endContainer;
  if (startContainer !== root && !root.contains(startContainer)) return null;
  if (endContainer !== root && !root.contains(endContainer)) return null;
  const start = domPointToTextOffset(root, startContainer, range.startOffset);
  const end = domPointToTextOffset(root, endContainer, range.endOffset);
  if (start === null || end === null || end <= start) return null;
  return { start, end };
}

/** 两个区间是否等价（都为空也算等价）。 */
export function sameInlineRange(
  left: InlineRange | null | undefined,
  right: InlineRange | null | undefined,
): boolean {
  const a = left ?? null;
  const b = right ?? null;
  if (!a || !b) return a === b;
  return a.start === b.start && a.end === b.end;
}
