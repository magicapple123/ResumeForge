// SPDX-License-Identifier: Apache-2.0
/**
 * 求职助手消息输入区：关联上下文 chip、引用、附件、数据权限提示与工具栏。
 *
 * ## `/` 命令是两段式的（04）
 *
 * 1. 菜单里点选 / Enter / Tab → 只把一条**结构化**命令记进草稿（`useSlashDraft`），
 *    输入框上方出现带 × 的标签；不执行、不发请求、正文与附件一个都不动。
 * 2. 点发送按钮、或再按一次 Enter → `useComposerSubmit` 才分流执行（本机动作 / 助手任务）。
 *
 * 因此"正在回复中按 Enter 就把命令跑掉""选中命令等于发出去了"这类缺陷在结构上不会发生：
 * 执行只出现在提交入口里，而提交入口挡着合成态、忙碌态与重复点击。
 */

import { App, Alert, Input } from "antd";
import type { GetRef } from "antd";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ASSISTANT_ACCEPT,
  MAX_ATTACHMENT_COUNT,
  clipboardImages,
  type PendingAttachment,
} from "../assistantUtils";
import type {
  AssistantMessageReferences,
  AssistantQuotedMessage,
  AssistantSkill,
} from "../../../types";
import type { ContextUsage, ReasoningEffort } from "../../../types/assistant";
import type {
  ConversationSkillBudget,
  ConversationSkillItem,
} from "../../../api/conversationSkills";
import FileDropZone from "../../../components/common/FileDropZone";
import { appendTranscript } from "../../interview-voice/appendTranscript";
import { VoiceButton } from "../../interview-voice/VoiceButton";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { useAssistantPermission } from "../assistantPermission";
import { useAssistantShortcuts } from "../hooks/useAssistantShortcuts";
import { forgetSlashTokens, SLASH_COMMANDS, type SlashCommandId } from "./composer/slashCommands";
import ComposerAttachments from "./composer/ComposerAttachments";
import ComposerQuoteChip from "./composer/ComposerQuoteChip";
import ComposerSendQueue from "./composer/ComposerSendQueue";
import ComposerToolbar from "./composer/ComposerToolbar";
import CompactionDialogs from "./composer/CompactionDialogs";
import ContextChips from "./composer/ContextChips";
import PermissionConfirmModal from "./composer/PermissionConfirmModal";
import SkillChips from "./composer/SkillChips";
import SlashDraftChip from "./composer/SlashDraftChip";
import SlashMenu from "./composer/SlashMenu";
import { nativeTextAreaFrom, resolveSkill, useSlashCommands } from "./composer/useSlashCommands";
import { useCompactionFlow } from "./composer/useCompactionFlow";
import { useComposerSubmit } from "./composer/useComposerSubmit";
import { useContextLabels } from "./composer/useContextLabels";
import {
  useSlashCommandRunner,
  slashCommandNeedsConversation,
} from "./composer/useSlashCommandRunner";
import { useSlashDraft } from "./composer/useSlashDraft";

/** 输入框的 ref 类型从 antd 自己的组件上取，不深路径 import（见 AGENTS「Ant Design 使用规范」第 9 条）。 */
type ComposerTextAreaRef = GetRef<typeof Input.TextArea>;

interface Props {
  compact?: boolean;
  /** 当前会话 id；新会话还没有 id（数据权限覆盖按会话存本机）。 */
  conversationId?: number | null;
  content: string;
  attachments: PendingAttachment[];
  sending: boolean;
  attachmentReads: number;
  jobIds: number[];
  /** T29 / #12：已选简历的复合引用数组（`internal:12` / `external:7`）。 */
  resumeRefs: string[];
  webSearch: boolean;
  reasoningEffort: ReasoningEffort;
  /** 技能库（菜单候选）：新建/导入技能后由页面重挂载刷新。 */
  skillCatalog: AssistantSkill[];
  /** 本对话已启用（草稿态 = 暂存）的技能，按启用顺序。 */
  selectedSkills: ConversationSkillItem[];
  /** 本对话的技能注入预算；草稿态为 null。 */
  skillBudget: ConversationSkillBudget | null;
  skillsLoaded: boolean;
  togglingSkillId: number | null;
  onContentChange: (value: string) => void;
  onJobIdsChange: (ids: number[]) => void;
  onResumeRefsChange: (refs: string[]) => void;
  /** 邮件中心「交给投投分析」带入的邮件上下文 chip（只读，可移除）。 */
  mailContextLabel?: string;
  onClearMailContext?: () => void;
  onWebSearchChange: (value: boolean) => void;
  onReasoningEffortChange: (value: ReasoningEffort) => void;
  onToggleSkill: (skill: AssistantSkill, enabled: boolean) => void;
  onManageSkills: () => void;
  onAddAttachment: (file: File) => void;
  onRemoveAttachment: (id: number) => void;
  /** 当前引用的消息（右键消息「引用这条继续问」后出现）。 */
  quoted: AssistantQuotedMessage | null;
  onClearQuote: () => void;
  /** 上下文用量（需求 #6）：`null` = 还没拿到，chip 显示「—」。 */
  contextUsage?: ContextUsage | null;
  /** 弹层里改了上下文窗口后的本地重算。 */
  onContextWindowSaved?: (windowTokens: number) => void;
  /** 压缩或还原成功后让上层重取用量（#10）。 */
  onContextChanged?: () => void;
  onSend: (refs?: AssistantMessageReferences) => void;
  /** #30：生成中待发队列（最多 3 条）；不传时输入框生成中仍可编辑但不展示队列。 */
  queued?: readonly { id: number; text: string }[];
  onRemoveQueued?: (id: number) => void;
  /** 点队列里的一条把它取回输入框修改。 */
  onEditQueued?: (id: number) => void;
  /** 停止后队列被暂停，需用户点「继续发送」。 */
  queuePaused?: boolean;
  onResumeQueue?: () => void;
  /** #30：停止键旁的「打断并发送」。 */
  onInterruptAndSend?: (refs?: AssistantMessageReferences) => void;
  onStop: () => void;
  /**
   * 挂载后把焦点送进输入框（投投浮窗打开时用）。
   *
   * 为什么是「挂载后聚焦」而不是 `autoFocus`：浮窗里的 `AssistantPage` 走
   * `Suspense` + 懒加载，会话历史也可能还在取，textarea 会晚于卡片挂载；裸
   * `autoFocus` 只在元素首次插入时生效一次，晚挂载就完全落空。
   */
  autoFocusOnMount?: boolean;
}

export default function AssistantComposer({
  compact = false,
  conversationId,
  content,
  attachments,
  sending,
  attachmentReads,
  jobIds,
  resumeRefs,
  webSearch,
  reasoningEffort,
  skillCatalog,
  selectedSkills,
  skillBudget,
  skillsLoaded,
  togglingSkillId,
  onContentChange,
  onJobIdsChange,
  onResumeRefsChange,
  mailContextLabel,
  onClearMailContext,
  onWebSearchChange,
  onReasoningEffortChange,
  onToggleSkill,
  onManageSkills,
  onAddAttachment,
  onRemoveAttachment,
  quoted,
  onClearQuote,
  contextUsage = null,
  onContextWindowSaved,
  onContextChanged,
  onSend,
  queued = [],
  onRemoveQueued,
  onEditQueued,
  queuePaused = false,
  onResumeQueue,
  onInterruptAndSend,
  onStop,
  autoFocusOnMount = false,
}: Props) {
  // 本组件用模块级 t()：必须订阅语言变化，否则切语言后输入区不重渲染。
  useLocale();
  const { message } = App.useApp();
  // 数据权限（D19/D20）：默认「跟随全局」，有会话时按会话覆盖。
  const permission = useAssistantPermission(conversationId ?? null);
  // 岗位/简历的展示口径与「本轮引用」快照（F36 一处实现）：发送时随消息带上，
  // 发送后页面清空选择，乐观气泡仍能显示这段引用。
  const { jobLabels, resumeLabels, refs: contextRefs } = useContextLabels(jobIds, resumeRefs);
  const textAreaRef = useRef<ComposerTextAreaRef | null>(null);
  // 一次打开只聚焦一次：`sending` 变化会让下面的 effect 重跑，不能变成"每轮回复结束
  // 都把焦点从用户手里抢回输入框"。
  const autoFocusDoneRef = useRef(false);
  useEffect(() => {
    if (!autoFocusOnMount || autoFocusDoneRef.current) return;
    // 无论最终聚没聚上，这次请求都算处理完：发送中不抢焦点，也不排队等发送结束。
    autoFocusDoneRef.current = true;
    if (sending) return;
    const node = textAreaRef.current;
    if (node === null) return;
    try {
      node.focus();
    } catch {
      // 聚焦失败静默：打开浮窗不能因为聚焦不了而报错（例如元素已在卸载途中）。
    }
  }, [autoFocusOnMount, sending]);

  // 光标写回要摸到原生 `<textarea>`；antd 的 ref → 原生元素由 composer 模块提供。
  const getNativeTextArea = useCallback(() => nativeTextAreaFrom(textAreaRef.current), []);

  // 待执行命令按会话归属：切到别的会话读不到，切回来还在（正文由页面持有，这里只管命令）。
  const draft = useSlashDraft(conversationId ?? null);
  // `/上下文` 要打开工具栏那枚弹层：这里用一次性的"打开请求"驱动它，不另做一个弹层。
  const [contextOpenSignal, setContextOpenSignal] = useState(0);

  // 有会话才能导出 / 压缩 / 还原；有压缩摘要才谈得上还原。藏掉这些，比列出来点了必失败好。
  const hiddenCommands = useMemo(() => {
    const hidden = new Set<SlashCommandId>();
    const noConversation = conversationId === null || conversationId === undefined;
    if (noConversation) {
      SLASH_COMMANDS.forEach((command) => {
        if (slashCommandNeedsConversation(command.id)) hidden.add(command.id);
      });
    }
    if (!contextUsage?.compaction) hidden.add("restore");
    return hidden;
  }, [contextUsage, conversationId]);

  // 压缩 / 还原的编排与弹层：与「上下文用量」弹层共用同一个 hook 与同一份确认框。
  const compaction = useCompactionFlow({
    conversationId: conversationId ?? null,
    onContextChanged,
  });

  /** `/清空` 的语义：用户提交的清空动作，正文、附件、关联与技能一起清。 */
  const clearDraft = useCallback(() => {
    onContentChange("");
    attachments.forEach((attachment) => onRemoveAttachment(attachment.id));
    onJobIdsChange([]);
    onResumeRefsChange([]);
    selectedSkills.forEach((skill) => onToggleSkill(resolveSkill(skillCatalog, skill), false));
    forgetSlashTokens();
  }, [
    attachments,
    onContentChange,
    onJobIdsChange,
    onRemoveAttachment,
    onResumeRefsChange,
    onToggleSkill,
    selectedSkills,
    skillCatalog,
  ]);

  const runner = useSlashCommandRunner({
    surface: compact ? "floating" : "page",
    conversationId: conversationId ?? null,
    webSearch,
    reasoningEffort,
    onWebSearchChange,
    onReasoningEffortChange,
    onClearDraft: clearDraft,
    onManageSkills,
    onOpenContextUsage: () => setContextOpenSignal((current) => current + 1),
    compaction,
  });

  // 提交入口：菜单选中的命令在这里才执行；`/总结对话` 由它组装正文后走正常消息路径。
  const { submit } = useComposerSubmit({
    sending,
    content,
    draftCommand: draft.command,
    clearDraftCommand: draft.clear,
    runCommand: runner.run,
    onContentChange,
    onSend,
  });

  const slash = useSlashCommands({
    content,
    skillCatalog,
    selectedSkills,
    onPickCommand: draft.select,
    onContentChange,
    onToggleSkill,
    hiddenCommands,
    getNativeTextArea,
  });

  // 两条快捷键（#33）：Esc 停止生成（面板 / 弹层开着时先让它们处理），Ctrl/Cmd+K 聚焦。
  useAssistantShortcuts({
    onEscape: () => {
      if (slash.isOpen) {
        slash.close();
        return;
      }
      // 只有"正在生成"时 Esc 才有事可做；空闲时按 Esc 不改任何状态。
      if (sending) onStop();
    },
    onFocusComposer: () => {
      const node = getNativeTextArea();
      if (node === null) return;
      node.focus();
      // 光标落到末尾、**不选中**已有文字：全选会让下一次输入把整段替换掉。
      const end = node.value.length;
      node.setSelectionRange(end, end);
    },
  });

  /**
   * 直接往输入框里粘贴截图。
   *
   * 只有剪贴板里**真的有图片**时才拦：粘贴文本、链接、代码时必须原样放行，
   * 否则换行会被吃掉（`clipboardImages` 对非图片返回空数组，这里直接 return）。
   * 截图粘贴是加速器，「附件」按钮才是键盘、读屏和手机上的正式入口。
   */
  const handlePaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (sending) return;
    const pasted = clipboardImages(event.clipboardData);
    if (pasted.length === 0) return;
    event.preventDefault();
    // 额度在 addAttachment 里同步预占，连着粘几张也不会超额。
    pasted.forEach((file) => onAddAttachment(file));
  };

  return (
    <FileDropZone
      accept={ASSISTANT_ACCEPT}
      disabled={
        compact || sending || attachmentReads > 0 || attachments.length >= MAX_ATTACHMENT_COUNT
      }
      hint={t("assistantComposer.dropHint")}
      onFiles={(dropped) => dropped.forEach((file) => onAddAttachment(file))}
      onRejected={(count) => message.warning(t("assistantComposer.toast.rejectedCount", { count }))}
    >
      <div className="assistant-composer">
        {/* 关联上下文 chip 行（R06-A）：只在已选时出现，入口在工具栏的 `+` 面板里。 */}
        {!compact && (
          <ContextChips
            jobIds={jobIds}
            resumeRefs={resumeRefs}
            jobLabels={jobLabels}
            resumeLabels={resumeLabels}
            onJobIdsChange={onJobIdsChange}
            onResumeRefsChange={onResumeRefsChange}
            mailContextLabel={mailContextLabel}
            onClearMailContext={onClearMailContext}
          />
        )}
        {/* 对话技能 chip 行（T14）：只在已选时出现（空态入口同样收进 `+`）。 */}
        <SkillChips
          catalog={skillCatalog}
          selected={selectedSkills}
          budget={skillBudget}
          togglingId={togglingSkillId}
          disabled={sending}
          onToggle={onToggleSkill}
        />
        {quoted ? <ComposerQuoteChip quoted={quoted} onClear={onClearQuote} /> : null}
        {/* 待执行命令（04）：选中只挂这枚标签，发送才执行。 */}
        {draft.command !== null ? (
          <SlashDraftChip command={draft.command} onRemove={draft.clear} />
        ) : null}
        {!compact && attachments.length > 0 && (
          <Alert type="info" showIcon title={t("assistantComposer.notice.attachments")} />
        )}
        <ComposerAttachments
          attachments={attachments}
          disabled={sending}
          onRemove={onRemoveAttachment}
        />
        {/* #30：生成中按 Enter 排队的消息；可逐条点回输入框修改或删除。 */}
        <ComposerSendQueue
          queued={queued}
          paused={queuePaused}
          onRemove={onRemoveQueued}
          onEdit={onEditQueued}
          onResume={onResumeQueue}
        />
        {/* #12：常驻琥珀横幅已删除，档位可见性由输入区那颗 chip 承担；
            高风险档位改为选中时弹一次性确认卡（挂在组件尾部）。 */}
        <div className="assistant-composer-input">
          {/* `/` 命令面板（#26）：贴在输入框上方，只有"正在打一条命令"时才挂上 DOM。 */}
          {slash.isOpen ? (
            <SlashMenu
              items={slash.items}
              activeIndex={slash.activeIndex}
              listId={slash.listId}
              onHover={slash.setActiveIndex}
              onSelect={slash.selectItem}
            />
          ) : null}
          <Input.TextArea
            ref={textAreaRef}
            value={content}
            // 初始只要一行，随内容长到 8 行；高度完全由 autoSize 决定，CSS 不再锁死。
            autoSize={{ minRows: 1, maxRows: 8 }}
            placeholder={t("assistantComposer.placeholder.content")}
            // 面板的无障碍接线（ARIA 1.2 combobox 形态）：
            // `<textarea>` 的隐式 role 是 `textbox`，而 `aria-expanded` 不在 textbox
            // 支持的状态里（axe `aria-allowed-attr`，2026-11-30 三平台 CI 红）。
            // 四属性成套构成「可展开的建议列表」——展开态、列表 id、当前高亮项、
            // 候选来源，只有 `combobox` 角色全部允许，所以把输入框显式声明成 combobox，
            // 而不是删掉 `aria-expanded` 让读屏失去开合状态。
            role="combobox"
            aria-expanded={slash.isOpen}
            aria-controls={slash.isOpen ? slash.listId : undefined}
            aria-activedescendant={slash.activeOptionId}
            aria-autocomplete="list"
            aria-haspopup="listbox"
            onPaste={handlePaste}
            onChange={(event) => {
              onContentChange(event.target.value);
              // 光标位置只在这里拿得到：`/` 的触发判定依赖"光标前一个字符"。
              const caret = event.target.selectionStart ?? event.target.value.length;
              slash.handleValueChange(event.target.value, caret);
            }}
            onCompositionStart={slash.handleCompositionStart}
            onCompositionEnd={slash.handleCompositionEnd}
            onKeyDown={(event) => {
              // 面板吃掉的键（↑↓ / Enter / Tab / Esc）不再往下走，避免"选中 + 发送"双触发。
              slash.handleKeyDown(event);
            }}
            onPressEnter={(event) => {
              if (event.shiftKey) return;
              // 三条闸门，缺一条都会"发出一条只是想选命令的半截消息"：
              // 1) 输入法合成中：回车是确认候选词，不是发送（中文输入必踩）；
              // 2) 命令面板开着：回车属于面板，选中由面板的 onKeyDown 负责（第一段）；
              // 3) 有草稿命令时：这一次回车是第二段——执行/发送，只走同一个提交入口。
              if (event.nativeEvent.isComposing || slash.isComposing()) return;
              if (slash.isOpen) return;
              event.preventDefault();
              submit(contextRefs);
            }}
          />
        </div>
        <ComposerToolbar
          compact={compact}
          content={content}
          sending={sending}
          attachmentsCount={attachments.length}
          attachmentReads={attachmentReads}
          webSearch={webSearch}
          reasoningEffort={reasoningEffort}
          permission={{
            conversationId: conversationId ?? null,
            choice: permission.choice,
            effectiveLevel: permission.effectiveLevel,
            editable: permission.editable,
            onChange: permission.requestChoice,
          }}
          // 左侧「+」面板（R06-A）：附件 / 关联岗位 / 关联简历 / 技能 四组一个入口。
          addMenu={{
            compact,
            sending,
            attachmentReads,
            attachmentsCount: attachments.length,
            jobIds,
            resumeRefs,
            skillCatalog,
            selectedSkills,
            skillBudget,
            skillsLoaded,
            togglingSkillId,
            onJobIdsChange,
            onResumeRefsChange,
            onToggleSkill,
            onManageSkills,
            onAddAttachment,
          }}
          // 语音槽位（T12）：录音 → 转写 → 追加到已输入文字后面；只写 state，绝不自动发送。
          // R06-C：它渲染在右侧组里（ReasoningChip → 语音 → 发送），仍由语音线填。
          voiceSlot={
            <div className="composer-voice-slot">
              <VoiceButton
                maxSeconds={180}
                disabled={sending}
                // #9：这里不排第二行提示（浮层会压住输入框文字），隐私告知走 Tooltip
                // 与录音胶囊的 title/aria-label。面试页不传，保持 inline。
                recordingHint="tooltip"
                onTranscribed={(text) => onContentChange(appendTranscript(content, text))}
              />
            </div>
          }
          onWebSearchChange={onWebSearchChange}
          onReasoningEffortChange={onReasoningEffortChange}
          contextUsage={contextUsage}
          contextOpenSignal={contextOpenSignal}
          onContextWindowSaved={onContextWindowSaved}
          contextConversationId={conversationId ?? null}
          onContextChanged={onContextChanged}
          // 一枚待执行命令也算"可以提交"：正文空着也能发（04 定稿）。
          hasDraftCommand={draft.command !== null}
          onSend={() => submit(contextRefs)}
          onInterruptAndSend={
            onInterruptAndSend ? () => onInterruptAndSend(contextRefs) : undefined
          }
          onStop={onStop}
        />
      </div>
      {/* #12 一次性确认卡：只在 needsConfirm 命中时打开；卡片开着时发送仍用旧档位。 */}
      <PermissionConfirmModal
        level={permission.pendingLevel}
        onConfirm={permission.confirmPending}
        onCancel={permission.cancelPending}
      />
      {/* `/压缩`、`/还原上下文` 的预估与确认：与用量弹层同一份弹层。 */}
      <CompactionDialogs flow={compaction} />
    </FileDropZone>
  );
}
