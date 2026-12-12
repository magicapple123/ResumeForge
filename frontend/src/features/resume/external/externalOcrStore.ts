// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历「识别文字」（Q-10 · #18）的任务结果。
 *
 * 结果只在 `result_ref` 里回一次（正文已经写进 `external_resume` 的新版本，属于业务表），
 * 所以这里只存"识别完了、哪份简历、多少字"——详情由组件按 id 重读一次。
 *
 * 为什么 sink 注册在模块顶层：每一次识别都从本模块的空态组件发起，模块必然已加载；
 * 放进 `useEffect` 会让"组件已卸载、任务刚完成"的那次派发落空（切页回来就是这种情形）。
 */
import { registerAiTaskResultSink } from "../../../utils/aiTaskResultSink";

/** 本任务的 kind（与后端 `AI_TASK_KIND_EXTERNAL_OCR` 逐字一致）。 */
export const EXTERNAL_OCR_TASK_KIND = "external_ocr";

/** 后端结果形状（`handle_external_ocr` 的 `result_ref`）。 */
export interface ExternalOcrTaskResult {
  taskId: number;
  resumeId: number;
  textChars: number;
  parser: string;
  warnings: string[];
}

let latest: ExternalOcrTaskResult | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** 订阅"有新结果"（组件卸载时退订）。 */
export function subscribeExternalOcrResult(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 当前待取的结果；`null` = 没有。 */
export function getExternalOcrResult(): ExternalOcrTaskResult | null {
  return latest;
}

/**
 * 取走结果（写完界面后必须调用，否则返回页面会再"回填"一次）。
 *
 * 带 `taskId` 时只认那一条：两次识别交错时，晚到的旧结果不该覆盖新结果。
 */
export function clearExternalOcrResult(taskId?: number): void {
  if (!latest) return;
  if (taskId !== undefined && latest.taskId !== taskId) return;
  latest = null;
  emit();
}

/** 接收一次任务结果（sink 本体，也供测试直接调用）。 */
export function applyExternalOcrResult(
  taskId: number,
  data: Record<string, unknown> | null,
): void {
  latest = {
    taskId,
    resumeId: Number(data?.external_resume_id ?? 0),
    textChars: Number(data?.text_chars ?? 0),
    parser: String(data?.parser ?? ""),
    warnings: Array.isArray(data?.warnings) ? (data.warnings as string[]) : [],
  };
  emit();
}

registerAiTaskResultSink(EXTERNAL_OCR_TASK_KIND, applyExternalOcrResult);
