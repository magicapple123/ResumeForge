// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历风险扫描的**模块级**状态（`/ai-tasks`，kind=`external_resume_risk`）。
 *
 * 与内部 `riskScanStore` 同构，两处刻意的差别：
 * 1. 槽的键是 **`externalResume` 的 id**；报告里的 `resume_id` 恒为 0（外部 id 不进内部字段）；
 * 2. 签名由 `file_id:text_chars` 组成——外部正文通过"改字 / 恢复版本"换 `file_id`，
 *    用它判断"报告是不是对着一版旧正文扫的"。
 *
 * 快照引用必须稳定：`useSyncExternalStore` 用 `Object.is` 比较前后值。
 */
import { useSyncExternalStore } from "react";
import { t } from "../../../i18n";
import type { ResumeRiskScan } from "../../../types/resumeRisk";
import {
  attachAiTaskUi,
  cancelAiTaskEntry,
  startAiTask,
  type StartedAiTask,
} from "../../../utils/aiTaskEntry";
import { registerAiTaskResultSink } from "../../../utils/aiTaskResultSink";
import { backgroundTaskKey } from "../../../utils/backgroundTasks";

export type ExternalRiskScanStatus = "idle" | "scanning" | "done" | "error";

const TASK_KIND = "external_resume_risk";

export interface ExternalRiskScanState {
  status: ExternalRiskScanStatus;
  result?: ResumeRiskScan;
  error?: string;
  startedAt?: number;
  finishedAt?: number;
  /** 发起时的正文签名（`file_id:text_chars`）：与当前不一致时提示「建议重新扫描」。 */
  signature?: string;
  enhance?: boolean;
}

const IDLE_STATE: ExternalRiskScanState = Object.freeze({ status: "idle" });

const states = new Map<number, ExternalRiskScanState>();
const taskIds = new Map<number, number>();
const detachers = new Map<number, () => void>();
const attachedCounts = new Map<number, number>();
const delivered = new Set<number>();
const listeners = new Set<() => void>();

function setState(externalResumeId: number, next: ExternalRiskScanState): void {
  states.set(externalResumeId, next);
  for (const listener of listeners) listener();
}

export function subscribeExternalRiskScan(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getExternalRiskScanState(externalResumeId: number): ExternalRiskScanState {
  return states.get(externalResumeId) ?? IDLE_STATE;
}

/** 这个外部简历的风险面板是否正被挂载（决定完成时是就地展示还是"叫住他"）。 */
export function isExternalRiskPanelAttached(externalResumeId: number): boolean {
  return (attachedCounts.get(externalResumeId) ?? 0) > 0;
}

/** 结果交付：成功那一次（含刷新恢复后重放的那一次）从这里回到本 store。 */
registerAiTaskResultSink(TASK_KIND, (taskId, resultData) => {
  if (delivered.has(taskId)) return;
  delivered.add(taskId);
  const raw = resultData?.external_resume_id;
  const externalResumeId = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isInteger(externalResumeId) || externalResumeId <= 0) return;
  const payload = resultData?.risk_scan;
  if (!payload || typeof payload !== "object") return;
  const previous = states.get(externalResumeId);
  taskIds.delete(externalResumeId);
  setState(externalResumeId, {
    status: "done",
    result: payload as unknown as ResumeRiskScan,
    startedAt: previous?.startedAt,
    finishedAt: Date.now(),
    signature: previous?.signature,
    enhance: previous?.enhance,
  });
});

/** 发起一次扫描（`enhance=false` 时后端只跑本地规则）。重复发起只保留最新一次。 */
export function startExternalRiskScan(
  externalResumeId: number,
  opts: { enhance: boolean; signature?: string },
): void {
  const previousTaskId = taskIds.get(externalResumeId);
  if (previousTaskId !== undefined) {
    taskIds.delete(externalResumeId);
    void cancelAiTaskEntry(backgroundTaskKey(TASK_KIND, previousTaskId));
  }

  const startedAt = Date.now();
  setState(externalResumeId, {
    status: "scanning",
    startedAt,
    signature: opts.signature,
    enhance: opts.enhance,
  });

  void startAiTask({
    kind: TASK_KIND,
    payload: { external_resume_id: externalResumeId, enhance: opts.enhance },
    label: t("backgroundTasks.aiTask.externalRisk.label"),
    onFinished: (task) => {
      // 成功不走这里（报告由 sink 交回）：这里只收两种"没有结果要交回"的终态。
      if (task.status === "failed") {
        const previous = states.get(externalResumeId);
        setState(externalResumeId, {
          status: "error",
          error: task.error || t("backgroundTasks.risk.stateFailed"),
          startedAt,
          signature: previous?.signature,
          enhance: previous?.enhance,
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
        error: error instanceof Error ? error.message : t("backgroundTasks.risk.stateFailed"),
        startedAt,
        signature: opts.signature,
        enhance: opts.enhance,
      });
    },
  );
}

/** 取消进行中的扫描：**真的**让后端任务停下。 */
export function cancelExternalRiskScan(externalResumeId: number): void {
  const taskId = taskIds.get(externalResumeId);
  taskIds.delete(externalResumeId);
  if (taskId !== undefined) {
    void cancelAiTaskEntry(backgroundTaskKey(TASK_KIND, taskId));
  }
  setState(externalResumeId, { status: "idle" });
}

/** 声明"这个外部简历的风险面板正开着"，返回 detach（计数，StrictMode 双挂载也不会算错）。 */
export function markExternalRiskPanelAttached(externalResumeId: number): () => void {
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
export function resetExternalRiskScan(): void {
  for (const detach of detachers.values()) detach();
  detachers.clear();
  taskIds.clear();
  delivered.clear();
  states.clear();
  attachedCounts.clear();
  for (const listener of listeners) listener();
}

/** 订阅某一份外部简历的扫描状态（面板用）。 */
export function useExternalRiskScan(externalResumeId: number): ExternalRiskScanState {
  return useSyncExternalStore(
    subscribeExternalRiskScan,
    () => getExternalRiskScanState(externalResumeId),
    () => getExternalRiskScanState(externalResumeId),
  );
}
