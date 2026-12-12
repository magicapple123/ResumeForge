// SPDX-License-Identifier: Apache-2.0
/**
 * 投投「划词动作」的定位与区域判定（#27A）。
 *
 * 本文件只放**纯函数**：选区矩形的并集、浮条的落点、区域分类、区域 → 动作映射。
 * 事件订阅（selectionchange + 200ms debounce、mouseup 后一帧定位）在
 * `useTouTouSelection`；渲染在 `TouTouSelectionMenu`。这样"1 个字符 / 跨段落 /
 * 跨元素"三种定位可以脱离浏览器事件与布局直接测。
 *
 * ## 区域判定
 *
 * 优先读显式属性 `data-tou-tou-region`（页面可以自己标注，取值见
 * `TOU_TU_SELECTION_REGIONS`），否则按现有稳定锚点向上找：
 * - 剪贴板卡：`.tt-clipboard-card`（投投自己的卡）；
 * - 岗位描述：`.job-detail-text` / `.job-detail-text-section` / `[data-job-description]`；
 * - 简历经历：`.document-editor` / `[data-document-section]` / `.resume-wb-canvas` /
 *   `[data-field-path]`。
 *
 * 这些类名是各页面现有的真实锚点（`DocumentEditor` 的根、`JobDetailDrawer` 的正文、
 * `EntryLayoutPanel` 的字段行）。找不到就落到"任意文本"，永远不猜。
 */
import type { MessageKey } from "../../i18n";
import { anchoredPlacement } from "../../utils/anchoredPlacement";

export type TouTouSelectionRegion = "resume-experience" | "job-description" | "clipboard" | "text";

export const TOU_TU_SELECTION_REGIONS: readonly TouTouSelectionRegion[] = [
  "resume-experience",
  "job-description",
  "clipboard",
  "text",
];

export type TouTouSelectionActionId =
  | "rewrite"
  | "star"
  | "numbers"
  | "check-duplicates"
  | "jd-match"
  | "keywords"
  | "explain"
  | "copy"
  | "save-material"
  | "recognize"
  | "ask-assistant"
  | "reminder"
  | "translate";

/** 全部动作 id（顺序即设置页里新增项的稳定顺序；协议值，与后端 `TouTouSelectionActionId` 一致）。 */
export const TOU_TU_SELECTION_ACTION_IDS: readonly TouTouSelectionActionId[] = [
  "rewrite",
  "star",
  "numbers",
  "check-duplicates",
  "jd-match",
  "keywords",
  "explain",
  "copy",
  "save-material",
  "recognize",
  "ask-assistant",
  "reminder",
  "translate",
];

export function isSelectionActionId(value: string): value is TouTouSelectionActionId {
  return (TOU_TU_SELECTION_ACTION_IDS as readonly string[]).includes(value);
}

export const REGION_LABEL_KEYS: Record<TouTouSelectionRegion, MessageKey> = {
  "resume-experience": "touTou.selection.regionResume",
  "job-description": "touTou.selection.regionJob",
  clipboard: "touTou.selection.regionClipboard",
  text: "touTou.selection.regionText",
};

const ACTION_LABEL_KEYS: Record<TouTouSelectionActionId, MessageKey> = {
  rewrite: "touTou.selection.rewrite",
  star: "touTou.selection.star",
  numbers: "touTou.selection.numbers",
  "check-duplicates": "touTou.selection.checkDuplicates",
  "jd-match": "touTou.selection.jdMatch",
  keywords: "touTou.selection.keywords",
  explain: "touTou.selection.explain",
  copy: "touTou.selection.copy",
  "save-material": "touTou.selection.saveMaterial",
  recognize: "touTou.selection.recognize",
  "ask-assistant": "touTou.selection.askAssistant",
  reminder: "touTou.selection.reminder",
  translate: "touTou.selection.translate",
};

/**
 * 每个区域浮出哪些动作（详册 27A 的表格，顺序即浮条顺序）。
 *
 * 2026-12：所有区域都加了「问助手」（`ask-assistant`，在 `explain` 之后、`copy` 之前；
 * 简历经历那段没有 explain/copy，就排在它自己那一组的末尾）。
 * 「加提醒」「翻译」默认**不进**这张表——用户要在设置里自己开（见 `REGION_EXTRAS`）。
 */
const REGION_ACTIONS: Record<TouTouSelectionRegion, readonly TouTouSelectionActionId[]> = {
  "resume-experience": ["rewrite", "star", "numbers", "check-duplicates", "ask-assistant"],
  "job-description": ["jd-match", "keywords", "explain", "ask-assistant", "copy"],
  clipboard: ["recognize", "ask-assistant", "copy", "save-material"],
  text: ["explain", "ask-assistant", "copy", "save-material"],
};

/**
 * 每个区域**可选但不默认**的动作（设置页「显示动作」勾选框的来源之一）。
 *
 * 顺序：默认项在前（`REGION_ACTIONS`），这里按同一个稳定顺序追加。之所以不是一张
 * 全量常量表，是为了让"默认值"只有一份——否则勾选框与浮条会各写一份、慢慢漂移。
 */
const REGION_EXTRAS: Record<TouTouSelectionRegion, readonly TouTouSelectionActionId[]> = {
  "resume-experience": ["explain", "copy", "reminder", "translate"],
  "job-description": ["save-material", "reminder", "translate"],
  clipboard: ["explain", "reminder", "translate"],
  text: ["reminder", "translate"],
};

export function selectionActionsForRegion(
  region: TouTouSelectionRegion,
): readonly TouTouSelectionActionId[] {
  return REGION_ACTIONS[region];
}

/** 某区域**适用**的动作全集（默认项在前），供设置页逐区域渲染勾选框。 */
export function availableSelectionActions(
  region: TouTouSelectionRegion,
): readonly TouTouSelectionActionId[] {
  return [...REGION_ACTIONS[region], ...REGION_EXTRAS[region]];
}

const ACTION_ORDER_INDEX = new Map<TouTouSelectionActionId, number>(
  TOU_TU_SELECTION_ACTION_IDS.map((id, index) => [id, index]),
);

function byGlobalActionOrder(
  left: TouTouSelectionActionId,
  right: TouTouSelectionActionId,
): number {
  return (ACTION_ORDER_INDEX.get(left) ?? 0) - (ACTION_ORDER_INDEX.get(right) ?? 0);
}

/**
 * 设置页勾选框的分组 + 排序（Q-18）：`defaults`（默认显示）/ `optional`（默认不显示）。
 *
 * 两段内部都按**全站同一份动作顺序**（`TOU_TU_SELECTION_ACTION_IDS`）排，而不是各区域
 * 自己的浮条顺序——四个区域上下叠在同一张卡里，同一个动作落在同一列，用户扫一眼就能
 * 看出"这段文字会显示哪些、可以再开哪些"。**浮条本身的顺序不变**（仍用
 * `REGION_ACTIONS` 的人工排序）：那是按使用频率排的，与这里的对照表不是同一个用途。
 */
export function groupedSelectionActions(region: TouTouSelectionRegion): {
  defaults: TouTouSelectionActionId[];
  optional: TouTouSelectionActionId[];
} {
  return {
    defaults: [...REGION_ACTIONS[region]].sort(byGlobalActionOrder),
    optional: [...REGION_EXTRAS[region]].sort(byGlobalActionOrder),
  };
}

/** 设置里按区域覆盖的动作表（`selection_actions` 的落库形状；`string[]` 以便直接吃后端 JSON）。 */
export type SelectionActionOverrides = Partial<Record<TouTouSelectionRegion, readonly string[]>>;

/**
 * 解析某区域实际该显示的动作：有覆盖用覆盖，没有则回落到代码里的默认表（#13B）。
 *
 * 三条兜底都不许省：
 * - 覆盖里出现不认识的 id（版本回退 / 手改设置）→ 丢掉，不渲染成空按钮；
 * - 覆盖为空数组或全是非法 id → 回落到默认表（浮条只剩区域标签等于功能失效）；
 * - 重复 id → 去重保序（浮条上出现两个一样的按钮是明显 bug）。
 */
export function resolveSelectionActions(
  region: TouTouSelectionRegion,
  overrides?: SelectionActionOverrides,
): readonly TouTouSelectionActionId[] {
  const raw = overrides?.[region];
  if (!raw || raw.length === 0) return REGION_ACTIONS[region];
  const valid = [...new Set(raw.filter(isSelectionActionId))];
  return valid.length > 0 ? valid : REGION_ACTIONS[region];
}

export function selectionActionLabelKey(action: TouTouSelectionActionId): MessageKey {
  return ACTION_LABEL_KEYS[action];
}

/** 浮条与选区之间的间距（详册要求 8px）。 */
export const SELECTION_MENU_GAP = 8;
/** 浮条离视口边缘的最小距离。 */
export const SELECTION_VIEWPORT_MARGIN = 8;

export interface SelectionRect {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export function toSelectionRect(rect: {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width?: number;
  height?: number;
}): SelectionRect {
  const width = typeof rect.width === "number" ? rect.width : rect.right - rect.left;
  const height = typeof rect.height === "number" ? rect.height : rect.bottom - rect.top;
  return { top: rect.top, left: rect.left, right: rect.right, bottom: rect.bottom, width, height };
}

/**
 * 退化矩形的边长上限：宽或高不超过它就算 caret / 换行产生的空矩形。
 *
 * 实测（2026-12，/mail 的 HTML 正文，1440×950）：`range.getClientRects()` 会在
 * "选区终点落在下一段文本节点第 0 个字符"时额外给出 `width=0, height=19` 的矩形，
 * 它的 `top` 比最后一个有内容的矩形低**整整一行**（36.5px）。取并集会把 `bottom`
 * 拉到那一行，浮条因此落在选区下方一行——这正是「水平居中但对不齐」的成因。
 */
const MIN_SELECTION_RECT_SIDE = 1;

function unionOfRects(rects: readonly SelectionRect[]): SelectionRect | null {
  let top = Number.POSITIVE_INFINITY;
  let left = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (const rect of rects) {
    top = Math.min(top, rect.top);
    left = Math.min(left, rect.left);
    right = Math.max(right, rect.right);
    bottom = Math.max(bottom, rect.bottom);
  }
  if (!Number.isFinite(top) || !Number.isFinite(left)) return null;
  const width = Math.max(0, right - left);
  const height = Math.max(0, bottom - top);
  if (width === 0 && height === 0) return null;
  return { top, left, right, bottom, width, height };
}

/**
 * 选区矩形并集。
 *
 * 一个 Range 跨段落/跨元素时会给出多个矩形（每行一段、每个元素一段），取并集才能
 * 把浮条放在"整段选中"的下方；只取第一段会让浮条跑到第一行下面。
 *
 * **先丢掉退化矩形**（宽或高 ≤ 1px 的空矩形）：它们不是用户选中的内容，却可能落在
 * 下一行的行首，把并集的下沿拉低一整行（见 `MIN_SELECTION_RECT_SIDE` 的实测记录）。
 * 全被过滤时退回未过滤的并集——只选中一个零宽字符这类极端情况，浮条该出现还是出现。
 * 完全空（没有矩形，或全是 0 大小的 caret）返回 `null`，调用方据此不显示浮条。
 */
export function selectionAnchorRect(rects: readonly SelectionRect[]): SelectionRect | null {
  if (rects.length === 0) return null;
  const solid = rects.filter(
    (rect) => rect.width > MIN_SELECTION_RECT_SIDE && rect.height > MIN_SELECTION_RECT_SIDE,
  );
  return unionOfRects(solid.length > 0 ? solid : rects);
}

export interface MenuPlacement {
  top: number;
  left: number;
  placement: "below" | "above";
}

/**
 * 浮条落点：默认在选区下方 8px、水平居中；下方放不下就翻到上方，两侧夹回视口。
 *
 * 具体算法与行内格式右键菜单共用 `utils/anchoredPlacement`（"一处逻辑一份实现"）；
 * 这里只固定在投投这一侧的参数：居中、8px 间距、距视口 8px。
 */
export function selectionMenuPosition(
  anchor: SelectionRect,
  viewport: { width: number; height: number },
  menu: { width: number; height: number },
): MenuPlacement {
  const placement = anchoredPlacement(anchor, viewport, menu, {
    gap: SELECTION_MENU_GAP,
    margin: SELECTION_VIEWPORT_MARGIN,
  });
  return { top: placement.top, left: placement.left, placement: placement.side };
}

const REGION_ATTR = "data-tou-tou-region";
const CLIPBOARD_SELECTORS = [".tt-clipboard-card"];
const JOB_SELECTORS = [
  "[data-job-description]",
  ".job-detail-text",
  ".job-detail-text-section",
  ".job-detail-drawer",
];
const RESUME_SELECTORS = [
  "[data-resume-document]",
  "[data-document-section]",
  "[data-field-path]",
  ".document-editor",
  ".resume-wb-canvas",
  ".resume-wb-group",
];

function isRegion(value: string | null): value is TouTouSelectionRegion {
  return value !== null && (TOU_TU_SELECTION_REGIONS as readonly string[]).includes(value);
}

function closestElement(node: Node | null): Element | null {
  if (!node) return null;
  return node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
}

/** 选中文本落在哪一类区域（见文件头注释的锚点清单）。 */
export function classifySelectionRegion(node: Node | null): TouTouSelectionRegion {
  let element = closestElement(node);
  while (element) {
    const current: Element = element;
    const declared = current.getAttribute(REGION_ATTR);
    if (isRegion(declared)) return declared;
    if (CLIPBOARD_SELECTORS.some((selector) => current.matches(selector))) return "clipboard";
    if (JOB_SELECTORS.some((selector) => current.matches(selector))) return "job-description";
    if (RESUME_SELECTORS.some((selector) => current.matches(selector))) return "resume-experience";
    element = current.parentElement;
  }
  return "text";
}

export interface DomSelectionSnapshot {
  text: string;
  rect: SelectionRect;
  region: TouTouSelectionRegion;
}

/** 选中文本长度上限：与后端侧问端点的 `selection` 上限一致，超长截断而不是拒绝。 */
export const SELECTION_TEXT_MAX_CHARS = 4_000;

function nonEmptyText(value: string): string | null {
  const text = value.trim();
  if (!text) return null;
  return text.length > SELECTION_TEXT_MAX_CHARS ? text.slice(0, SELECTION_TEXT_MAX_CHARS) : text;
}

/** 读 `window.getSelection()`（页面正文里的划选）。 */
export function readWindowSelection(win: Window): DomSelectionSnapshot | null {
  const selection = win.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const text = nonEmptyText(selection.toString());
  if (!text) return null;
  const range = selection.getRangeAt(0);
  const rawRects =
    typeof range.getClientRects === "function" ? Array.from(range.getClientRects()) : [];
  const anchor = selectionAnchorRect(rawRects.map(toSelectionRect));
  if (!anchor) return null;
  return { text, rect: anchor, region: classifySelectionRegion(selection.anchorNode) };
}

const TEXT_INPUT_TYPES = new Set(["text", "search", "url", "email", "tel", "number"]);

/**
 * 读表单控件里的选择（简历编辑器大多用 `textarea` / `input`）。
 *
 * 这类选择**不进** `window.getSelection()`，所以必须单独读 `selectionStart/End`。
 * 控件内无法逐行量出选区矩形，这里退到控件矩形定位浮条——位置是控件而不是光标，
 * 这是刻意的近似（能点、不遮内容），不假装精确。
 */
export function readFormControlSelection(win: Window): DomSelectionSnapshot | null {
  const active = win.document.activeElement;
  if (!active) return null;
  const tag = active.tagName;
  const control =
    tag === "TEXTAREA"
      ? (active as HTMLTextAreaElement)
      : tag === "INPUT" && TEXT_INPUT_TYPES.has((active as HTMLInputElement).type)
        ? (active as HTMLInputElement)
        : null;
  if (!control) return null;
  const start = control.selectionStart;
  const end = control.selectionEnd;
  if (typeof start !== "number" || typeof end !== "number" || start === end) return null;
  const text = nonEmptyText(control.value.slice(Math.min(start, end), Math.max(start, end)));
  if (!text) return null;
  const rect = control.getBoundingClientRect();
  if (rect.width <= 0 && rect.height <= 0) return null;
  return {
    text,
    rect: toSelectionRect(rect),
    region: classifySelectionRegion(control),
  };
}

/** 当前有没有可操作的选中文本：先看表单控件，再看页面选区。 */
export function readActiveSelection(win: Window = window): DomSelectionSnapshot | null {
  return readFormControlSelection(win) ?? readWindowSelection(win);
}

/**
 * 只判断「有没有选中文本」，不需要量出矩形。
 *
 * 与 ``readActiveSelection`` 的区别：后者要求能算出选区矩形（jsdom 里恒为空、无头
 * 环境也可能拿不到），本函数只做文本判断。键盘入口用它做**闸门**（决定 mod+k 是接管
 * 还是让给全站搜索），面板真正打开时仍走 ``readActiveSelection`` 取快照。
 */
export function hasSelectedText(win: Window = window): boolean {
  const control = readFormControlSelectionText(win);
  if (control) return true;
  const selection = win.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return false;
  return Boolean(selection.toString().trim());
}

/** 表单控件内选中文本的**纯文本**判断（不依赖 getBoundingClientRect 的尺寸）。 */
function readFormControlSelectionText(win: Window): string | null {
  const active = win.document.activeElement;
  if (!active) return null;
  const tag = active.tagName;
  const control =
    tag === "TEXTAREA"
      ? (active as HTMLTextAreaElement)
      : tag === "INPUT" && TEXT_INPUT_TYPES.has((active as HTMLInputElement).type)
        ? (active as HTMLInputElement)
        : null;
  if (!control) return null;
  const start = control.selectionStart;
  const end = control.selectionEnd;
  if (typeof start !== "number" || typeof end !== "number" || start === end) return null;
  return nonEmptyText(control.value.slice(Math.min(start, end), Math.max(start, end)));
}
