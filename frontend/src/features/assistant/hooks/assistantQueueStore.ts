// SPDX-License-Identifier: Apache-2.0
/**
 * 生成期间的待发队列（#30）。
 *
 * 为什么是模块级 store 而不是页面 state：生成中可以切到简历页再回助手页，页面
 * 卸载后队列不能跟着消失；与 `assistantStreamStore` 同一生命周期，刷新才清空。
 * 队列最多 3 条，超出时保留输入内容并提示，不静默丢弃用户刚写的问题。
 */
import type { AssistantMessageReferences } from "../../../types";

export const ASSISTANT_QUEUE_LIMIT = 3;

export interface QueuedAssistantMessage {
  id: number;
  /** 入队时所在会话；自动发送只在回到同一会话时发生，避免串到别的对话。 */
  conversationId: number | null;
  text: string;
  refs?: AssistantMessageReferences;
}

let queue: readonly QueuedAssistantMessage[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function publish(next: readonly QueuedAssistantMessage[]): void {
  queue = next;
  listeners.forEach((listener) => listener());
}

export function getAssistantQueue(): readonly QueuedAssistantMessage[] {
  return queue;
}

export function subscribeAssistantQueue(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * 入队。`front=true` 只给「打断并发送」用：当前这句要排在已有待发之前立刻发送。
 * 返回 `full` 时调用方应保留输入框内容。
 */
export function enqueueAssistantMessage(
  item: Omit<QueuedAssistantMessage, "id">,
  front = false,
): "ok" | "full" {
  if (queue.length >= ASSISTANT_QUEUE_LIMIT) return "full";
  const next = { ...item, id: nextId++ };
  publish(front ? [next, ...queue] : [...queue, next]);
  return "ok";
}

export function removeQueuedAssistantMessage(id: number): void {
  if (!queue.some((item) => item.id === id)) return;
  publish(queue.filter((item) => item.id !== id));
}

/**
 * 把某条待发消息取回输入框（「可改」）：从队列移除并返回正文。
 * 调用方负责把正文写回输入框，让用户改完再发；不在 store 里直接改 UI 状态。
 */
export function takeQueuedAssistantMessage(id: number): string | null {
  const item = queue.find((entry) => entry.id === id);
  if (item === undefined) return null;
  publish(queue.filter((entry) => entry.id !== id));
  return item.text;
}

export function clearAssistantQueue(): void {
  if (queue.length === 0) return;
  publish([]);
}
