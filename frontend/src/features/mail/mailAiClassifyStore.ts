// SPDX-License-Identifier: Apache-2.0
/**
 * 邮件 AI 分类（Q-10 · #22）的任务结果。
 *
 * 与起草（`mailAiDraftStore`）不同，分类的结果**已经落在业务表里**（识别视图 +
 * 未锁定会话的类别），所以这里不留"待回填的内容"，只留一份"刚刚识别了什么"的摘要：
 * 页面据此刷新列表、说清"识别了 N 封 / 跳过 M 封"。
 *
 * 为什么要 store 而不是在页面里等 Promise：任务在服务端跑，离开邮件页也会跑完；
 * 回来时轮询层会把 result_ref 派发到这里的 sink，页面订阅一下就能刷到最新分类。
 */
import { getBackgroundTasks } from "../../utils/backgroundTasks";
import { registerAiTaskResultSink } from "../../utils/aiTaskResultSink";

/** 一条分类条目（只保留界面用得到的字段，别把整个后端结构透出去）。 */
export interface MailClassifyItem {
  messageId: number;
  category: string;
}

/** 本 kind 的后端结果形状（`handle_mail_ai_classify` 的 result_ref）。 */
export interface MailAiClassifyTaskResult {
  taskId: number;
  items: MailClassifyItem[];
  skipped: number;
  aiUsed: boolean;
  error: string;
}

/** 本任务的 kind（与后端 `AI_TASK_KIND_MAIL_AI_CLASSIFY` 逐字一致）。 */
export const MAIL_AI_CLASSIFY_TASK_KIND = "mail_ai_classify";

let latest: MailAiClassifyTaskResult | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** 订阅"有新结果"（页面卸载时退订）。
 *
 * 订阅时**若已有待取结果就立即回放一次**：任务可能在本页卸载期间跑完，那次派发没有
 * 任何订阅者，结果只能躺在 store 里——回来时靠这次回放接上（"切页继续"的后半段）。
 */
export function subscribeMailAiClassifyResult(listener: () => void): () => void {
  listeners.add(listener);
  if (latest) listener();
  return () => {
    listeners.delete(listener);
  };
}

/** 当前待取的结果；`null` = 没有。 */
export function getMailAiClassifyResult(): MailAiClassifyTaskResult | null {
  return latest;
}

/** 取走结果（刷新完列表后必须调用，否则下次回到页面会再刷一次）。 */
export function clearMailAiClassifyResult(taskId?: number): void {
  if (!latest) return;
  if (taskId !== undefined && latest.taskId !== taskId) return;
  latest = null;
  emit();
}

/** 接收一次任务结果（sink 本体，也供测试直接调用）。 */
export function applyMailAiClassifyResult(
  taskId: number,
  data: Record<string, unknown> | null,
): void {
  const rawItems = Array.isArray(data?.items) ? data.items : [];
  const items: MailClassifyItem[] = [];
  for (const entry of rawItems) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const messageId = Number(record.message_id);
    if (!Number.isFinite(messageId)) continue;
    items.push({
      messageId,
      category: typeof record.category === "string" ? record.category : "other",
    });
  }
  latest = {
    taskId,
    items,
    skipped: Number.isFinite(Number(data?.skipped)) ? Number(data?.skipped) : 0,
    aiUsed: Boolean(data?.ai_used),
    error: typeof data?.error === "string" ? data.error : "",
  };
  emit();
}

/** 本 kind 此刻是否还有任务在跑（回到邮件页时把"界面正开着"重新挂上）。 */
export function hasRunningMailAiClassifyTask(): boolean {
  return getBackgroundTasks().some(
    (task) =>
      task.kind === MAIL_AI_CLASSIFY_TASK_KIND &&
      (task.status === "pending" || task.status === "running"),
  );
}

registerAiTaskResultSink(MAIL_AI_CLASSIFY_TASK_KIND, applyMailAiClassifyResult);
