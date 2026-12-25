// SPDX-License-Identifier: Apache-2.0
/**
 * 行内格式工具条的**状态视图模型**（ISSUE-007）：从当前选区实时算出四枚按钮的三态、
 * tooltip / aria 文案、字号徽标与颜色 hex。
 *
 * 纯读（不写状态）、每次渲染现算（外层用 `useSyncExternalStore` 订阅选区/焦点/runs 变化）：
 * - 选区来源优先级：预览块选区 → 实时输入框选区 → 非聚焦时的记忆选区；
 * - 图标状态口径：整段同一值 = `all` / 部分或多值 = `mixed` / 无 = `none`（见 `richRuns`）。
 */
import { t, type MessageKey } from "../../../i18n";
import type { InlineRange } from "./inlineMarks";
import type { FormatStateResult, RichValue } from "../inline/richRuns";
import { formatStateIn } from "../inline/richRuns";
import {
  getActivePreviewField,
  getFocusedField,
  getPreviewRichSelection,
  getRememberedRange,
  getRichTargetFor,
  type RichFieldTarget,
} from "../editor/lastFocusedTextarea";

/** 图标按钮三态（同时映射到 `aria-pressed` 与 `data-state`）。 */
export type ButtonState = "active" | "mixed" | "inactive";

export function stateToPressed(state: ButtonState): "true" | "false" | "mixed" {
  if (state === "active") return "true";
  if (state === "mixed") return "mixed";
  return "false";
}

/** 失败原因 → 用户提示；三条文案都在 zh-CN.typography.ts。 */
export const HINT_KEYS: Record<"noTarget" | "selectFirst" | "invalidUrl", MessageKey> = {
  noTarget: "typography.inline.noTarget",
  selectFirst: "typography.inline.selectFirst",
  invalidUrl: "typography.inline.invalidUrl",
};

/** 一次点击读到的编辑对象：文本 + 该用哪一段（可能是空区间 = 光标）。 */
export interface Picked {
  text: string;
  range: InlineRange;
  /** 选区来自静态预览块（预览里没有"光标处插入"链接的语义）。 */
  fromPreview?: boolean;
  /** 显式结构化写回目标；没有 = 该字段走标记串兼容路径。 */
  richTarget?: RichFieldTarget | null;
}

/** 把记忆里的区间夹到当前文本长度内（文本可能已经变短：撤销、AI 改写）。 */
export function clampToText(text: string, range: InlineRange): InlineRange {
  const start = Math.max(0, Math.min(range.start, range.end, text.length));
  const end = Math.max(start, Math.min(Math.max(range.start, range.end), text.length));
  return { start, end };
}

/** 当前选区（预览选区优先 → 实时输入框选区 → 非聚焦时记忆选区）；没有结构化目标 = null。 */
export function currentFormatRange(): { value: RichValue; range: InlineRange } | null {
  const preview = getPreviewRichSelection();
  if (preview) return { value: preview.target.read(), range: preview.range };
  const element = getFocusedField();
  if (!element) return null;
  const target = getRichTargetFor(element);
  if (!target) return null;
  const start = element.selectionStart ?? 0;
  const end = element.selectionEnd ?? start;
  if (end > start) return { value: target.read(), range: { start, end } };
  // 焦点已离开文本域（工具条 / 弹出层）时读记住的选区；焦点还在文本域且已折叠 = 真的没有选区。
  if (document.activeElement !== element) {
    const remembered = getRememberedRange();
    if (remembered && remembered.end > remembered.start) {
      const value = target.read();
      const range = clampToText(value.text, remembered);
      if (range.end > range.start) return { value, range };
    }
  }
  return null;
}

export interface ToolbarStates {
  bold: FormatStateResult<boolean>;
  size: FormatStateResult<number>;
  color: FormatStateResult<string>;
  link: FormatStateResult<string>;
}

const EMPTY_STATES: ToolbarStates = {
  bold: { state: "none" },
  size: { state: "none" },
  color: { state: "none" },
  link: { state: "none" },
};

export function readFormatStates(): ToolbarStates {
  const active = currentFormatRange();
  if (!active) return EMPTY_STATES;
  return {
    bold: formatStateIn(active.value, active.range, "bold"),
    size: formatStateIn(active.value, active.range, "size"),
    color: formatStateIn(active.value, active.range, "color"),
    link: formatStateIn(active.value, active.range, "link"),
  };
}

export interface ToolbarButtonView {
  state: ButtonState;
  tooltip: string;
  ariaLabel: string;
}

export interface ToolbarView {
  bold: ToolbarButtonView;
  size: ToolbarButtonView & { badge: string | null };
  color: ToolbarButtonView & { colorHex: string | null };
  link: ToolbarButtonView & { url: string | null };
}

/** 预览块存在但没选区时，`readPicked` 用的"折叠在末尾"目标文本。 */
export function previewPlaceholderText(): string | null {
  const previewField = getActivePreviewField();
  return previewField ? previewField.target.read().text : null;
}

/** 把工具条四枚按钮的显示模型一次算好（基础 aria-label 保持原名，有当前值时追加）。 */
export function readToolbarView(): ToolbarView {
  const states = readFormatStates();

  const boldState: ButtonState =
    states.bold.state === "all" ? "active" : states.bold.state === "mixed" ? "mixed" : "inactive";
  const boldTooltip =
    boldState === "active"
      ? t("typography.inline.boldActive")
      : boldState === "mixed"
        ? t("typography.inline.boldMixed")
        : t("typography.inline.bold");

  const sizeValue = typeof states.size.value === "number" ? states.size.value : null;
  const sizeIsCustom = states.size.state === "all" && sizeValue !== null && sizeValue !== 1;
  const sizeState: ButtonState = sizeIsCustom
    ? "active"
    : states.size.state === "mixed"
      ? "mixed"
      : "inactive";
  const sizePercent = sizeIsCustom && sizeValue !== null ? `${Math.round(sizeValue * 100)}%` : null;
  const sizeBaseAria = t("typography.inline.sizeAria");
  const sizeTooltip = sizePercent
    ? t("typography.inline.sizeValue", { value: sizePercent })
    : sizeState === "mixed"
      ? t("typography.inline.sizeMixed")
      : t("typography.inline.size");

  const colorHex =
    states.color.state === "all" && typeof states.color.value === "string"
      ? states.color.value
      : null;
  const colorState: ButtonState = colorHex
    ? "active"
    : states.color.state === "mixed"
      ? "mixed"
      : "inactive";
  const colorBaseAria = t("typography.inline.color");
  const colorTooltip = colorHex
    ? t("typography.inline.colorValue", { value: colorHex })
    : colorState === "mixed"
      ? t("typography.inline.colorMixed")
      : t("typography.inline.color");

  const linkUrl =
    states.link.state === "all" && typeof states.link.value === "string" ? states.link.value : null;
  const linkState: ButtonState = linkUrl
    ? "active"
    : states.link.state === "mixed"
      ? "mixed"
      : "inactive";
  const linkBaseAria = t("typography.inline.linkAria");
  const linkTooltip = linkUrl
    ? t("typography.inline.linkValue", { value: linkUrl })
    : linkState === "mixed"
      ? t("typography.inline.linkMixed")
      : t("typography.inline.link");

  return {
    bold: {
      state: boldState,
      tooltip: boldTooltip,
      ariaLabel: t("typography.inline.boldAria"),
    },
    size: {
      state: sizeState,
      tooltip: sizeTooltip,
      ariaLabel: sizePercent ? `${sizeBaseAria} · ${sizePercent}` : sizeBaseAria,
      badge: sizePercent,
    },
    color: {
      state: colorState,
      tooltip: colorTooltip,
      ariaLabel: colorHex ? `${colorBaseAria} · ${colorHex}` : colorBaseAria,
      colorHex,
    },
    link: {
      state: linkState,
      tooltip: linkTooltip,
      ariaLabel: linkUrl ? `${linkBaseAria} · ${linkUrl}` : linkBaseAria,
      url: linkUrl,
    },
  };
}
