// SPDX-License-Identifier: Apache-2.0
/**
 * 「继续搜索」请求（#搜索额度）：额度用完后接着答下半段。
 *
 * 与「重新生成」（`api/assistant.ts` 的 `regenerateAssistantMessage`）同一形状——
 * 都不插新的用户消息，只建一条新助手回答；差别是继续必须**沿用已用次数**，
 * 所以后端只从原消息的 `context.search_budget` 里取额度，请求体只带运行时参数。
 *
 * 为什么单开一个文件：`api/assistant.ts` 已贴 500 行预算。
 *
 * 失败语义（后端）：消息不在本会话 404；这条没暂停 / 已继续过 / 不是最后一条 409。
 * 前端把 `ApiError.message` 原样给用户看——那几句文案已经是可直接读的中文。
 */
import type { AssistantStreamEvent, AssistantSurface } from "../types";
import { consumeSSE } from "./stream";

/** 「继续」只带"这一次怎么生成"的参数；问题、额度与已查清单都从原消息里取。 */
export interface AssistantResumePayload {
  reasoning_effort?: string;
  compaction_threshold_tokens?: number | null;
  /** T11 数据权限解算后的两轴：与首答同一口径。 */
  relaxed_mode?: boolean | null;
  allow_write?: boolean;
}

/**
 * 继续一条因搜索额度暂停的助手回答，逐个 SSE 事件回调。
 *
 * 调用方要自己保证"当前没有别的流在写同一会话"（`isAssistantStreamSending`）。
 */
export function resumeAssistantMessage(
  conversationId: number,
  messageId: number,
  payload: AssistantResumePayload,
  onEvent: (event: AssistantStreamEvent, eventId?: string) => void,
  signal?: AbortSignal,
  surface: AssistantSurface = "page",
): Promise<void> {
  return consumeSSE(
    `/api/assistant/conversations/${conversationId}/messages/${messageId}/resume?surface=${encodeURIComponent(surface)}`,
    payload,
    onEvent,
    signal,
  );
}
