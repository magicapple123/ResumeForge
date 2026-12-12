// SPDX-License-Identifier: Apache-2.0
/**
 * 岗位 JD 粘贴解析（Q-10 · #20）的任务结果与输入草稿。
 *
 * 两件事放一处，因为它们是同一个需求的上下半段（与 `claims/claimDraftStore.ts` 同构）：
 *
 * 1. **结果交回**：任务跑完时后端把 `{items, parse_engine, warnings}` 放进 `result_ref`，
 *    轮询层通过 `registerAiTaskResultSink` 交回这里。组件不再拿 Promise——这正是
 *    "切页继续"的前提：识别活在服务端，弹窗关掉也照样跑完，重开时从这里取结果。
 * 2. **输入草稿**：切成别的页再回来，粘贴框里的 JD 原文不该被清空。放 sessionStorage
 *    而不是后端：它只是"这一步还没提交的输入"，刷新页面保留、关掉浏览器即失效。
 *
 * 为什么 sink 注册在模块顶层：ESM 模块只求值一次，而每一次解析都是从本模块的弹窗
 * 发起的，所以模块必然已加载；放进 `useEffect` 会让"弹窗已卸载、任务刚完成"的那次
 * 派发落空。
 */
import type { ParsedJobDraft, RecognitionSource } from "../../types";
import { registerAiTaskResultSink } from "../../utils/aiTaskResultSink";

/** 本 kind 的后端结果形状（与 `JobMultiTextParseResult` 对齐）。 */
export interface JdParseTaskResult {
  taskId: number;
  items: ParsedJobDraft[];
  parseEngine: RecognitionSource;
  warnings: string[];
}

/** 本任务的 kind（与后端 `AI_TASK_KIND_JD_PARSE` 逐字一致）。 */
export const JD_PARSE_TASK_KIND = "jd_parse";

const INPUT_STORAGE_KEY = "resumeforge.jobs.jdParse.v1";

let latest: JdParseTaskResult | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** 订阅"有新结果"（组件卸载时退订）。 */
export function subscribeJdParseResult(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 当前待取的结果；`null` = 没有。 */
export function getJdParseResult(): JdParseTaskResult | null {
  return latest;
}

/**
 * 取走结果（写完界面后必须调用，否则下次打开弹窗会再"回填"一次同样的内容）。
 *
 * 带 `taskId` 时只认那一条：两次识别交错时，晚到的旧结果不该覆盖新结果。
 */
export function clearJdParseResult(taskId?: number): void {
  if (!latest) return;
  if (taskId !== undefined && latest.taskId !== taskId) return;
  latest = null;
  emit();
}

/** 读回未提交的粘贴原文；没有、或存储不可用（隐私模式）返回 `""`。 */
export function readJdParseInput(): string {
  try {
    return sessionStorage.getItem(INPUT_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

/** 记下未提交的粘贴原文；存储不可用时静默放弃（不能因为存草稿失败挡住识别）。 */
export function writeJdParseInput(rawText: string): void {
  try {
    sessionStorage.setItem(INPUT_STORAGE_KEY, rawText);
  } catch {
    /* 隐私模式 / 配额满：草稿只是便利，不该打断主流程 */
  }
}

/** 表单提交成功后清掉输入草稿：下一次打开应该是干净的。 */
export function clearJdParseInput(): void {
  try {
    sessionStorage.removeItem(INPUT_STORAGE_KEY);
  } catch {
    /* 同上 */
  }
}

/**
 * 接收一次任务结果（sink 本体，也供测试直接调用）。
 *
 * 生产路径由轮询层在任务完成时 `dispatchAiTaskResult(kind, id, result_ref)` 触发；
 * 测试直接调它，避免为了"造一次结果"而把整套轮询搬进组件测试。
 */
export function applyJdParseResult(taskId: number, data: Record<string, unknown> | null): void {
  latest = {
    taskId,
    items: Array.isArray(data?.items) ? (data.items as ParsedJobDraft[]) : [],
    parseEngine: (data?.parse_engine as RecognitionSource | undefined) ?? "local",
    warnings: Array.isArray(data?.warnings) ? (data.warnings as string[]) : [],
  };
  emit();
}

registerAiTaskResultSink(JD_PARSE_TASK_KIND, applyJdParseResult);
