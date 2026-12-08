// SPDX-License-Identifier: Apache-2.0
/**
 * 生成期间的发送队列编排（#30）。
 *
 * 输入框在生成中保持可编辑：Enter / 发送动作默认排队（最多 3 条），停止键旁另有
 * 「打断并发送」把当前这句插到队首。队列本体在 `assistantQueueStore`，这里只做：
 * 入队/去重、当前会话匹配、流结束后的自动发送、停止后的暂停与恢复。
 *
 * 停止**不丢弃**队列：停止是"先别再说"，不是"把我刚排的几句也删了"。暂停后队列
 * 仍在输入框上方，用户可改、可删，也可点「继续发送」把队首发出去。
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { AssistantMessageReferences } from "../../../types";
import { t } from "../../../i18n";
import { ensureAssistantTurnSettingLoaded } from "../assistantTurnSettings";
import { getAssistantMidTurnMode } from "./useAssistantMidTurnMode";
import { stripSlashTokens } from "../components/composer/slashCommands";
import {
  ASSISTANT_QUEUE_LIMIT,
  enqueueAssistantMessage,
  getAssistantQueue,
  removeQueuedAssistantMessage,
  subscribeAssistantQueue,
  takeQueuedAssistantMessage,
} from "./assistantQueueStore";

interface Options {
  conversationId: number | null;
  sending: boolean;
  content: string;
  attachmentsCount: number;
  send: (text: string, clearContent: () => void, refs?: AssistantMessageReferences) => void;
  stop: () => void;
  clearContent: () => void;
  notify: (text: string) => void;
  /** 发送前给正文追加本轮上下文（邮件深链用）；队列里的原文仍是用户看到的那句。 */
  transformText?: (text: string) => string;
  /** 真正发出后清掉一次性上下文（例如邮件 chip）；空内容/重复点击不会触发。 */
  onAfterSend?: () => void;
}

export function useAssistantQueuedSend({
  conversationId,
  sending,
  content,
  attachmentsCount,
  send,
  stop,
  clearContent,
  notify,
  transformText,
  onAfterSend,
}: Options) {
  const allQueue = useSyncExternalStore(subscribeAssistantQueue, getAssistantQueue);
  // #17：本 hook 是「生成中再发一条」的直接消费者（submit 里读模式），取数只在这里触发
  // 一次（幂等、失败回默认）。`MessageCollapse` 与 `ComposerToolbar` 只读同一份模块缓存。
  useEffect(() => {
    void ensureAssistantTurnSettingLoaded();
  }, []);
  // UI 只展示当前会话的待发消息；别的会话的队列留着，切回去再发，不能串台也不能丢。
  const queue = allQueue.filter((item) => item.conversationId === conversationId);
  // 停止后暂停自动发送；队列与输入框都保留，用户点「继续发送」才恢复。
  const [paused, setPaused] = useState(false);
  /**
   * 一次「流结束」只发一条：`send` 之后 sending 可能还没变 true，effect 会因队列
   * 变化再次触发；没有这道闸门会把 2 条待发在同一拍连发出去。等 sending 真的
   * 变 true（新一轮开始）再放开。
   */
  const dispatchingRef = useRef(false);

  // 流结束（正常完成 / 停止 / 失败）后自动发队首；只发与本页当前会话相同的那条。
  // 别的会话的队首不清理也不发送，用户切回去时再发。
  useEffect(() => {
    if (sending) {
      dispatchingRef.current = false;
      return;
    }
    if (paused || allQueue.length === 0 || dispatchingRef.current) return;
    const head = allQueue[0];
    if (head.conversationId !== conversationId) return;
    dispatchingRef.current = true;
    removeQueuedAssistantMessage(head.id);
    send(transformText ? transformText(head.text) : head.text, clearContent, head.refs);
    onAfterSend?.();
  }, [sending, paused, allQueue, conversationId, send, clearContent, transformText, onAfterSend]);

  const interruptAndSend = useCallback(
    (refs?: AssistantMessageReferences) => {
      // 打断并发送走同一条剔除规则（#26），否则"排队版"与"直接发版"的正文会不一样。
      const text = stripSlashTokens(content).trim();
      if (!text) return;
      if (enqueueAssistantMessage({ conversationId, text, refs }, true) === "full") {
        notify(t("assistantComposer.queue.full", { count: ASSISTANT_QUEUE_LIMIT }));
        return;
      }
      clearContent();
      // 队列 effect 会在 sending 变 false 后发出队首（这句已经插到最前面）。
      setPaused(false);
      if (sending) stop();
    },
    [content, conversationId, sending, stop, clearContent, notify],
  );

  const submit = useCallback(
    (refs?: AssistantMessageReferences) => {
      // #26：`/技能名` 是"从面板选过它"的提示 token，不是用户要说的话——发送前剔掉
      // **行首那一个**（正文其余部分逐字保留）。技能是否生效看 selectedSkillIds，
      // 与这段文字无关：用户删掉 token 不会静默取消技能，留着也不会重复注入。
      const body = stripSlashTokens(content);
      const text = body.trim();
      if (sending) {
        if (!text) {
          if (attachmentsCount > 0) notify(t("assistantComposer.queue.textOnly"));
          return;
        }
        // #17：生成中再发一条怎么处理由设置决定，**Enter 与按钮走同一条路**——
        // 按钮只是显示成「发送」或「打断并发送」，真正的分流在这里，避免出现
        // "按钮是打断、回车仍排队"的割裂。设置读模块级缓存（读不到就是 `queue`）。
        if (getAssistantMidTurnMode() === "interrupt") {
          interruptAndSend(refs);
          return;
        }
        if (enqueueAssistantMessage({ conversationId, text, refs }) === "full") {
          notify(t("assistantComposer.queue.full", { count: ASSISTANT_QUEUE_LIMIT }));
          return;
        }
        clearContent();
        return;
      }
      if (!text && attachmentsCount === 0) return;
      send(transformText ? transformText(body) : body, clearContent, refs);
      onAfterSend?.();
    },
    [
      sending,
      content,
      attachmentsCount,
      conversationId,
      send,
      clearContent,
      notify,
      transformText,
      onAfterSend,
      interruptAndSend,
    ],
  );

  const remove = useCallback((id: number) => removeQueuedAssistantMessage(id), []);
  /** 点队列里的一条：取回输入框，用户改完再发（ledger「可删可改」）。 */
  const take = useCallback((id: number) => takeQueuedAssistantMessage(id), []);
  /** 停止生成，但保留待发队列并暂停自动发送。 */
  const stopKeepingQueue = useCallback(() => {
    setPaused(true);
    stop();
  }, [stop]);
  /** 继续发队首；effect 会在 sending=false 且 paused=false 时发出。 */
  const resumeQueue = useCallback(() => setPaused(false), []);

  return {
    queue,
    paused,
    submit,
    interruptAndSend,
    remove,
    take,
    stopKeepingQueue,
    resumeQueue,
  };
}
