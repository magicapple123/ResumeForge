// SPDX-License-Identifier: Apache-2.0
/**
 * 资料文本解析（Q-10 · #19）的任务结果与输入草稿。
 *
 * 与 `claims/claimDraftStore.ts` 同构，两件事放一处：
 *
 * 1. **结果交回**：任务跑完时后端把整份目录草稿（`sections` + `warnings` +
 *    `parse_engine` + `recognized_text`）放进 `result_ref`，轮询层经
 *    `registerAiTaskResultSink` 交回这里。hook 不再拿 Promise——切页 / 关掉弹窗后任务
 *    照样跑完，回来时从这里取结果；
 * 2. **输入草稿**：切成别的页再回来，粘贴框里的资料原文不该被清空。放 sessionStorage
 *    而不是后端：它只是"这一步还没提交的输入"。
 *
 * 草稿字段类型（`ProfileDraftSection` 等）也放这里：它们既是后端协议形状，也是本 store
 * 的载荷形状，放一处才不会出现"两套几乎一样的类型"。
 */
import type { RecognitionSource } from "../../types";
import { registerAiTaskResultSink } from "../../utils/aiTaskResultSink";

/** 本任务的 kind（与后端 `AI_TASK_KIND_PROFILE_PARSE` 逐字一致）。 */
export const PROFILE_PARSE_TASK_KIND = "profile_parse";

/** 服务端新目录草稿（与 backend/app/schemas/profile.py 的 ProfileDraft*Out 对齐）。 */
export interface ProfileDraftField {
  field_id: string;
  label: string;
  value: string;
}

export interface ProfileDraftEntry {
  fields: ProfileDraftField[];
}

export interface ProfileDraftSection {
  key: string;
  name: string;
  fields: ProfileDraftField[];
  /** 多条目分区解析出多条时出现，且**包含第一条**（见 profile_catalog_draft.py）。 */
  entries?: ProfileDraftEntry[] | null;
}

/** 本 kind 的后端结果形状。 */
export interface ProfileParseTaskResult {
  taskId: number;
  sections: ProfileDraftSection[];
  warnings: string[];
  parseEngine: RecognitionSource;
  recognizedText: string;
}

const INPUT_STORAGE_KEY = "resumeforge.profile.parseText.v1";

let latest: ProfileParseTaskResult | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** 订阅"有新结果"（组件卸载时退订）。 */
export function subscribeProfileParseResult(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 当前待取的结果；`null` = 没有。 */
export function getProfileParseResult(): ProfileParseTaskResult | null {
  return latest;
}

/**
 * 取走结果（写完界面后必须调用，否则下次打开弹窗会再"回填"一次）。
 *
 * 带 `taskId` 时只认那一条：两次识别交错时，晚到的旧结果不该覆盖新结果。
 */
export function clearProfileParseResult(taskId?: number): void {
  if (!latest) return;
  if (taskId !== undefined && latest.taskId !== taskId) return;
  latest = null;
  emit();
}

/** 读回未提交的粘贴原文；没有、或存储不可用（隐私模式）返回 `""`。 */
export function readProfileParseInput(): string {
  try {
    return sessionStorage.getItem(INPUT_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

/** 记下未提交的粘贴原文；存储不可用时静默放弃。 */
export function writeProfileParseInput(rawText: string): void {
  try {
    sessionStorage.setItem(INPUT_STORAGE_KEY, rawText);
  } catch {
    /* 隐私模式 / 配额满：草稿只是便利，不该打断主流程 */
  }
}

/** 写入表单后清掉输入草稿。 */
export function clearProfileParseInput(): void {
  try {
    sessionStorage.removeItem(INPUT_STORAGE_KEY);
  } catch {
    /* 同上 */
  }
}

/** 接收一次任务结果（sink 本体，也供测试直接调用）。 */
export function applyProfileParseResult(
  taskId: number,
  data: Record<string, unknown> | null,
): void {
  latest = {
    taskId,
    sections: Array.isArray(data?.sections) ? (data.sections as ProfileDraftSection[]) : [],
    warnings: Array.isArray(data?.warnings) ? (data.warnings as string[]) : [],
    parseEngine: (data?.parse_engine as RecognitionSource | undefined) ?? "local",
    recognizedText: String(data?.recognized_text ?? ""),
  };
  emit();
}

registerAiTaskResultSink(PROFILE_PARSE_TASK_KIND, applyProfileParseResult);
