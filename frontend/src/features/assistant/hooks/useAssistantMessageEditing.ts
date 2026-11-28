// SPDX-License-Identifier: Apache-2.0
/**
 * 用户消息「编辑」后的重跑（#30）。
 *
 * 语义与台账一致：确认 → 批量删除该条消息及其后的全部消息 → 用修改后的文本重新
 * 发送。只删这一段，前面已经完成的轮次保留；确认文案把条数与"不可恢复"说清。
 */
import { useCallback } from "react";
import type {
  AssistantMessage,
  AssistantMessageReferences,
  AssistantSurface,
} from "../../../types";
import { deleteAssistantMessages } from "../../../api/assistant";
import { t } from "../../../i18n";

interface ConfirmOptions {
  title: string;
  content: string;
  okText: string;
  cancelText: string;
  onOk: () => Promise<void>;
}

interface Options {
  conversationId: number | null;
  messages: readonly AssistantMessage[];
  surface: AssistantSurface;
  send: (text: string, clearContent: () => void, refs?: AssistantMessageReferences) => void;
  confirm: (options: ConfirmOptions) => void;
  notifyError: (text: string) => void;
}

function referencesOf(message: AssistantMessage): AssistantMessageReferences {
  return {
    job_id: message.context.job_id,
    job_title: message.context.job_title,
    job_company: message.context.job_company,
    resume_id: message.context.resume_id,
    resume_ref: message.context.resume_ref,
    resume_kind: message.context.resume_kind,
    resume_title: message.context.resume_title,
  };
}

export function useAssistantMessageEditing({
  conversationId,
  messages,
  surface,
  send,
  confirm,
  notifyError,
}: Options) {
  return useCallback(
    (target: AssistantMessage, text: string) => {
      const trimmed = text.trim();
      if (conversationId === null || !trimmed) return;
      const index = messages.findIndex((message) => message.id === target.id);
      if (index < 0) return;
      const removed = messages.slice(index);
      const changed = removed.some((message) =>
        (message.context.tool_calls ?? []).some((call) => call.changed),
      );
      confirm({
        title: t("assistantUi.messageEdit.confirmTitle"),
        content: t("assistantUi.messageEdit.confirmBody", {
          count: removed.length,
          writeHint: changed ? t("assistantUi.messageEdit.writeHint") : "",
        }),
        okText: t("assistantUi.messageEdit.confirmOk"),
        cancelText: t("common.action.cancel"),
        onOk: async () => {
          try {
            await deleteAssistantMessages(
              conversationId,
              removed.map((message) => message.id),
              surface,
            );
          } catch (error) {
            notifyError(t("assistantUi.messageEdit.deleteFailed"));
            throw error;
          }
          send(trimmed, () => undefined, referencesOf(target));
        },
      });
    },
    [conversationId, messages, surface, send, confirm, notifyError],
  );
}
