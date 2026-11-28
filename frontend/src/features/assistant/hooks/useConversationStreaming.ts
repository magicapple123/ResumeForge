// SPDX-License-Identifier: Apache-2.0
/** 某段会话是否正在生成回复（L-11）。
 *
 * 直接用 `useSyncExternalStore` + 布尔选择器：流式期间每个 delta 都会通知订阅者，
 * 但选择器只返回 true/false，React 仅在布尔翻转时重渲染——侧栏不会跟着每个 token 抖动。
 */
import { useSyncExternalStore } from "react";
import { getAssistantStreamState, subscribeAssistantStream } from "./assistantStreamStore";

export function useConversationStreaming(conversationId: number | null | undefined): boolean {
  return useSyncExternalStore(
    subscribeAssistantStream,
    () =>
      conversationId != null && getAssistantStreamState().sendingConversationId === conversationId,
    () => false,
  );
}
