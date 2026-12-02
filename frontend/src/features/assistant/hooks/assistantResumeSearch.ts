// SPDX-License-Identifier: Apache-2.0
/**
 * 「继续搜索」的流式生命周期（#搜索额度）。
 *
 * 与发送 / 重新生成**共用同一套** store 与收尾：置发送互斥、接管 SSE 事件、结束后
 * 刷新会话详情（新回答气泡就是刷新后多出来的那一条）。差别只有两处：
 *
 * 1. 请求打到 `POST .../messages/{id}/resume`（不插用户消息、额度从原消息接着算）；
 * 2. 失败要**说出口**：重复继续 / 已不是最后一条是 409，卡片据此提示后消失，
 *    不能像后台重连那样只把错误吞进 `streamError`。
 *
 * 为什么单独成文件而不是塞进 `assistantStreamStore`：那个文件承担发送主链路，
 * 继续搜索是"从某条暂停回答续跑"的一个子场景，放一起会让两条入口的状态复位逻辑
 * 互相牵制（继续不该清输入区、不该碰附件）。
 */
import { resumeAssistantMessage } from "../../../api/assistantResume";
import { t } from "../../../i18n";
import type { AssistantSurface } from "../../../types";
import { resolvePermissionAxes } from "../assistantPermission";
import { getConversationContextState } from "../conversationContextState";
import {
  getAssistantStreamInstances,
  isAssistantStreamSending,
  notifyAssistantStreamTouTouStatus,
  patchAssistantStream,
  setAssistantStreamAbortController,
  setAssistantStreamRequestErrored,
  setAssistantStreamSending,
  setAssistantStreamStopRequested,
} from "./assistantStreamCore";
import {
  createAssistantStreamEventHandler,
  finishAssistantStreamLifecycle,
} from "./assistantStreamRunReconnect";

export interface ResumeSearchTarget {
  conversationId: number;
  messageId: number;
  surface?: AssistantSurface;
}

/**
 * 继续一条暂停的回答。返回 ``null`` 表示成功，返回字符串表示可直接展示的失败原因。
 *
 * 已有流在跑时直接返回提示文案（不发请求）：后端也会拒绝同会话并发两条流，
 * 但让用户等一次往返再看到 409 不如当场说清。
 */
export async function resumeAssistantSearch(target: ResumeSearchTarget): Promise<string | null> {
  if (isAssistantStreamSending()) return t("assistantLimits.paused.busy");
  const surface = target.surface ?? "page";
  const { conversationId, messageId } = target;
  setAssistantStreamSending(true);
  setAssistantStreamRequestErrored(false);
  setAssistantStreamStopRequested(false);
  patchAssistantStream({
    sending: true,
    sendingConversationId: conversationId,
    activeMessageId: null,
    activeSurface: surface,
    activeConversationTitle: "",
    runSeq: 0,
    toolSteps: 0,
    // 继续是"同一件事的下半段"：输入区、附件与上一轮的轮次提示都不动/不复用。
    streamingText: "",
    streamingReasoning: "",
    streamingSources: [],
    streamingSourceMap: [],
    streamingTools: [],
    progressText: "",
    streamError: "",
  });
  notifyAssistantStreamTouTouStatus("thinking");
  const controller = new AbortController();
  setAssistantStreamAbortController(controller);
  const reloadConversations = () =>
    Promise.all(getAssistantStreamInstances().map((instance) => instance.reloadConversations()));
  const eventHandler = createAssistantStreamEventHandler({
    conversationId,
    controller,
    surface,
    reloadConversations,
    setTouTouStatus: notifyAssistantStreamTouTouStatus,
  });
  let failure: string | null = null;
  try {
    const permissionAxes = await resolvePermissionAxes(conversationId);
    await resumeAssistantMessage(
      conversationId,
      messageId,
      {
        compaction_threshold_tokens: getConversationContextState(conversationId).thresholdTokens,
        relaxed_mode: permissionAxes.relaxed,
        allow_write: permissionAxes.allowWrite,
      },
      eventHandler.handleEvent,
      controller.signal,
      surface,
    );
  } catch (error) {
    if (!controller.signal.aborted) {
      setAssistantStreamRequestErrored(true);
      failure = error instanceof Error ? error.message : t("assistantLimits.paused.resumeFailed");
      patchAssistantStream({ streamError: failure });
      notifyAssistantStreamTouTouStatus("error");
    }
  } finally {
    await finishAssistantStreamLifecycle({
      conversationId,
      controller,
      conversationTitle: eventHandler.getConversationTitle(),
      cancelled: eventHandler.isCancelled(),
      setTouTouStatus: notifyAssistantStreamTouTouStatus,
    });
  }
  return failure;
}
