// SPDX-License-Identifier: Apache-2.0
/**
 * 划词浮条抑制状态机的纯函数（ISSUE-004）：选区签名、关闭事件是否允许恢复一次。
 * 抽成纯模块便于单测；组件只负责把事件接进来、把闸门 ref 接上。
 */
import type { OverlayCloseEvent } from "../context-menu/overlayPresenceStore";

/** 一份选区的稳定身份：表单控件按元素 + 起止；窗口选区按锚点 / 焦点节点。 */
export interface SelectionSignature {
  kind: "control" | "window";
  /** 表单控件元素；窗口选区为 null。 */
  element: Element | null;
  /** 窗口选区的锚点 / 焦点节点；控件选区为 null。 */
  anchorNode: Node | null;
  focusNode: Node | null;
  start: number;
  end: number;
  text: string;
}

/** 读当前选区的稳定签名；折叠 / 空文本返回 null。 */
export function readSelectionSignature(win: Window): SelectionSignature | null {
  const active = win.document.activeElement;
  if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
    const start = active.selectionStart;
    const end = active.selectionEnd;
    if (typeof start !== "number" || typeof end !== "number" || start === end) return null;
    const text = active.value.slice(Math.min(start, end), Math.max(start, end));
    return {
      kind: "control",
      element: active,
      anchorNode: null,
      focusNode: null,
      start,
      end,
      text,
    };
  }
  const selection = win.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const text = selection.toString();
  if (!text.trim()) return null;
  return {
    kind: "window",
    element: null,
    anchorNode: selection.anchorNode,
    focusNode: selection.focusNode,
    start: 0,
    end: 0,
    text,
  };
}

/** 两份签名是否指向同一处未变选区（节点 / 元素用引用身份比对）。 */
export function sameSelectionSignature(
  a: SelectionSignature | null,
  b: SelectionSignature | null,
): boolean {
  if (!a || !b) return false;
  if (a.kind !== b.kind) return false;
  if (a.element !== b.element || a.anchorNode !== b.anchorNode || a.focusNode !== b.focusNode) {
    return false;
  }
  return a.start === b.start && a.end === b.end && a.text === b.text;
}

/**
 * 这次关闭是否允许划词条恢复一次。
 *
 * 仅当：菜单类浮层（`kind === "menu"`）按 Esc 取消（`reason === "escape"`）、
 * 当前已无任何其他占用、且当前选区与进入抑制时完全一致。其余路径一律不可恢复。
 */
export function isRecoverableClose(
  event: OverlayCloseEvent,
  remainingCount: number,
  current: SelectionSignature | null,
  entered: SelectionSignature | null,
): boolean {
  if (event.kind !== "menu" || event.reason !== "escape") return false;
  if (remainingCount > 0) return false;
  return sameSelectionSignature(current, entered);
}
