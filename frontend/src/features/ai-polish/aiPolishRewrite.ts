// SPDX-License-Identifier: Apache-2.0
/**
 * AI 润色（ISSUE-001）的纯规则：两种改写动作的输入源、按钮可用性与任务配对。
 *
 * 结果态只有一组可见的要求框，两个按钮读同一份要求：
 * - `followUp`「在当前结果上改」：底稿 = 当前激活版本文本（含用户手改），要求必填；
 * - `compose`「从原文重新生成」：底稿 = 最初选区原文，要求可留空（通用润色）。
 * 这里不碰 React / 网络，便于单测钉住边界。
 */
import type { AiPolishMode, AiPolishRequest, AiPolishTaskResult } from "./aiPolishStore";

/** 与后端 `MAX_SELECTION_TEXT_CHARS` 同一口径：超过就不发请求，先说清楚为什么。 */
export const MAX_SELECTION_CHARS = 4000;
/** 与后端 `MAX_SELECTION_INSTRUCTION_CHARS` 同一口径。 */
export const MAX_INSTRUCTION_CHARS = 500;
/** 要求框下方常驻说明的 DOM id（输入框与两颗改写按钮的 aria-describedby 都指向它）。 */
export const REQUIREMENT_HELP_ID = "rf-ai-polish-requirement-help";

/** 在飞任务登记：用来忽略旧任务迟到的结果 / failed / cancelled 回调。 */
export interface ActiveAiPolishTask {
  taskId: number;
  key: string;
  mode: AiPolishMode;
  /** 真正送给模型的底稿（compose 是原文，followUp 是结果版本文本）。 */
  inputText: string;
  /** 选区原文（草稿按它恢复）。 */
  sourceText: string;
  instruction: string;
}

export interface PolishInputState {
  targetText: string;
  /** 当前激活版本文本；还没有结果时为空串。 */
  currentResult: string;
  /** 唯一可见要求框的当前值。 */
  requirement: string;
}

/** 选区原文是否超过单次上限。 */
export function selectionTooLong(targetText: string): boolean {
  return targetText.length > MAX_SELECTION_CHARS;
}

/** 当前结果版本文本是否超过单次上限（手改可能越改越长）。 */
export function resultTooLong(currentResult: string): boolean {
  return currentResult.length > MAX_SELECTION_CHARS;
}

/**
 * 计算一次改写要发给后端的 payload；不可发起时返回 `null`。
 *
 * 两个按钮都读同一个 `requirement`，彻底切断结果态暗读首轮隐藏要求的旧行为。
 */
export function buildPolishRequest(
  mode: AiPolishMode,
  state: PolishInputState,
): AiPolishRequest | null {
  const instruction = state.requirement.trim();
  if (mode === "compose") {
    if (selectionTooLong(state.targetText)) return null;
    return {
      text: state.targetText,
      instruction,
      mode,
      sourceText: state.targetText,
    };
  }
  if (!state.currentResult.trim() || !instruction || resultTooLong(state.currentResult)) {
    return null;
  }
  return {
    text: state.currentResult,
    instruction,
    mode,
    sourceText: state.targetText,
  };
}

/** 「在当前结果上改」是否可点：结果非空、未超长、且要求框里有非空白内容。 */
export function canContinueRewrite(state: PolishInputState): boolean {
  return buildPolishRequest("followUp", state) !== null;
}

/** 「从原文重新生成」是否可点：选区原文未超长（要求可留空）。 */
export function canRestartRewrite(state: PolishInputState): boolean {
  return buildPolishRequest("compose", state) !== null;
}

/** 结果是否属于当前在飞任务：按 taskId 精确配对，旧任务迟到一律不认。 */
export function matchesPolishTask(
  active: ActiveAiPolishTask | null,
  result: AiPolishTaskResult,
): boolean {
  return (
    active !== null &&
    active.taskId === result.taskId &&
    active.mode === result.mode &&
    active.inputText === result.text &&
    active.instruction === result.instruction
  );
}
