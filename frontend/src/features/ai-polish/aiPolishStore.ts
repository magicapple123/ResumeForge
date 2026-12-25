// SPDX-License-Identifier: Apache-2.0
/**
 * AI 润色（Q-10 · #16）的任务结果与输入草稿。
 *
 * 两件事放一处，因为它们是同一个需求的上下半段：
 * 1. **结果交回**：任务跑完时后端把 `{result}` 放进 `result_ref`，轮询层通过
 *    `registerAiTaskResultSink` 把它交回这里。卡片不再拿 Promise——这正是"切页继续"
 *    的前提：任务活在服务端，卡片关掉也照样跑完，回来时从这里取结果。
 * 2. **输入草稿**：选区原文、要求、上一版结果。切页回来重新选中同一段文字时，
 *    卡片据此回到"结果态"而不是让用户重填一遍要求。
 *
 * 为什么 sink 注册在模块顶层而不是卡片里：ESM 模块只求值一次，而这个入口的每一次
 * 任务都是从本模块的卡片发起的，所以模块必然已加载；反过来放进 `useEffect` 会让
 * "卡片已卸载、任务刚完成"的那次派发落空。
 */
import { registerAiTaskResultSink } from "../../utils/aiTaskResultSink";

/** 这一次是"从原文改写"还是"在当前结果上改"。 */
export type AiPolishMode = "compose" | "followUp";

/** 发起一次润色时记下的输入，结果回来时与它配对。 */
export interface AiPolishRequest {
  /** 真正送进模型的那段文字（compose 是选区原文，followUp 是当前结果文本）。 */
  text: string;
  instruction: string;
  mode: AiPolishMode;
  /**
   * 这次操作针对的选区原文（草稿按它恢复；缺省时回落到 text，兼容旧调用）。
   * followUp 的 text 是上一版结果，不能再拿它当"选区原文"写草稿。
   */
  sourceText?: string;
}

/** 本 kind 的后端结果形状（加上发起时的输入，见 `AiPolishTaskResult`）。 */
export interface AiPolishTaskResult extends AiPolishRequest {
  taskId: number;
  /** 模型给出的改写结果。 */
  result: string;
}

/** 未提交的输入（切页回来后恢复）。 */
export interface AiPolishDraft {
  text: string;
  instruction: string;
  /** 上一版结果；空串表示还没有结果。 */
  result: string;
}

/** 本任务的 kind（与后端 `AI_TASK_KIND_AI_POLISH` 逐字一致）。 */
export const AI_POLISH_TASK_KIND = "ai_polish";

const INPUT_STORAGE_KEY = "resumeforge.aiPolish.draft.v1";

/** 在飞任务的输入，按 taskId 配对结果（结果本身只带 `{result}`）。 */
const requests = new Map<number, AiPolishRequest>();

let latest: AiPolishTaskResult | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** 订阅"有新结果"（卡片卸载时退订）。 */
export function subscribeAiPolishResult(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 当前待取的结果；`null` = 没有。 */
export function getAiPolishResult(): AiPolishTaskResult | null {
  return latest;
}

/**
 * 取走结果（画完界面后必须调用，否则下次打开卡片会再"回填"一次同样的内容）。
 *
 * 带 `taskId` 时只认那一条：两轮改写交错时，晚到的旧结果不该覆盖新结果。
 */
export function clearAiPolishResult(taskId?: number): void {
  if (!latest) return;
  if (taskId !== undefined && latest.taskId !== taskId) return;
  latest = null;
  emit();
}

/** 记下本次任务的输入（发起后、结果回来前调用）。 */
export function beginAiPolishRequest(taskId: number, request: AiPolishRequest): void {
  requests.set(taskId, request);
}

/** 读回未提交的输入；没有、或存储不可用（隐私模式）返回 `null`。 */
export function readAiPolishDraft(): AiPolishDraft | null {
  try {
    const raw = sessionStorage.getItem(INPUT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AiPolishDraft>;
    if (typeof parsed.text !== "string") return null;
    return {
      text: parsed.text,
      instruction: typeof parsed.instruction === "string" ? parsed.instruction : "",
      result: typeof parsed.result === "string" ? parsed.result : "",
    };
  } catch {
    return null;
  }
}

/** 记下未提交的输入；存储不可用时静默放弃（不能因为存草稿失败挡住改写）。 */
export function writeAiPolishDraft(draft: AiPolishDraft): void {
  try {
    sessionStorage.setItem(INPUT_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    /* 隐私模式 / 配额满：草稿只是便利，不该打断主流程 */
  }
}

/** 替换成功后清掉草稿：下一次打开应该是干净的。 */
export function clearAiPolishDraft(): void {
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
export function applyAiPolishResult(taskId: number, data: Record<string, unknown> | null): void {
  const request = requests.get(taskId);
  requests.delete(taskId);
  const result = typeof data?.result === "string" ? data.result : "";
  if (!request) {
    // 刷新恢复：这一进程没记下输入，只有结果本身——保留一条最小结果，卡片按 taskId
    // 认不出是自己的，会静默忽略（不会把别处的改写填进当前选区）。
    // 已有有效结果时不要用空 text 的单槽结果覆盖它。
    if (latest && latest.text) return;
    latest = { taskId, text: "", instruction: "", mode: "compose", result };
    emit();
    return;
  }
  latest = { taskId, ...request, result };
  // 落盘：卡片可能已经卸载（用户切页了），回来时靠这份草稿接上结果。
  // `text` 恒为选区原文（不是 followUp 发给模型的上一版结果），恢复时才能按 target.text 对上。
  writeAiPolishDraft({
    text: request.sourceText ?? request.text,
    instruction: request.instruction,
    result,
  });
  emit();
}

registerAiTaskResultSink(AI_POLISH_TASK_KIND, applyAiPolishResult);
