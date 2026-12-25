// SPDX-License-Identifier: Apache-2.0
/**
 * 行内右键菜单的**选区快照**与锚点类型（ISSUE-002 抽出；006 扩展预览块 + 复制 / 全选）。
 *
 * 纯函数 + 类型，不依赖组件状态：右键那一刻把元素、可见文字、选区范围、显式写回目标
 * 固化下来，菜单项点击 / AI 意图都以这份快照为准，即便焦点随后丢失也能写回。
 */
import type { InlineRange } from "./inlineMarks";
import {
  getRichTargetFor,
  getRichTargetForPreview,
  type RichFieldTarget,
} from "../editor/lastFocusedTextarea";
import { selectionRangeInElement } from "../editor/inlineMarkPreview";

/** 右键时固化的编辑控件快照。 */
export interface MenuSnapshot {
  /** 选区来自真实输入框还是静态预览块。 */
  kind: "field" | "preview";
  /** 字段完整纯文本（源串或结构化文本）。 */
  text: string;
  /** 选区纯文本下标（`[start, end)`）。 */
  range: InlineRange;
  /** 选中的那段纯文本。 */
  selectedText: string;
  /** 字段输入框（`kind=field`）或预览根节点（`kind=preview`）。 */
  element: HTMLInputElement | HTMLTextAreaElement | HTMLElement;
  /** `kind=field` 时的真实输入框（标记串写回走它）。 */
  fieldElement?: HTMLInputElement | HTMLTextAreaElement;
  /** `kind=preview` 时的预览根节点。 */
  hostElement?: HTMLElement;
  /** 显式结构化写回目标；没有 = 该字段走标记串兼容路径。 */
  richTarget?: RichFieldTarget | null;
}

/** 右键落点（视口坐标）与该时刻宿主（卡片）的左上角——antd 的 targetOffset 是相对宿主的。 */
export interface MenuAnchor {
  x: number;
  y: number;
  hostLeft: number;
  hostTop: number;
}

/** 静态预览块的根节点选择器（与 `InlineMarkStatic` 同源）。 */
const PREVIEW_ROOT_SELECTOR = ".rf-inline-mark-static";

/** 把预览块的 DOM 选区换算成纯文本快照。 */
function previewSnapshot(root: HTMLElement): MenuSnapshot | null {
  const range = selectionRangeInElement(root);
  if (!range) return null;
  const richTarget = getRichTargetForPreview(root);
  const text = richTarget ? richTarget.read().text : (root.textContent ?? "");
  const selectedText = text.slice(range.start, range.end);
  if (!selectedText.trim()) return null;
  return {
    kind: "preview",
    text,
    range,
    selectedText,
    element: root,
    hostElement: root,
    richTarget,
  };
}

/**
 * 从事件目标读取非空选区；空选区 / 非可编辑元素返回 `null`（交由原生菜单放行）。
 *
 * 覆盖两类目标：① 真实 `input` / `textarea`；② 静态预览块 `.rf-inline-mark-static`
 * （块内 DOM 选区按纯文本下标解析，写回目标按元素从常驻映射里取）。
 */
export function readInlineMenuSelection(target: EventTarget | null): MenuSnapshot | null {
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
    const start = target.selectionStart ?? 0;
    const end = target.selectionEnd ?? start;
    if (end <= start) return null;
    const text = target.value;
    const selectedText = text.slice(start, end);
    if (!selectedText.trim()) return null;
    return {
      kind: "field",
      text,
      range: { start, end },
      selectedText,
      element: target,
      fieldElement: target,
      richTarget: getRichTargetFor(target),
    };
  }

  // 右键落点可能是文字节点（span 内的文本）：向上找到最近的元素再定位预览根。
  const element =
    target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
  if (element) {
    const root = element.closest<HTMLElement>(PREVIEW_ROOT_SELECTOR);
    if (root && root.isConnected) return previewSnapshot(root);
  }
  return null;
}
