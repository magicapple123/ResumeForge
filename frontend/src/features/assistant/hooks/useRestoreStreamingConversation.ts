// SPDX-License-Identifier: Apache-2.0
/**
 * 回到助手页时恢复"发送中"的会话视图（问题 B：流式会话全局化）。
 *
 * 离开页面时回答仍在后台继续（状态在 assistantStreamStore 中跨路由存活）。
 * 若当前实例还停在草稿态，就重新选中正在发送的会话，恢复"乐观用户消息 +
 * 流式文本/工具卡/进度"的完整视图。深链（?conversation=）与 ?new=1 是用户
 * 明确的入口意图，优先级高于恢复。
 */

import { useEffect, useRef } from "react";
import type { AssistantSurface } from "../../../types";
import { bootstrapActiveAssistantRun, restoreConversationActiveRun } from "./assistantStreamStore";

interface Options {
  sending: boolean;
  sendingConversationId: number | null;
  activeId: number | null;
  /** 深链要定位的会话 id（无深链时为 undefined）。 */
  requestedConversationId: number | undefined;
  /** 是否以 `?new=1` 进入（明确要新草稿）。 */
  startNew: boolean;
  surface?: AssistantSurface;
  selectConversation: (conversationId: number | null) => void;
}

export function useRestoreStreamingConversation({
  sending,
  sendingConversationId,
  activeId,
  requestedConversationId,
  startNew,
  surface = "page",
  selectConversation,
}: Options) {
  // 每个实例只在挂载时尝试一次：之后用户点「新对话」不该被拽回正在发送的会话。
  const restoredRef = useRef(false);
  const latestActiveIdRef = useRef(activeId);
  const latestStartNewRef = useRef(startNew);

  useEffect(() => {
    latestActiveIdRef.current = activeId;
    latestStartNewRef.current = startNew;
  }, [activeId, startNew]);

  useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;
    if (sending && sendingConversationId !== null) {
      if (activeId !== null) return;
      if (requestedConversationId !== undefined || startNew) return;
      selectConversation(sendingConversationId);
      return;
    }
    if (requestedConversationId !== undefined) {
      void restoreConversationActiveRun(requestedConversationId, surface);
      return;
    }
    if (startNew || activeId !== null) return;
    void bootstrapActiveAssistantRun(surface).then((run) => {
      if (!run || latestStartNewRef.current || latestActiveIdRef.current !== null) return;
      selectConversation(run.conversation_id);
    });
  }, [
    sending,
    sendingConversationId,
    activeId,
    requestedConversationId,
    startNew,
    surface,
    selectConversation,
  ]);

  // 用户通过侧栏或深链切换到某条正在后台生成中的会话时，若本地尚未订阅则主动重连事件流。
  useEffect(() => {
    if (activeId === null || sending) return;
    void restoreConversationActiveRun(activeId, surface);
  }, [activeId, sending, surface]);
}
