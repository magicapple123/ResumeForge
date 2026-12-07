// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历岗位化建议的**模块级**状态（执行已交给 `/ai-tasks`，kind=`external_resume_rewrite`）。
 *
 * 与内部 `suggestionScanStore` 同构，但三处刻意的差别：
 * 1. 槽的键是 **`externalResume` 的 id**，不是内部简历 id——两套 id 会撞号；
 * 2. 结果里没有 `chars/limit/can_adopt`：外部简历**不提供一键采纳**（只给建议 + 「去修改」）；
 * 3. 多一个 `clearExternalSuggestionScan`：外部正文被改字 / 恢复版本后，旧建议必须整槽丢掉。
 *
 * 快照引用必须稳定：`useSyncExternalStore` 用 `Object.is` 比较前后值，每次返回新对象会被
 * 判成"一直在变"，组件会无限重渲染。
 */
import { useSyncExternalStore } from "react";
import { t } from "../../../i18n";
import type { ExternalResumeSuggestion } from "../../../api/externalResumeAdvanced";
import {
  attachAiTaskUi,
  cancelAiTaskEntry,
  startAiTask,
  type StartedAiTask,
} from "../../../utils/aiTaskEntry";
import { registerAiTaskResultSink } from "../../../utils/aiTaskResultSink";
import { backgroundTaskKey } from "../../../utils/backgroundTasks";

export type ExternalSuggestionScanStatus = "idle" | "scanning" | "done" | "error";

/** 本文件负责的任务类型（= 后端 `ai_task.kind`）。 */
const TASK_KIND = "external_resume_rewrite";

/** `result_ref` 里那一份负载（外部简历没有"采纳预算"，所以没有 chars/limit）。 */
export interface ExternalSuggestionResult {
  job_id: number;
  job_title: string;
  company: string;
  suggestions: ExternalResumeSuggestion[];
  warnings: string[];
}

export interface ExternalSuggestionScanState {
  status: ExternalSuggestionScanStatus;
  data?: ExternalSuggestionResult;
  error?: string;
  startedAt?: number;
  finishedAt?: number;
}

/** 所有槽共用的初始状态：**同一个对象**，保证没有记录时快照引用也稳定。 */
const IDLE_STATE: ExternalSuggestionScanState = Object.freeze({ status: "idle" });

const states = new Map<number, ExternalSuggestionScanState>();
const taskIds = new Map<number, number>();
const detachers = new Map<number, () => void>();
const attachedCounts = new Map<number, number>();
const delivered = new Set<number>();
const listeners = new Set<() => void>();

function setState(externalResumeId: number, next: ExternalSuggestionScanState): void {
  states.set(externalResumeId, next);
  for (const listener of listeners) listener();
}

export function subscribeExternalSuggestionScan(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getExternalSuggestionScanState(
  externalResumeId: number,
): ExternalSuggestionScanState {
  return states.get(externalResumeId) ?? IDLE_STATE;
}

/** 这个外部简历的建议页签是否正被看着（决定完成时是就地展示还是"叫住他"）。 */
export function isExternalSuggestionPanelAttached(externalResumeId: number): boolean {
  return (attachedCounts.get(externalResumeId) ?? 0) > 0;
}

/** 结果交付：成功那一次（含刷新恢复后重放的那一次）从这里回到本 store。 */
registerAiTaskResultSink(TASK_KIND, (taskId, resultData) => {
  if (delivered.has(taskId)) return;
  delivered.add(taskId);
  // 只认 external_resume_id：写成 resume_id 会把内部简历同号的那份当成落点。
  const raw = resultData?.external_resume_id;
  const externalResumeId = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isInteger(externalResumeId) || externalResumeId <= 0) return;
  const suggestions = resultData?.suggestions;
  if (!Array.isArray(suggestions)) return;
  const warnings = resultData?.warnings;
  const previous = states.get(externalResumeId);
  taskIds.delete(externalResumeId);
  setState(externalResumeId, {
    status: "done",
    data: {
      job_id: Number(resultData?.job_id ?? 0),
      job_title: String(resultData?.job_title ?? ""),
      company: String(resultData?.company ?? ""),
      suggestions: suggestions as ExternalResumeSuggestion[],
      warnings: Array.isArray(warnings) ? (warnings as string[]) : [],
    },
    startedAt: previous?.startedAt,
    finishedAt: Date.now(),
  });
});

/**
 * 发起一次生成。
 *
 * **重复发起只保留最新一次**：先取消上一次的任务，否则两次生成会并行烧模型。
 */
export function startExternalSuggestionScan(externalResumeId: number): void {
  const previousTaskId = taskIds.get(externalResumeId);
  if (previousTaskId !== undefined) {
    taskIds.delete(externalResumeId);
    void cancelAiTaskEntry(backgroundTaskKey(TASK_KIND, previousTaskId));
  }

  const startedAt = Date.now();
  setState(externalResumeId, { status: "scanning", startedAt });

  void startAiTask({
    kind: TASK_KIND,
    payload: { external_resume_id: externalResumeId },
    label: t("backgroundTasks.aiTask.externalRewrite.label"),
    onFinished: (task) => {
      // 成功不走这里（建议由 sink 交回）：这里只收两种"没有结果要交回"的终态。
      if (task.status === "failed") {
        setState(externalResumeId, {
          status: "error",
          error: task.error || t("externalEdit.suggestions.failed"),
          startedAt,
        });
      } else if (task.status === "cancelled") {
        setState(externalResumeId, { status: "idle" });
      }
      taskIds.delete(externalResumeId);
    },
  }).then(
    (started: StartedAiTask) => {
      if (states.get(externalResumeId)?.status === "scanning") {
        taskIds.set(externalResumeId, started.id);
      }
    },
    (error: unknown) => {
      setState(externalResumeId, {
        status: "error",
        error: error instanceof Error ? error.message : t("externalEdit.suggestions.failed"),
        startedAt,
      });
    },
  );
}

/** 取消进行中的生成：**真的**让后端任务停下（不是只把自己标成已取消）。 */
export function cancelExternalSuggestionScan(externalResumeId: number): void {
  const taskId = taskIds.get(externalResumeId);
  taskIds.delete(externalResumeId);
  if (taskId !== undefined) {
    void cancelAiTaskEntry(backgroundTaskKey(TASK_KIND, taskId));
  }
  setState(externalResumeId, { status: "idle" });
}

/**
 * 丢掉这一份外部简历的槽（含正在跑的任务）。
 *
 * 用于"正文被改字 / 恢复了历史版本"：旧建议对应的是旧正文，继续展示只会误导用户。
 */
export function clearExternalSuggestionScan(externalResumeId: number): void {
  const taskId = taskIds.get(externalResumeId);
  taskIds.delete(externalResumeId);
  if (taskId !== undefined) {
    // 先记成"已交付"再取消：迟到的成功派发绝不能把刚丢掉的槽又写回来。
    delivered.add(taskId);
    void cancelAiTaskEntry(backgroundTaskKey(TASK_KIND, taskId));
  }
  detachers.get(externalResumeId)?.();
  detachers.delete(externalResumeId);
  if (!states.delete(externalResumeId)) return;
  for (const listener of listeners) listener();
}

/** 声明"这一页的建议页签正被看着"，返回 detach（计数，StrictMode 双挂载也不会算错）。 */
export function markExternalSuggestionPanelAttached(externalResumeId: number): () => void {
  attachedCounts.set(externalResumeId, (attachedCounts.get(externalResumeId) ?? 0) + 1);
  const taskId = taskIds.get(externalResumeId);
  if (taskId !== undefined) {
    detachers.get(externalResumeId)?.();
    detachers.set(externalResumeId, attachAiTaskUi(backgroundTaskKey(TASK_KIND, taskId)));
  }
  let detached = false;
  return () => {
    if (detached) return;
    detached = true;
    const next = (attachedCounts.get(externalResumeId) ?? 1) - 1;
    if (next > 0) {
      attachedCounts.set(externalResumeId, next);
    } else {
      attachedCounts.delete(externalResumeId);
      detachers.get(externalResumeId)?.();
      detachers.delete(externalResumeId);
    }
  };
}

/** 测试用：清空全部槽（不动订阅者，也不取消后端任务）。 */
export function resetExternalSuggestionScan(): void {
  for (const detach of detachers.values()) detach();
  detachers.clear();
  taskIds.clear();
  delivered.clear();
  states.clear();
  attachedCounts.clear();
  for (const listener of listeners) listener();
}

/** 订阅某一份外部简历的建议状态（页签用）。 */
export function useExternalSuggestionScan(externalResumeId: number): ExternalSuggestionScanState {
  return useSyncExternalStore(
    subscribeExternalSuggestionScan,
    () => getExternalSuggestionScanState(externalResumeId),
    () => getExternalSuggestionScanState(externalResumeId),
  );
}
