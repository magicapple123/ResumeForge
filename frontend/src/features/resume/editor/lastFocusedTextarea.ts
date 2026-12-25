// SPDX-License-Identifier: Apache-2.0
/**
 * 「最近一次聚焦的字段输入框」注册表 + 就地写回（R-11 / F22 的编辑入口）。
 *
 * ## 为什么需要它
 *
 * 行内格式按钮（`InlineMarkButtons`、右键菜单）**不持有内容**：它只读"当前在编辑哪个
 * 输入框"的选区，再把改好的新串写回去。而制作台里输入框是受控组件（antd `Input` /
 * `Input.TextArea` → React state），所以写回不能只改 DOM：必须同时让 React 收到 `input`
 * 事件，否则下一次重渲染会把用户的修改擦掉。
 *
 * ## 单行与多行同一套规则（F22）
 *
 * 以前这里写死 `HTMLTextAreaElement`，于是日期区间、列表逐项、作者名、字段名这些
 * **单行 `Input`** 根本进不来——选中文字点工具条只会得到「先点中要修改的文本框」。
 * 现在类型是 `HTMLInputElement | HTMLTextAreaElement`，写回按 `instanceof` 选对应原型的
 * value setter；两者都支持 `selectionStart/End` 与 `setSelectionRange`。
 *
 * ## 记住选区（F22）
 *
 * 点工具条会让输入框失焦，部分浏览器在 blur 后把 `selectionStart` 复位到末尾，
 * 于是"刚选好文字 → 点按钮"这一拍读不到选区。登记时挂上 `select / keyup / mouseup`
 * 三个监听，记下**最近一次非空**选区；`blur` **不清理**（那正是要用的时刻）。
 * 监听只在登记时挂一次（`WeakSet` 去重），所以每个用 `onFocus` 登记过的输入框都自动具备。
 */
import type { InlineEdit, InlineRange } from "../layout/inlineMarks";
import type { RichValue } from "../inline/richRuns";

/** 能被行内格式写入的目标：单行 `Input` 与多行 `Input.TextArea`。 */
export type InlineMarkField = HTMLInputElement | HTMLTextAreaElement;

let lastFocused: InlineMarkField | null = null;
let remembered: { element: InlineMarkField; range: InlineRange } | null = null;
const WATCHED = new WeakSet<InlineMarkField>();

/**
 * ISSUE-007：工具栏图标状态订阅。
 *
 * 选区（文本域 / 预览静态块）、焦点、runs 写回都会改变"当前选区是什么格式"；工具条是
 * 兄弟组件而不是父组件，所以用一个模块级版本号做 `useSyncExternalStore` 的通知源。
 * 版本号只增不减、是稳定原始值（不能每次新建对象）。
 */
const STATE_LISTENERS = new Set<() => void>();
let stateVersion = 0;

export function subscribeInlineMarkState(listener: () => void): () => void {
  STATE_LISTENERS.add(listener);
  return () => {
    STATE_LISTENERS.delete(listener);
  };
}

export function getInlineMarkStateVersion(): number {
  return stateVersion;
}

/** 通知工具栏等订阅方重新读取选区/格式状态（幂等、可在事件回调里直接调）。 */
export function notifyInlineMarkState(): void {
  stateVersion += 1;
  for (const listener of STATE_LISTENERS) listener();
}

/** 当前实时选区；空区间返回 `null`（空选区不是"选过"，不该被记住）。 */
function liveSelection(element: InlineMarkField): InlineRange | null {
  const start = element.selectionStart ?? 0;
  const end = element.selectionEnd ?? start;
  return end > start ? { start, end } : null;
}

function remember(element: InlineMarkField): void {
  const range = liveSelection(element);
  if (!range) return;
  if (
    remembered &&
    remembered.element === element &&
    remembered.range.start === range.start &&
    remembered.range.end === range.end
  ) {
    return;
  }
  remembered = { element, range };
}

/** 挂一次监听：选区变化（含拖选、键盘扩选、"全选"）都更新记忆。 */
function watch(element: InlineMarkField): void {
  if (WATCHED.has(element)) return;
  WATCHED.add(element);
  const capture = () => {
    const before = remembered;
    remember(element);
    if (remembered !== before) notifyInlineMarkState();
  };
  element.addEventListener("select", capture);
  element.addEventListener("keyup", capture);
  element.addEventListener("mouseup", capture);
}

/** 输入框聚焦时登记（各编辑器在自己的 `onFocus` 里调用，见 `registerInlineMarkField`）。 */
export function markFocusedField(element: InlineMarkField | null): void {
  lastFocused = element;
  if (previewField) previewField = null;
  if (element) {
    watch(element);
    remember(element);
  }
  notifyInlineMarkState();
}

/** 取最近聚焦且仍在文档里的输入框；脱离文档就当作没有（弹窗关掉后不该再命中）。 */
export function getFocusedField(): InlineMarkField | null {
  if (lastFocused && lastFocused.isConnected) return lastFocused;
  return null;
}

/**
 * 最近一次非空选区（只在**同一个**输入框上有效）。
 *
 * 文本可能已经变短（撤销、AI 改写），所以返回值由调用方再夹到当前长度内
 * （`InlineMarkButtons.clampToText` 已在做）。
 */
export function getRememberedRange(): InlineRange | null {
  const element = getFocusedField();
  if (!element || !remembered || remembered.element !== element) return null;
  return remembered.range;
}

/** 输入框 focus 时登记的"选区同步器"（`InlineMarkTextArea` 的 `syncSelection`）。 */
const SELECTION_SYNCS = new WeakMap<InlineMarkField, (element: InlineMarkField) => void>();

/**
 * 登记选区同步器：`applyInlineEdit` 恢复 `setSelectionRange` 之后回调它，让遮罩层的
 * `.rf-inline-mark-selection` 按新选区重新画出来（ISSUE-008/010：只 `setSelectionRange`
 * 不补 state，高亮会一直停在旧值 / 空白）。
 */
export function registerSelectionSync(
  element: InlineMarkField,
  sync: (element: InlineMarkField) => void,
): void {
  SELECTION_SYNCS.set(element, sync);
}

/**
 * 把一次行内标记编辑写回那个输入框（含 React 事件与选区恢复）。
 *
 * `elementOverride` 用于菜单快照已固化目标的场景（ISSUE-006）：右键那一刻记下的字段
 * 可能在点菜单项时已失焦 / 被别的字段顶替，`getFocusedField()` 拿到的不是同一个；
 * 不传时维持原口径（最近聚焦字段）。
 */
export function applyInlineEdit(edit: InlineEdit, elementOverride?: InlineMarkField | null): void {
  const element = elementOverride ?? getFocusedField();
  if (!element) return;
  const prototype =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  setter?.call(element, edit.text);
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.focus();
  element.setSelectionRange(edit.start, edit.end);
  remembered = { element, range: { start: edit.start, end: edit.end } };
  SELECTION_SYNCS.get(element)?.(element);
  notifyInlineMarkState();
}

/**
 * I-13：**结构化（runs）字段**的写回契约。
 *
 * 标记版走 `applyInlineEdit`：把新源串塞回 DOM 再派发 `input`。结构化字段没有"新源串"——
 * `value` 恒为纯文本，样式是旁挂的 runs，所以写回必须回到文档（`onChange` → patch item），
 * 由 React 重新渲染文本域。
 *
 * 选区坐标与文本域 1:1（纯文本没有隐形标记），不再需要源串 ↔ 可见文字换算。
 */
export interface RichFieldTarget {
  /** 读当前值（受控 props 的最新一份）。 */
  read: () => RichValue;
  /** 写回并恢复选区（`selection` 是纯文本下标）。 */
  commit: (next: RichValue, selection: InlineRange) => void;
}

const RICH_TARGETS = new WeakMap<InlineMarkField, RichFieldTarget>();

/** 字段把"自己是一份结构化字段"登记进来（与 `markFocusedField` 同一拍，见 `InlineMarkTextArea`）。 */
export function registerRichField(element: InlineMarkField, target: RichFieldTarget): void {
  RICH_TARGETS.set(element, target);
}

/**
 * ISSUE-010/007：**静态预览块**登记的活动目标。
 *
 * 预览态没有文本域（`shotStatic` 时文本域不挂载），`getFocusedField()` 返回 `null`，
 * 工具条自然读不到目标——这正是"预览里选字点加粗报 `typography.inline.noTarget`"的原因。
 * 预览块在用户选中其中的文字（或刚从文本域提交切回预览并保留了刚提交的选区）时登记进来：
 * 带一份 `RichFieldTarget`（读最新值 / 写回 runs）+ 当前记忆的纯文本选区。
 *
 * 只保留**一块**：多块同时预览时，最后交互（选中/提交）的那块是活动目标，避免把 A 字段的
 * 选区写进 B 字段。焦点回到任意真实输入框（`markFocusedField`）即让位清空。
 */
interface PreviewFieldEntry {
  element: HTMLElement;
  target: RichFieldTarget;
  range: InlineRange | null;
}

let previewField: PreviewFieldEntry | null = null;

/**
 * 预览块元素 → 结构化写回器的常驻映射（ISSUE-006）。
 *
 * 活动预览块（`previewField`）一次只留一块，但菜单快照需要在**任意**已挂载预览块上
 * 按元素查目标——A 字段预览块被右键时，活动标记可能刚被 B 字段抢占。WeakMap 以元素为键，
 * 块卸载后随 GC 回收，不需要手工逐个注销。
 */
const PREVIEW_TARGETS = new WeakMap<HTMLElement, RichFieldTarget>();

/** 把静态预览块登记为活动预览目标（同一元素重复登记只刷新 target，不清选区）。 */
export function registerPreviewField(element: HTMLElement, target: RichFieldTarget): void {
  PREVIEW_TARGETS.set(element, target);
  if (previewField && previewField.element === element) {
    previewField.target = target;
    return;
  }
  previewField = { element, target, range: null };
  notifyInlineMarkState();
}

/** 更新预览块记住的选区（`null` = 清空高亮/选区；非空区间才有效）。 */
export function setPreviewFieldRange(element: HTMLElement, range: InlineRange | null): void {
  if (!previewField || previewField.element !== element) return;
  const next = range && range.end > range.start ? { start: range.start, end: range.end } : null;
  const prev = previewField.range;
  if ((!prev && !next) || (prev && next && prev.start === next.start && prev.end === next.end)) {
    return;
  }
  previewField.range = next;
  notifyInlineMarkState();
}

/** 预览块卸载 / 退出预览时注销（只注销自己）。 */
export function clearPreviewField(element: HTMLElement): void {
  PREVIEW_TARGETS.delete(element);
  if (!previewField || previewField.element !== element) return;
  previewField = null;
  notifyInlineMarkState();
}

/** 按预览块元素取结构化写回器（不要求它是当前活动块；ISSUE-006 菜单快照用）。 */
export function getRichTargetForPreview(element: HTMLElement): RichFieldTarget | null {
  return PREVIEW_TARGETS.get(element) ?? null;
}

/** 当前活动预览块（仍挂在文档里）。 */
export function getActivePreviewField(): {
  element: HTMLElement;
  target: RichFieldTarget;
  range: InlineRange | null;
} | null {
  if (!previewField || !previewField.element.isConnected) return null;
  return previewField;
}

/** 预览块上的**非空**选区（`readPicked` 的最高优先级来源）。 */
export function getPreviewRichSelection(): { target: RichFieldTarget; range: InlineRange } | null {
  const field = getActivePreviewField();
  if (!field || !field.range) return null;
  const value = field.target.read();
  const start = Math.max(0, Math.min(field.range.start, value.text.length));
  const end = Math.max(start, Math.min(field.range.end, value.text.length));
  if (end <= start) return null;
  return { target: field.target, range: { start, end } };
}

/** 某个输入框登记的结构化写回器（不要求它当前聚焦；工具栏图标状态读取用）。 */
export function getRichTargetFor(element: InlineMarkField): RichFieldTarget | null {
  return RICH_TARGETS.get(element) ?? null;
}

/**
 * 当前结构化写回器：聚焦中的真实输入框优先（编辑态），否则回落到活动预览块（ISSUE-007）。
 *
 * 工具条 / 右键菜单在改样式前先问这一句：有就走 runs（写磁盘），没有才退回标记串（兼容读）。
 */
export function getRichTarget(): RichFieldTarget | null {
  const element = getFocusedField();
  if (element) {
    const target = RICH_TARGETS.get(element);
    if (target) return target;
  }
  const preview = getActivePreviewField();
  return preview ? preview.target : null;
}

/** 测试用：清掉登记与记忆，避免用例之间互相命中。 */
export function resetInlineMarkFieldsForTests(): void {
  lastFocused = null;
  remembered = null;
  previewField = null;
}
