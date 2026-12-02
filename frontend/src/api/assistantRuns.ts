// SPDX-License-Identifier: Apache-2.0
/** AI 求职助手后台 run 查询、重连（after=seq）与显式停止接口（#10）。 */

import type { AssistantActiveRun, AssistantStreamEvent, AssistantSurface } from "../types";
import { request } from "./client";
import { consumeSSEGet } from "./stream";

function surfaceQuery(surface: AssistantSurface): string {
  return `surface=${encodeURIComponent(surface)}`;
}

/** 查询会话当前运行中的后台 run；无运行任务返回 null。 */
export function getActiveConversationRun(
  conversationId: number,
  surface: AssistantSurface = "page",
): Promise<AssistantActiveRun | null> {
  return request(`/assistant/conversations/${conversationId}/active-run?${surfaceQuery(surface)}`);
}

/** 列出当前数据集中所有仍在运行中的助手后台 run（供跨页/刷新恢复全局入口）。 */
export function listActiveAssistantRuns(surface?: AssistantSurface): Promise<AssistantActiveRun[]> {
  const query = surface ? `?${surfaceQuery(surface)}` : "";
  return request(`/assistant/runs/active${query}`);
}

/** 显式停止后台助手回复（#10：只有本接口会中止服务端生成）。 */
export function cancelAssistantRun(
  messageId: number,
  surface: AssistantSurface = "page",
): Promise<{ message_id: number; status: string; cancelled: boolean }> {
  return request(`/assistant/runs/${messageId}/cancel?${surfaceQuery(surface)}`, {
    method: "POST",
  });
}

/** 订阅并重连指定消息的后台 run SSE 事件流（从 afterSeq 之后补齐）。 */
export function subscribeAssistantRunEvents(
  messageId: number,
  afterSeq: number,
  onEvent: (event: AssistantStreamEvent, eventId?: string) => void,
  signal?: AbortSignal,
  surface: AssistantSurface = "page",
): Promise<void> {
  return consumeSSEGet(
    `/api/assistant/runs/${messageId}/events?after=${Math.max(0, afterSeq)}&${surfaceQuery(surface)}`,
    onEvent,
    signal,
    afterSeq,
  );
}
