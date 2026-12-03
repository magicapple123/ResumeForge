// SPDX-License-Identifier: Apache-2.0
/**
 * 上下文压缩 / 还原的编排（#10 + 04）。
 *
 * 抽出来的原因只有一个：`/压缩` 必须和「上下文用量」弹层走**同一条**流程——
 * 先 dry-run 拿预估（不写库、不调模型）→ 用户明确确认 → 才真的压一次。
 * 两处各写一遍的话，迟早会出现"命令里跳过确认直接压"这种花掉一次模型调用的事故。
 *
 * 三个失败面都要有话说，别静默：
 * - 没有会话 id（草稿对话）：动作不可用，调用方给出原因；
 * - dry-run 说 `turns_covered === 0`：弹层里写「没有可压缩的内容」，确认按钮禁用；
 * - 接口报错：Toast 提示失败，不改本地状态（不假装成功）。
 */

import { useCallback, useState } from "react";
import { App as AntdApp } from "antd";
import { t } from "../../../../i18n";
import {
  compactAssistantConversation,
  restoreAssistantConversation,
} from "../../../../api/assistant";
import type { AssistantCompactionResult } from "../../../../types";

/** 弹层里可能打开的两个确认框：压缩（先 dry-run）与还原。 */
export type CompactionDialog = "compact" | "restore" | null;

export interface CompactionFlow {
  /** 正在请求中（dry-run、真压、还原共用一把锁，避免连点并发花两次调用）。 */
  busy: boolean;
  dialog: CompactionDialog;
  /** dry-run 的预估结果；确认框里显示"从多少到多少、覆盖几轮"。 */
  preview: AssistantCompactionResult | null;
  /** 能不能做（没有会话 id 或正在请求时不能）。 */
  canAct: boolean;
  /** 第一步：只问预估，拿到数字再让用户决定要不要花这次调用。 */
  requestCompact: () => void;
  /** 打开还原确认（调用前请先确认有压缩摘要）。 */
  requestRestore: () => void;
  /** 第二步：真跑一次压缩。 */
  confirmCompact: () => void;
  confirmRestore: () => void;
  closeDialog: () => void;
}

export interface CompactionFlowOptions {
  /** 压缩 / 还原都是按会话的接口；`null` 时两个动作整体不可用。 */
  conversationId: number | null;
  /** 压缩或还原成功后让上层重取用量（面板上的数字必须跟着变）。 */
  onContextChanged?: () => void;
}

export function useCompactionFlow({
  conversationId,
  onContextChanged,
}: CompactionFlowOptions): CompactionFlow {
  const { message } = AntdApp.useApp();
  const [dialog, setDialog] = useState<CompactionDialog>(null);
  const [preview, setPreview] = useState<AssistantCompactionResult | null>(null);
  const [busy, setBusy] = useState(false);
  const canAct = conversationId !== null && !busy;

  const closeDialog = useCallback(() => {
    setDialog(null);
    setPreview(null);
  }, []);

  const requestCompact = useCallback(() => {
    if (conversationId === null || busy) return;
    setBusy(true);
    void (async () => {
      try {
        setPreview(await compactAssistantConversation(conversationId, true));
        setDialog("compact");
      } catch {
        message.error(t("contextUsage.compaction.toast.failed"));
      } finally {
        setBusy(false);
      }
    })();
  }, [busy, conversationId, message]);

  const confirmCompact = useCallback(() => {
    if (conversationId === null || busy) return;
    setBusy(true);
    void (async () => {
      try {
        const result = await compactAssistantConversation(conversationId, false);
        message.success(
          t("contextUsage.compaction.toast.compacted", { turns: result.turns_covered }),
        );
        setDialog(null);
        setPreview(null);
        onContextChanged?.();
      } catch {
        message.error(t("contextUsage.compaction.toast.failed"));
      } finally {
        setBusy(false);
      }
    })();
  }, [busy, conversationId, message, onContextChanged]);

  const requestRestore = useCallback(() => {
    if (conversationId === null || busy) return;
    setDialog("restore");
  }, [busy, conversationId]);

  const confirmRestore = useCallback(() => {
    if (conversationId === null || busy) return;
    setBusy(true);
    void (async () => {
      try {
        await restoreAssistantConversation(conversationId);
        message.success(t("contextUsage.compaction.toast.restored"));
        setDialog(null);
        onContextChanged?.();
      } catch {
        message.error(t("contextUsage.compaction.toast.failed"));
      } finally {
        setBusy(false);
      }
    })();
  }, [busy, conversationId, message, onContextChanged]);

  return {
    busy,
    dialog,
    preview,
    canAct,
    requestCompact,
    requestRestore,
    confirmCompact,
    confirmRestore,
    closeDialog,
  };
}
