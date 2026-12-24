// SPDX-License-Identifier: Apache-2.0
/**
 * 行内右键菜单的**选区快照**与锚点类型（ISSUE-002 抽出；006 在此基础上加复制 / 全选）。
 *
 * 纯函数 + 类型，不依赖组件状态：右键那一刻把元素、可见文字、选区范围固化下来，
 * 菜单项点击 / AI 意图都以这份快照为准，即便焦点随后丢失也能写回。
 */
import type { InlineRange } from "./inlineMarks";

/** 右键时固化的编辑控件快照。 */
export interface MenuSnapshot {
  element: HTMLInputElement | HTMLTextAreaElement;
  text: string;
  range: InlineRange;
}

/** 右键落点（视口坐标）与该时刻宿主（卡片）的左上角——antd 的 targetOffset 是相对宿主的。 */
export interface MenuAnchor {
  x: number;
  y: number;
  hostLeft: number;
  hostTop: number;
}

/**
 * 从事件目标读取非空选区；空选区 / 非输入框返回 `null`（交由原生菜单放行）。
 */
export function liveMenuRange(target: EventTarget | null): MenuSnapshot | null {
  if (!(target instanceof HTMLInputElement) && !(target instanceof HTMLTextAreaElement))
    return null;
  const start = target.selectionStart ?? 0;
  const end = target.selectionEnd ?? start;
  return end > start ? { element: target, text: target.value, range: { start, end } } : null;
}
