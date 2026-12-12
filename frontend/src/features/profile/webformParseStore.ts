// SPDX-License-Identifier: Apache-2.0
/**
 * 网申资料解析（Q-10 · #19）的任务结果与输入草稿。
 *
 * 与「资料文本解析」同构（`profile/profileParseStore.ts`），两件事放一处：
 *
 * 1. **结果交回**：任务跑完时后端把 `{values, custom, warnings, parse_engine,
 *    recognized_text}` 放进 `result_ref`，轮询层经 `registerAiTaskResultSink` 交回这里。
 *    hook 不再拿 Promise——切页 / 关掉弹窗后任务照样跑完，回来时从这里取结果；
 * 2. **输入草稿**：切页回来，粘贴框里的原文不该被清空（sessionStorage，关掉浏览器即失效）。
 */
import type { RecognitionSource, WebFormExtraProfileParsedItem } from "../../types";
import { registerAiTaskResultSink } from "../../utils/aiTaskResultSink";

/** 本任务的 kind（与后端 `AI_TASK_KIND_WEBFORM_PARSE` 逐字一致）。 */
export const WEBFORM_PARSE_TASK_KIND = "webform_parse";

export const WEBFORM_PARSE_INPUT_KEY = "resumeforge.webform.parseText.v1";

/** 本 kind 的后端结果形状（`WebFormExtraProfileParseOut` 的四个字段）。 */
export interface WebformParseTaskResult {
  taskId: number;
  values: Record<string, string>;
  custom: WebFormExtraProfileParsedItem[];
  warnings: string[];
  parseEngine: RecognitionSource;
  recognizedText: string;
}

let latest: WebformParseTaskResult | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** 订阅"有新结果"（组件卸载时退订）。 */
export function subscribeWebformParseResult(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 当前待取的结果；`null` = 没有。 */
export function getWebformParseResult(): WebformParseTaskResult | null {
  return latest;
}

/**
 * 取走结果（写完界面后必须调用，否则下次打开弹窗会再"回填"一次）。
 *
 * 带 `taskId` 时只认那一条：两次识别交错时，晚到的旧结果不该覆盖新结果。
 */
export function clearWebformParseResult(taskId?: number): void {
  if (!latest) return;
  if (taskId !== undefined && latest.taskId !== taskId) return;
  latest = null;
  emit();
}

/** 读回未提交的粘贴原文；没有、或存储不可用（隐私模式）返回 `""`。 */
export function readWebformParseInput(): string {
  try {
    return sessionStorage.getItem(WEBFORM_PARSE_INPUT_KEY) ?? "";
  } catch {
    return "";
  }
}

/** 记下未提交的粘贴原文；存储不可用时静默放弃。 */
export function writeWebformParseInput(rawText: string): void {
  try {
    sessionStorage.setItem(WEBFORM_PARSE_INPUT_KEY, rawText);
  } catch {
    /* 隐私模式 / 配额满：草稿只是便利，不该打断主流程 */
  }
}

/** 写入草稿后清掉输入。 */
export function clearWebformParseInput(): void {
  try {
    sessionStorage.removeItem(WEBFORM_PARSE_INPUT_KEY);
  } catch {
    /* 同上 */
  }
}

/** 接收一次任务结果（sink 本体，也供测试直接调用）。 */
export function applyWebformParseResult(
  taskId: number,
  data: Record<string, unknown> | null,
): void {
  latest = {
    taskId,
    values:
      data && typeof data.values === "object" && data.values !== null
        ? (data.values as Record<string, string>)
        : {},
    custom: Array.isArray(data?.custom)
      ? (data.custom as WebFormExtraProfileParsedItem[])
      : [],
    warnings: Array.isArray(data?.warnings) ? (data.warnings as string[]) : [],
    parseEngine: (data?.parse_engine as RecognitionSource | undefined) ?? "local",
    recognizedText: String(data?.recognized_text ?? ""),
  };
  emit();
}

registerAiTaskResultSink(WEBFORM_PARSE_TASK_KIND, applyWebformParseResult);
