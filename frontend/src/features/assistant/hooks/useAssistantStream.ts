// SPDX-License-Identifier: Apache-2.0
/**
 * 求职助手流式发送 hook：薄封装，状态本体在 assistantStreamStore（跨路由存活）。
 *
 * 问题 B 修复：原来这里的 10 余个 useState 都在组件实例上，切页卸载即丢失，
 * 且卸载 effect 会 abort 掉请求。现在 hook 只做三件事：
 * 1. 用 useSyncExternalStore 订阅全局 store（page/floating 共享同一份状态）；
 * 2. 把当前挂载实例的刷新回调注册给 store，供流结束收尾使用（卸载时注销）；
 * 3. 暴露 send/stop 两个动作（stop 只来自用户手动停止，卸载不再触发）。
 */

import { useCallback, useEffect, useSyncExternalStore } from "react";
import type { RefObject } from "react";
import type {
  AssistantMessageReferences,
  AssistantMessageSkill,
  AssistantSurface,
  ReasoningEffort,
} from "../../../types";
import type { PendingAttachment } from "../assistantUtils";
import { useTouTou } from "../../tou-tou/touTouContext";
import {
  getAssistantStreamState,
  registerAssistantStreamInstance,
  registerAssistantStreamTouTouSetter,
  sendAssistantStreamMessage,
  stopAssistantStream,
  subscribeAssistantStream,
} from "./assistantStreamStore";

interface Options {
  activeIdRef: RefObject<number | null>;
  reloadConversations: () => Promise<unknown>;
  loadDetail: (id: number) => Promise<void>;
  createConversation: () => Promise<number | null>;
  clearAttachments: () => void;
  attachmentReadsRef: RefObject<number>;
  attachmentsRef: RefObject<PendingAttachment[]>;
  jobIds: number[];
  /** T29 / #12：已选简历的复合引用数组（`internal:12` / `external:7`）。 */
  resumeRefs: string[];
  /** 发送成功后清空输入区的关联选择（F36）。 */
  clearContextRefs?: () => void;
  webSearch: boolean;
  reasoningEffort: ReasoningEffort;
  surface?: AssistantSurface;
  /** 当前引用的消息 id；发送时随请求带上，之后清空。 */
  quotedMessageId: number | null;
  clearQuote: () => void;
  /** T24：这一条消息要使用的技能 id（只在非空时随请求发送）。 */
  skillIds?: number[];
  /** 同一批技能的 id+名字快照（乐观气泡显示「使用 X」）。 */
  skillRefs?: AssistantMessageSkill[];
  /** 发送发起后清空输入区的技能选择。 */
  clearSkills?: () => void;
}

export function useAssistantStream(options: Options) {
  const { setStatus: setTouTouStatus } = useTouTou();
  const {
    activeIdRef,
    reloadConversations,
    loadDetail,
    createConversation,
    clearAttachments,
    attachmentReadsRef,
    attachmentsRef,
    jobIds,
    resumeRefs,
    clearContextRefs,
    webSearch,
    reasoningEffort,
    surface = "page",
    quotedMessageId,
    clearQuote,
    skillIds,
    skillRefs,
    clearSkills,
  } = options;
  const state = useSyncExternalStore(subscribeAssistantStream, getAssistantStreamState);
  // 流结束收尾（含离场期间结束的场景）需要刷新数据：把当前实例的回调注册给
  // store。这些回调都是稳定引用，注册只发生一次；卸载时注销。
  useEffect(
    () => registerAssistantStreamInstance({ activeIdRef, reloadConversations, loadDetail }),
    [activeIdRef, loadDetail, reloadConversations],
  );
  useEffect(() => {
    registerAssistantStreamTouTouSetter(setTouTouStatus);
    return () => registerAssistantStreamTouTouSetter(null);
  }, [setTouTouStatus]);
  const send = useCallback(
    (text: string, clearContent: () => void, contextRefs?: AssistantMessageReferences) =>
      sendAssistantStreamMessage(text, clearContent, {
        activeIdRef,
        reloadConversations,
        loadDetail,
        createConversation,
        clearAttachments,
        attachmentReadsRef,
        attachmentsRef,
        setTouTouStatus,
        jobIds,
        resumeRefs,
        contextRefs,
        clearContextRefs,
        webSearch,
        reasoningEffort,
        surface,
        quotedMessageId,
        clearQuote,
        skillIds,
        skillRefs,
        clearSkills,
      }),
    [
      activeIdRef,
      attachmentReadsRef,
      attachmentsRef,
      clearAttachments,
      clearContextRefs,
      clearQuote,
      clearSkills,
      createConversation,
      jobIds,
      loadDetail,
      quotedMessageId,
      reasoningEffort,
      reloadConversations,
      resumeRefs,
      setTouTouStatus,
      skillIds,
      skillRefs,
      surface,
      webSearch,
    ],
  );
  /**
   * #13A 重新生成最后一条助手回答：与 send 共用同一套流式生命周期与收尾刷新，
   * 只是不建会话、不插用户消息。生成期间 store 的 sending 为真，按钮据此置灰。
   */
  const regenerate = useCallback(
    (conversationId: number, messageId: number) =>
      sendAssistantStreamMessage(
        "",
        () => {},
        {
          activeIdRef,
          reloadConversations,
          loadDetail,
          createConversation,
          clearAttachments,
          attachmentReadsRef,
          attachmentsRef,
          setTouTouStatus,
          jobIds,
          resumeRefs,
          webSearch,
          reasoningEffort,
          surface,
          quotedMessageId,
          clearQuote,
        },
        { conversationId, messageId },
      ),
    [
      activeIdRef,
      attachmentReadsRef,
      attachmentsRef,
      clearAttachments,
      clearQuote,
      createConversation,
      jobIds,
      loadDetail,
      quotedMessageId,
      reasoningEffort,
      reloadConversations,
      resumeRefs,
      setTouTouStatus,
      surface,
      webSearch,
    ],
  );
  const stop = useCallback(() => {
    void stopAssistantStream();
  }, []);
  return { ...state, send, stop, regenerate };
}
