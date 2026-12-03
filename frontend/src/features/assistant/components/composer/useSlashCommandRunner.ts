// SPDX-License-Identifier: Apache-2.0
/**
 * 待执行命令的真正落地（04）：一条命令要么是**本机/会话动作**，要么是**助手任务**。
 *
 * 两段式的分工就落在这条分界线上：菜单里选中只写草稿标签（`useSlashDraft`），点发送或
 * 再按一次 Enter 才进这里。所以本模块的每个分支都在"用户已经明确提交"之后才跑：
 *
 * - `local`：不动会话记录，也**不**清空正文/引用/附件（`/清空` 是唯一例外——它本身就是
 *   用户提交的"清掉这条草稿"）。执行完，草稿里写的内容还在，用户可继续编辑再发。
 * - `task`（`/总结对话`）：**不**在本模块里。它要走正常消息路径，由 `useComposerSubmit`
 *   组装正文后发送——本模块因此只负责本机/会话动作，一个命令只有一条落地路径。
 *
 * 需要会话 id 的命令（导出、压缩、还原）在草稿对话里没有可操作的对象：调用方会把它们从
 * 菜单里藏掉；万一还是被调到，这里只给一句原因——不发请求，也不编造成功。
 */

import { useCallback, useState } from "react";
import { App as AntdApp } from "antd";
import { t } from "../../../../i18n";
import type { ReasoningEffort } from "../../../../types/assistant";
import { exportConversation } from "../../../../api/assistant";
import { downloadBlob } from "../../../../utils/download";
import { requestAssistantCommand, type AssistantCommandSurface } from "../../assistantCommandBus";
import { nextReasoningEffort, type SlashCommandId } from "./slashCommands";
import type { CompactionFlow } from "./useCompactionFlow";

export interface SlashCommandRunnerOptions {
  surface: AssistantCommandSurface;
  /** 压缩 / 导出 / 还原都按会话调用；`null` = 草稿对话。 */
  conversationId: number | null;
  webSearch: boolean;
  reasoningEffort: ReasoningEffort;
  onWebSearchChange: (value: boolean) => void;
  onReasoningEffortChange: (value: ReasoningEffort) => void;
  /** `/清空`：清正文、附件、关联与技能（由输入区实现，它才拿得到那几个 setter）。 */
  onClearDraft: () => void;
  onManageSkills: () => void;
  /** `/上下文`：打开工具栏那枚用量弹层（同一个弹层，不另造一个）。 */
  onOpenContextUsage: () => void;
  /** 附着在输入区上的压缩 / 还原确认框。 */
  compaction: CompactionFlow;
}

export interface SlashCommandRunner {
  run: (id: SlashCommandId) => void;
  /** 正在导出（避免连点导出两次，也让上层能把入口降级）。 */
  exporting: boolean;
}

/** 这条命令是否需要会话 id 才有意义（菜单据此隐藏，调用方不必自己记规则）。 */
export function slashCommandNeedsConversation(id: SlashCommandId): boolean {
  return id === "compact" || id === "restore" || id === "export";
}

export function useSlashCommandRunner(options: SlashCommandRunnerOptions): SlashCommandRunner {
  const {
    surface,
    conversationId,
    webSearch,
    reasoningEffort,
    onWebSearchChange,
    onReasoningEffortChange,
    onClearDraft,
    onManageSkills,
    onOpenContextUsage,
    compaction,
  } = options;
  const { message } = AntdApp.useApp();
  const [exporting, setExporting] = useState(false);

  /** 导出对话为 Markdown 文件：与侧栏那枚「导出」共用接口与下载器。 */
  const exportMarkdown = useCallback(() => {
    if (conversationId === null) {
      message.warning(t("assistantComposer.slash.draft.noConversation"));
      return;
    }
    setExporting(true);
    void (async () => {
      try {
        const { blob, filename } = await exportConversation(conversationId, "md", surface);
        downloadBlob(blob, filename);
        message.success(t("assistantComposer.slash.toast.exported"));
      } catch (error) {
        // 服务端给出可读原因时用它，否则退回一句本地文案（不吞错，也不假装成功）。
        message.error(
          error instanceof Error ? error.message : t("assistantComposer.slash.toast.exportFailed"),
        );
      } finally {
        setExporting(false);
      }
    })();
  }, [conversationId, message, surface]);

  const run = useCallback(
    (id: SlashCommandId) => {
      switch (id) {
        case "new":
          // 新会话由页面侧的会话 hook 处理；这里**不动**正文，草稿还在用户手里。
          requestAssistantCommand("new-conversation", surface);
          return;
        case "clear":
          onClearDraft();
          return;
        case "web":
          onWebSearchChange(!webSearch);
          return;
        case "think":
          onReasoningEffortChange(nextReasoningEffort(reasoningEffort));
          return;
        case "permission":
          requestAssistantCommand("permission-menu", surface);
          return;
        case "persona":
          requestAssistantCommand("persona-menu", surface);
          return;
        case "skills":
          onManageSkills();
          return;
        case "context":
          onOpenContextUsage();
          return;
        case "compact":
          if (conversationId === null) {
            message.warning(t("assistantComposer.slash.draft.noConversation"));
            return;
          }
          // 显式发送只走到"预估"；真压由用户在确认框里点第二次。
          compaction.requestCompact();
          return;
        case "restore":
          if (conversationId === null) {
            message.warning(t("assistantComposer.slash.draft.noConversation"));
            return;
          }
          compaction.requestRestore();
          return;
        case "export":
          exportMarkdown();
          return;
        default:
          // `summarize` 由提交入口直接组装消息发走（走正常消息路径），不会落到这里；
          // 其余未知 id 也不静默：告诉用户这条命令还没有实现。
          message.warning(t("assistantComposer.slash.toast.unsupported"));
          return;
      }
    },
    [
      compaction,
      conversationId,
      exportMarkdown,
      message,
      onClearDraft,
      onManageSkills,
      onOpenContextUsage,
      onReasoningEffortChange,
      onWebSearchChange,
      reasoningEffort,
      surface,
      webSearch,
    ],
  );

  return { run, exporting };
}
