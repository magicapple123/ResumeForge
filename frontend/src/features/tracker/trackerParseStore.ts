// SPDX-License-Identifier: Apache-2.0
/**
 * 求职进度解析（Q-10 · #25）的任务结果与输入草稿。
 *
 * 两件事放一处，因为它们是同一个需求的上下半段：
 * 1. **结果交回**：任务跑完时后端把 `{items, notes, parse_engine}` 放进 `result_ref`，
 *    轮询层通过 `registerAiTaskResultSink` 把它交回这里。导入弹窗不再拿 Promise——这正是
 *    "切页继续"的前提：任务活在服务端，弹窗关掉也照样跑完，回来时从这里取结果。
 * 2. **输入草稿**：粘贴的通知正文。切页回来时不该让用户重新粘一遍几十行邮件。
 *
 * **结果带合并预览**：`items` 就是同步端点 `POST /tracker/parse` 的 `TrackMergePreview`
 * （`record` / `action` / `reason` / `current_status`）——handler 与同步路径共用
 * `preview_merges` 一份实现，预览说什么、`/tracker/apply` 就做什么，任务化不该让用户失去
 * "会新增 / 会更新"这条判断依据。
 *
 * `parse_engine === "local"`（服务端回退到本地关键词匹配）的结果**不预勾选**：本地匹配
 * 只是关键词命中，不该一键全写，要让用户逐条看过再确认。
 */
import type { TrackMergePreview } from "../../types";
import { registerAiTaskResultSink } from "../../utils/aiTaskResultSink";

/** 本 kind 的后端结果形状（与同步端点 `/tracker/parse` 同形）。 */
export interface TrackerParseTaskResult {
  taskId: number;
  items: TrackMergePreview[];
  notes: string[];
  /** `"ai"` / `"local"`：local 是"模型没配或失败，回退关键词匹配"，界面据此要求逐条确认。 */
  parseEngine: "ai" | "local";
}

/** 未提交的输入（切页回来后恢复）。 */
export interface TrackerParseDraft {
  text: string;
}

/** 本任务的 kind（与后端 `AI_TASK_KIND_TRACKER_PARSE` 逐字一致）。 */
export const TRACKER_PARSE_TASK_KIND = "tracker_parse";

const INPUT_STORAGE_KEY = "resumeforge.tracker.import.v1";

let latest: TrackerParseTaskResult | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** 订阅"有新结果"（弹窗卸载时退订）。 */
export function subscribeTrackerParseResult(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 当前待取的结果；`null` = 没有。 */
export function getTrackerParseResult(): TrackerParseTaskResult | null {
  return latest;
}

/**
 * 取走结果（画完界面后必须调用，否则下次打开弹窗会再回填一次同样的预览）。
 *
 * 带 `taskId` 时只认那一条：两次识别交错时，晚到的旧结果不该覆盖新结果。
 */
export function clearTrackerParseResult(taskId?: number): void {
  if (!latest) return;
  if (taskId !== undefined && latest.taskId !== taskId) return;
  latest = null;
  emit();
}

/** 读回未提交的输入；没有、或存储不可用（隐私模式）返回 `null`。 */
export function readTrackerParseDraft(): TrackerParseDraft | null {
  try {
    const raw = sessionStorage.getItem(INPUT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TrackerParseDraft>;
    if (typeof parsed.text !== "string") return null;
    return { text: parsed.text };
  } catch {
    return null;
  }
}

/** 记下未提交的输入；存储不可用时静默放弃（不能因为存草稿失败挡住识别）。 */
export function writeTrackerParseDraft(draft: TrackerParseDraft): void {
  try {
    sessionStorage.setItem(INPUT_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    /* 隐私模式 / 配额满：草稿只是便利，不该打断主流程 */
  }
}

/** 写入成功后清掉草稿：下一次打开应该是干净的。 */
export function clearTrackerParseDraft(): void {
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
 *
 * 认的是后端 `result_ref` 的三个字段：`items`（合并预览，**不是** `records`）、`notes`、
 * `parse_engine`。引擎未知时按 `local` 处理：保守地要求逐条确认，好过把关键词匹配一键写进
 * 进度表。
 */
export function applyTrackerParseResult(
  taskId: number,
  data: Record<string, unknown> | null,
): void {
  latest = {
    taskId,
    items: Array.isArray(data?.items) ? (data.items as TrackMergePreview[]) : [],
    notes: Array.isArray(data?.notes) ? (data.notes as string[]) : [],
    parseEngine: data?.parse_engine === "ai" ? "ai" : "local",
  };
  emit();
}

registerAiTaskResultSink(TRACKER_PARSE_TASK_KIND, applyTrackerParseResult);
