// SPDX-License-Identifier: Apache-2.0
/**
 * 招呼语预览（Q-10 · #26）的任务结果与输入草稿。
 *
 * 两件事放一处，因为它们是同一个需求的上下半段：
 * 1. **结果交回**：任务跑完时后端把 `{greeting, source}` 放进 `result_ref`，轮询层通过
 *    `registerAiTaskResultSink` 把它交回这里。编辑弹窗不再拿 Promise——这正是"切页继续"
 *    的前提：任务活在服务端，弹窗关掉也照样跑完，回来时从这里取结果。
 * 2. **输入草稿**：这条队列条目的招呼语与简历选择。切页回来重开同一条时不该被清回
 *    "记录里的旧值"——用户刚改的那一版才是他要的。
 *
 * 结果里没有"属于哪条条目"（后端只回招呼语与来源），所以发起时把 `item_id` 记下来配对。
 */
import type { GreetingPreview } from "../../types";
import { registerAiTaskResultSink } from "../../utils/aiTaskResultSink";

/** 发起任务时随任务记下的目标条目。 */
export interface GreetingPreviewRequest {
  itemId: number;
  jobId: number;
}

/** 本 kind 的后端结果形状（加上发起时的条目）。 */
export interface GreetingPreviewTaskResult {
  taskId: number;
  itemId: number | null;
  greeting: string;
  source: GreetingPreview["source"] | string;
}

/** 未提交的输入（切页回来后恢复）。 */
export interface GreetingPreviewDraft {
  itemId: number;
  greeting: string;
  /** 简历选择：`internal:12` / `external:7`，空串 = 按默认规则。 */
  resumeRef: string;
}

/** 本任务的 kind（与后端 `AI_TASK_KIND_GREETING_PREVIEW` 逐字一致）。 */
export const GREETING_PREVIEW_TASK_KIND = "greeting_preview";

const INPUT_STORAGE_KEY = "resumeforge.apply.greetingPreview.v1";

/** 在飞任务的目标条目，按 taskId 配对结果。 */
const requests = new Map<number, GreetingPreviewRequest>();

let latest: GreetingPreviewTaskResult | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** 订阅"有新结果"（编辑弹窗卸载时退订）。 */
export function subscribeGreetingPreviewResult(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 当前待取的结果；`null` = 没有。 */
export function getGreetingPreviewResult(): GreetingPreviewTaskResult | null {
  return latest;
}

/**
 * 取走结果（画完界面后必须调用，否则下次打开编辑器会再回填一次同样的招呼语）。
 *
 * 带 `taskId` 时只认那一条：两条条目相继预览时，晚到的旧结果不该覆盖新结果。
 */
export function clearGreetingPreviewResult(taskId?: number): void {
  if (!latest) return;
  if (taskId !== undefined && latest.taskId !== taskId) return;
  latest = null;
  emit();
}

/** 记下本次任务的目标条目（发起后、结果回来前调用）。 */
export function beginGreetingPreviewRequest(taskId: number, request: GreetingPreviewRequest): void {
  requests.set(taskId, request);
}

/** 读回未提交的输入；没有、或存储不可用（隐私模式）返回 `null`。 */
export function readGreetingPreviewDraft(): GreetingPreviewDraft | null {
  try {
    const raw = sessionStorage.getItem(INPUT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<GreetingPreviewDraft>;
    if (typeof parsed.itemId !== "number") return null;
    return {
      itemId: parsed.itemId,
      greeting: typeof parsed.greeting === "string" ? parsed.greeting : "",
      resumeRef: typeof parsed.resumeRef === "string" ? parsed.resumeRef : "",
    };
  } catch {
    return null;
  }
}

/** 记下未提交的输入；存储不可用时静默放弃（不能因为存草稿失败挡住编辑）。 */
export function writeGreetingPreviewDraft(draft: GreetingPreviewDraft): void {
  try {
    sessionStorage.setItem(INPUT_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    /* 隐私模式 / 配额满：草稿只是便利，不该打断主流程 */
  }
}

/** 保存成功后清掉草稿：下一次打开应该是记录里的正式值。 */
export function clearGreetingPreviewDraft(): void {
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
export function applyGreetingPreviewResult(
  taskId: number,
  data: Record<string, unknown> | null,
): void {
  const request = requests.get(taskId);
  requests.delete(taskId);
  latest = {
    taskId,
    itemId: request?.itemId ?? null,
    greeting: typeof data?.greeting === "string" ? data.greeting : "",
    source: typeof data?.source === "string" ? data.source : "generated",
  };
  emit();
}

registerAiTaskResultSink(GREETING_PREVIEW_TASK_KIND, applyGreetingPreviewResult);
