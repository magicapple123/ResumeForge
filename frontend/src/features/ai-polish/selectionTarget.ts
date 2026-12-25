// SPDX-License-Identifier: Apache-2.0
/**
 * 判定「当前这段选区能不能被 AI 润色」，并给出改写它所需要的全部信息。
 *
 * 纯函数（只读 DOM）：不注册监听、不发请求，便于单独测试。真正的监听与浮层在
 * `AiPolishLayer.tsx`。
 */
import { measureSelectionRect, type SelectionRect } from "./measureSelectionRect";

export type SelectionKind = "input" | "textarea" | "contenteditable" | "rich-preview";

/** 可编辑控件：`contenteditable` 的宿主还是普通 HTMLElement。 */
export type EditableElement = HTMLInputElement | HTMLTextAreaElement | HTMLElement;

/** 替换失败原因（ISSUE-006 下沉到本模块，`replaceSelection.ts` 再 re-export 避免循环依赖）。 */
export type ReplaceFailure = "detached" | "maxLength" | "no-selection";

/** 一次替换写回的结果：成功不带值，失败带原因。 */
export type ReplaceResult = { ok: true } | { ok: false; reason: ReplaceFailure };

export interface SelectionTarget {
  kind: SelectionKind;
  element: EditableElement;
  /** 选区在 `element.value`（或可编辑区文本）里的字符偏移。 */
  start: number;
  end: number;
  text: string;
  /** 选区矩形；量不到时退回元素矩形，供浮层定位。 */
  rect: SelectionRect;
  /**
   * 预览块（`rich-preview`）专用写回闭包：把 `[start, end)` 替换成新文字并写回 runs。
   * 其余 kind 不挂这条，走 `replaceSelection` 的元素 / contenteditable 分支。
   */
  replaceRich?: (nextText: string) => ReplaceResult;
}

/** 允许润色的 input 类型：`password`/`file`/`number` 这类不提供可用选区的除外。 */
const ALLOWED_INPUT_TYPES = new Set(["text", "search", "email", "url", "tel"]);

/**
 * 敏感字段：密钥、口令、令牌不该被送去模型。命中即整块禁用（连按钮都不出现），
 * 而不是提醒用户"注意隐私"——用户此刻正在复制粘贴密码，不该被打断。
 */
const SENSITIVE_FIELD = /password|secret|token|api[-_]?key/i;

/** 选区必然落在哪个可编辑区里（`contenteditable` 可以是嵌套的）。 */
function contentEditableHost(node: Node | null): HTMLElement | null {
  if (!node) return null;
  const element = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  const host = element?.closest('[contenteditable="true"]');
  return host instanceof HTMLElement ? host : null;
}

function looksSensitive(element: HTMLElement): boolean {
  const markers = [element.getAttribute("name"), element.id, element.getAttribute("autocomplete")];
  return markers.some((marker) => !!marker && SENSITIVE_FIELD.test(marker));
}

/**
 * 可见性判定只读计算样式的 `display`/`visibility` 与 `hidden` 属性。
 *
 * 刻意不用 `getClientRects().length`：那是"是否已布局"的判据，antd 弹窗在
 * 退场动画里、以及 jsdom 里都会返回空，会把功能整个判死。
 */
function isVisible(element: HTMLElement): boolean {
  if (element.hidden) return false;
  if (element.closest('[aria-hidden="true"]')) return false;
  const style = window.getComputedStyle(element);
  return style.display !== "none" && style.visibility !== "hidden";
}

/**
 * 这个元素是否「可以就地润色」。
 *
 * 排除项与理由：禁用/只读改不了（替换会失败）、**输入框形态**的 `role="combobox"`
 * 是 antd 选择器的查询输入（文字是过滤条件，不是要润色的内容）、`data-ai-polish-ignore`
 * 给页面自己留一个"这里别弹"的开关、敏感字段见 `SENSITIVE_FIELD`。
 *
 * combobox 只排除 `<input>`：`<textarea role="combobox">`（求职助手输入框为了斜杠面板
 * 的无障碍接线就是这么写的）里是用户真正要润色的正文；`contenteditable` 同理。
 */
export function isEditableElement(element: Element | null): element is HTMLElement {
  if (!(element instanceof HTMLElement)) return false;
  if (element.closest("[data-ai-polish-ignore]")) return false;

  if (element instanceof HTMLInputElement) {
    if (element.getAttribute("role") === "combobox") return false;
    if (!ALLOWED_INPUT_TYPES.has((element.type || "text").toLowerCase())) return false;
    if (element.disabled || element.readOnly) return false;
  } else if (element instanceof HTMLTextAreaElement) {
    if (element.disabled || element.readOnly) return false;
  } else if (element.getAttribute("contenteditable") !== "true") {
    return false;
  }

  if (looksSensitive(element)) return false;
  return isVisible(element);
}

function kindOf(element: HTMLElement): SelectionKind {
  if (element instanceof HTMLInputElement) return "input";
  if (element instanceof HTMLTextAreaElement) return "textarea";
  return "contenteditable";
}

/** 选区起点在可编辑区文本里的字符偏移（含内部换行与行内元素的文字）。 */
function textOffset(host: HTMLElement, container: Node, offset: number): number {
  const range = document.createRange();
  range.selectNodeContents(host);
  try {
    range.setEnd(container, offset);
  } catch {
    // 容器不在 host 里（DOM 刚被 React 换掉）：拿不到可信偏移，当 0 处理。
    return 0;
  }
  return range.toString().length;
}

function buildTarget(
  host: HTMLElement,
  kind: SelectionKind,
  start: number,
  end: number,
): SelectionTarget | null {
  if (end <= start) return null;
  const text =
    kind === "contenteditable"
      ? (window.getSelection()?.toString() ?? "")
      : (host as HTMLInputElement | HTMLTextAreaElement).value.slice(start, end);
  // 纯空白没有可润色的内容，发给模型只会花钱换来一段同样空的结果。
  if (!text.trim()) return null;

  const rect =
    measureSelectionRect({ kind: "contenteditable", element: host, start, end }) ??
    toSelectionRect(host.getBoundingClientRect());
  return { kind, element: host, start, end, text, rect };
}

function toSelectionRect(rect: DOMRect): SelectionRect {
  return {
    top: rect.top,
    left: rect.left,
    right: rect.right,
    bottom: rect.bottom,
    width: rect.width,
    height: rect.height,
  };
}

/** 一段「光标位置」：粘贴时用它决定插到哪儿，不含文本。 */
export interface CaretInsertion {
  kind: SelectionKind;
  element: EditableElement;
  start: number;
  end: number;
}

/**
 * 由 input / textarea 上的已知偏移构造写回目标（ISSUE-010）。
 *
 * 行内格式菜单（`InlineMarkContextMenu`）在右键那一刻已经从元素上读到了选区，不必再依赖
 * `document.activeElement` / `window.getSelection()` 重新判定；这里直接用给定偏移拼装
 * `SelectionTarget`，矩形量不到时退回元素自身矩形（与 `buildTarget` 同一兜底）。
 */
export function targetFromFieldSelection(
  element: HTMLInputElement | HTMLTextAreaElement,
  start: number,
  end: number,
): SelectionTarget | null {
  if (end <= start) return null;
  const text = element.value.slice(start, end);
  // 纯空白没有可润色的内容，发给模型只会花钱换来一段同样空的结果。
  if (!text.trim()) return null;
  const kind: SelectionKind = element instanceof HTMLTextAreaElement ? "textarea" : "input";
  const rect =
    measureSelectionRect({ kind, element, start, end }) ??
    toSelectionRect(element.getBoundingClientRect());
  return { kind, element, start, end, text, rect };
}

/**
 * 由**静态预览块**上的已知选区拼装写回目标（ISSUE-006）。
 *
 * 预览态没有文本域：写回不走 DOM，而是调用方传入的 `replaceRich` 闭包（按显式
 * `[start, end)` 替换 runs）。`element` 是常驻 `.rf-inline-mark-field` 宿主内的预览根节点，
 * 只用于浮层定位与可见性判定，`replaceSelection` 不直接改它。
 */
export function targetFromRichPreview(
  element: HTMLElement,
  start: number,
  end: number,
  text: string,
  replaceRich: (nextText: string) => ReplaceResult,
  rect?: SelectionRect,
): SelectionTarget | null {
  if (end <= start) return null;
  // 纯空白没有可润色的内容，发给模型只会花钱换来一段同样空的结果。
  if (!text.trim()) return null;
  return {
    kind: "rich-preview",
    element,
    start,
    end,
    text,
    rect: rect ?? elementRect(element),
    replaceRich,
  };
}

/**
 * 元素的矩形（按视口坐标）。
 *
 * 给「只有光标、没有选区」的场景兜一个定位值：`SelectionTarget.rect` 必填，而光标
 * 本身量不出矩形——退回元素矩形即可，那个矩形只用于浮层定位。
 */
export function elementRect(element: HTMLElement): SelectionRect {
  return toSelectionRect(element.getBoundingClientRect());
}

/**
 * 读出当前光标（或选区）在可编辑区里的字符偏移；不在可编辑区里时返回 `null`。
 *
 * 与 `getSelectionTarget` 的差别只在「允许折叠」：润色必须有选中的文字，而粘贴
 * 只要有落点。`email` 这类不暴露 `selectionStart` 的类型返回 `null`，由调用方
 * 退回「替换整个已选中的那段」。
 *
 * `preferred` 用来指定「先看这个元素」：右键菜单拿到焦点之后 `document.activeElement`
 * 已经是菜单本身了，但用户真正想粘贴的仍是原来那个输入框——它的 `selectionStart/End`
 * 在失焦后依然有效。
 */
export function getCaretInsertion(preferred?: EditableElement | null): CaretInsertion | null {
  const isField = (
    node: Element | null | undefined,
  ): node is HTMLInputElement | HTMLTextAreaElement =>
    node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement;

  const field = isField(preferred) && isEditableElement(preferred) ? preferred : null;
  if (field) {
    const start = field.selectionStart;
    const end = field.selectionEnd;
    if (start !== null && end !== null) {
      return { kind: kindOf(field), element: field, start, end };
    }
  }

  const active = document.activeElement;
  if (isField(active)) {
    if (!isEditableElement(active)) return null;
    const start = active.selectionStart;
    const end = active.selectionEnd;
    if (start === null || end === null) return null;
    return { kind: kindOf(active), element: active, start, end };
  }

  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const anchorHost = contentEditableHost(selection.anchorNode);
  const host =
    preferred instanceof HTMLElement && isEditableElement(preferred)
      ? (contentEditableHost(selection.anchorNode) ?? preferred)
      : anchorHost;
  if (!host || !isEditableElement(host)) return null;
  const range = selection.getRangeAt(0);
  if (!host.contains(range.startContainer)) return null;
  const start = textOffset(host, range.startContainer, range.startOffset);
  return {
    kind: "contenteditable",
    element: host,
    start,
    end: start + range.toString().length,
  };
}

/**
 * 读出当前选区；不可润色时返回 `null`。
 *
 * `contenteditable` 的选区在 `window.getSelection()` 里；`input`/`textarea` 的选区
 * 只挂在元素自身（`selectionStart/End`），而那个元素一定是当前聚焦的元素。
 */
export function getSelectionTarget(): SelectionTarget | null {
  const selection = window.getSelection();
  const host =
    selection && selection.rangeCount > 0 ? contentEditableHost(selection.anchorNode) : null;
  if (host && isEditableElement(host) && selection && !selection.isCollapsed) {
    const range = selection.getRangeAt(0);
    const start = textOffset(host, range.startContainer, range.startOffset);
    const end = start + range.toString().length;
    const target = buildTarget(host, "contenteditable", start, end);
    if (target) return target;
  }

  const active = document.activeElement;
  if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
    if (!isEditableElement(active)) return null;
    const start = active.selectionStart;
    const end = active.selectionEnd;
    // `type="email"` 等类型不暴露 selectionStart（规范允许返回 null）：拿不到偏移就
    // 无法替换，宁可不出按钮，也不做一次"改了但看不到"的操作。
    if (start === null || end === null) return null;
    return buildTarget(active, kindOf(active), start, end);
  }

  return null;
}
