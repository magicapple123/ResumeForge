// SPDX-License-Identifier: Apache-2.0
/**
 * 行内格式字段的**选区链路辅助**（ISSUE-010 / ISSUE-008 / ISSUE-007），从 `InlineMarkTextArea`
 * 拆出以守住 500 行预算：
 *
 * 1. `textareaSelectionRange`：文本域选区 → 遮罩层用的可见文字区间（结构化 1:1；标记串换算）；
 * 2. `isSameEditorToolbar`：判断点击落在"同一条目的工具条 / 预览开关"（保留选区）还是别处；
 * 3. `useInlineMarkSelectionEffects`：
 *    - 聚焦期间 `document.selectionchange` 同步遮罩选区（鼠标在框外松开、双击选词等路径）；
 *    - 点画布 / 别的字段清选区高亮并回预览；点工具条 / 弹出层保留（靠工具条 `mousedown`
 *      已 `preventDefault`，这里冒泡阶段看 `defaultPrevented`）。
 */
import { useEffect, type RefObject } from "react";

import type { InlineRange } from "../layout/inlineMarks";
import {
  notifyInlineMarkState as notifyBridge,
  setPreviewFieldRange as setPreviewFieldRangeBridge,
} from "./lastFocusedTextarea";
import { isInlineMarkToolbarLayer } from "./inlineMarkPreview";
import { hasInlineMarks } from "./inlineMarkRuns";
import { visibleRangeOfSelection } from "./inlineMarkSelection";

/** 文本域当前选区（结构化 = 纯文本下标；标记串兼容路径 = 可见文字下标；空 = `null`）。 */
export function textareaSelectionRange(
  element: HTMLTextAreaElement,
  richMode: boolean,
  text: string,
): InlineRange | null {
  if (richMode) {
    const start = element.selectionStart ?? 0;
    const end = element.selectionEnd ?? start;
    return end > start ? { start, end } : null;
  }
  if (!hasInlineMarks(text)) return null;
  return visibleRangeOfSelection(text, element.selectionStart, element.selectionEnd);
}

/** 同一条目里与本字段共享行内格式链路的控件（工具条行 + 预览开关）。 */
export function isSameEditorToolbar(target: Element, host: HTMLElement): boolean {
  const editor = host.closest(".document-item-editor");
  if (!editor) return false;
  const toolbar = target.closest(".resume-typography-inline");
  if (toolbar) return toolbar.closest(".document-item-editor") === editor;
  const previewSwitch = target.closest(".document-inline-preview-switch");
  return Boolean(previewSwitch && previewSwitch.closest(".document-item-editor") === editor);
}

export interface SelectionEffectsOptions {
  hostRef: RefObject<HTMLDivElement | null>;
  syncSelectionRef: RefObject<(element: HTMLTextAreaElement) => void>;
  selectionRef: RefObject<InlineRange | null>;
  previewSelectionRef: RefObject<InlineRange | null>;
  activePreviewElementRef: RefObject<HTMLElement | null>;
  previewableRef: RefObject<boolean>;
  setSelection: (next: InlineRange | null) => void;
  setPreviewSelection: (next: InlineRange | null) => void;
  setEditing: (next: boolean) => void;
}

export function useInlineMarkSelectionEffects({
  hostRef,
  syncSelectionRef,
  selectionRef,
  previewSelectionRef,
  activePreviewElementRef,
  previewableRef,
  setSelection,
  setPreviewSelection,
  setEditing,
}: SelectionEffectsOptions): void {
  /**
   * ISSUE-010：聚焦期间监听 `selectionchange`——双击选词、拖选时 mouseup 落在框外、
   * 键盘扩选等路径不一定触发 `onSelect/onMouseUp/onKeyUp`，遮罩层高亮会丢。
   * 只在焦点仍在本 textarea 时同步；焦点在工具条/外部时不动已记住的选区。
   */
  useEffect(() => {
    const onSelectionChange = () => {
      const area = hostRef.current?.querySelector("textarea");
      if (!area || document.activeElement !== area) return;
      syncSelectionRef.current(area);
    };
    document.addEventListener("selectionchange", onSelectionChange);
    return () => document.removeEventListener("selectionchange", onSelectionChange);
  }, [hostRef, syncSelectionRef]);

  /**
   * ISSUE-008/010：点画布 / 别的字段 → 清高亮并回预览；点本条目工具条、预览开关或
   * 工具条弹出层（字号菜单 / 链接弹层 / 取色面板）→ 保留选区（用于读档位/应用格式）。
   * 冒泡阶段执行：工具条按钮自己的 `mousedown preventDefault` 已先跑过，`defaultPrevented`
   * 直接说明"这一下是工具条交互"。
   */
  useEffect(() => {
    const onMouseDown = (event: MouseEvent) => {
      if (event.defaultPrevented) return;
      const host = hostRef.current;
      if (!host) return;
      const target =
        event.target instanceof Element
          ? event.target
          : event.target instanceof Node
            ? event.target.parentElement
            : null;
      if (!target) return;
      if (host.contains(target)) return;
      if (isInlineMarkToolbarLayer(target)) {
        const inToolbar = target.closest(".resume-typography-inline");
        // 同条目工具条 / 预览开关 / portal 弹出层保留选区；别的条目的工具条按离开处理。
        if (!inToolbar || isSameEditorToolbar(target, host)) return;
      }
      let changed = false;
      if (selectionRef.current !== null) {
        selectionRef.current = null;
        setSelection(null);
        changed = true;
      }
      if (previewSelectionRef.current !== null) {
        previewSelectionRef.current = null;
        setPreviewSelection(null);
        changed = true;
      }
      const previewElement = activePreviewElementRef.current;
      if (previewElement) setPreviewFieldRangeBridge(previewElement, null);
      if (previewableRef.current) setEditing(false);
      if (changed) notifyBridge();
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [
    hostRef,
    selectionRef,
    previewSelectionRef,
    activePreviewElementRef,
    previewableRef,
    setSelection,
    setPreviewSelection,
    setEditing,
  ]);
}
