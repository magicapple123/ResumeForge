// SPDX-License-Identifier: Apache-2.0
/** AI 求职助手：流式对话、历史记录、按对话启用的技能、附件与项目上下文联动。 */
import { ArrowDownOutlined } from "@ant-design/icons";
import { App } from "antd";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import AssistantBreadthPanel from "../features/assistant/AssistantBreadthPanel";
import AssistantComposer from "../features/assistant/components/AssistantComposer";
import AssistantContinueBar from "../features/assistant/components/AssistantContinueBar";
import AssistantGroupDialog from "../features/assistant/components/AssistantGroupDialog";
import AssistantMessageList from "../features/assistant/components/AssistantMessageList";
import AssistantWorkspaceHeader from "../features/assistant/components/AssistantWorkspaceHeader";
import { t } from "../i18n";
import { useLocale } from "../i18n/i18nContext";
import { readStoredReasoningEffort } from "../features/assistant/readStoredReasoningEffort";
import { readStoredWebSearch, writeStoredWebSearch } from "../features/assistant/webSearchPref";
import type { StarterPrompt } from "../features/assistant/assistantTypes";
import { positiveId } from "../features/assistant/assistantUtils";
import { useAssistantAttachments } from "../features/assistant/hooks/useAssistantAttachments";
import { useAssistantAutoScroll } from "../features/assistant/hooks/useAssistantAutoScroll";
import { useAssistantContextUsage } from "../features/assistant/hooks/useAssistantContextUsage";
import { useAssistantConversations } from "../features/assistant/hooks/useAssistantConversations";
import { useDraftMemoryOff } from "../features/assistant/memory/memoryDraft";
import {
  useAssistantMessageActions,
  useAssistantQuote,
} from "../features/assistant/hooks/useAssistantMessageActions";
import { useAssistantMessageEditing } from "../features/assistant/hooks/useAssistantMessageEditing";
import { useAssistantQueuedSend } from "../features/assistant/hooks/useAssistantQueuedSend";
import { useAssistantMessageSelection } from "../features/assistant/hooks/useAssistantMessageSelection";
import {
  useAssistantSidebarActions,
  type GroupEditorMode,
} from "../features/assistant/hooks/useAssistantSidebarActions";
import { useConversationSkills } from "../features/assistant/hooks/useConversationSkills";
import { useAssistantStream } from "../features/assistant/hooks/useAssistantStream";
import { useAssistantContextSelection } from "../features/assistant/hooks/useAssistantContextSelection";
import { useAssistantHistoryDrawer } from "../features/assistant/hooks/useAssistantHistoryDrawer";
import { useAssistantUrlBootstrap } from "../features/assistant/hooks/useAssistantUrlBootstrap";
import { useRestoreStreamingConversation } from "../features/assistant/hooks/useRestoreStreamingConversation";
import { useAssistantDisplayStream } from "../features/assistant/hooks/useThrottledStreamingText";
import AssistantSidebarSlot from "./AssistantSidebarSlot";
import type { AssistantPageProps } from "./assistantPageTypes";
import type { AssistantConversationBrief, AssistantSurface, ReasoningEffort } from "../types";

export {
  AssistantMessageContent,
  MessageReasoning,
  MessageSources,
  StreamingStatus,
} from "../features/assistant/components/AssistantMessageContent";

/** 本模块消费的深链参数（登记在 `utils/deepLinks.ts`，守卫双向比对）。 */
export const DEEP_LINK_PARAMS: readonly string[] = ["surface", "ask", "conversation", "new"];

export default function AssistantPage({
  autoFocusComposer = false,
  compact = false,
  surface: surfaceProp,
}: AssistantPageProps = {}) {
  useLocale();
  const { message, modal } = App.useApp();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const surface: AssistantSurface =
    surfaceProp ?? (searchParams.get("surface") === "floating" ? "floating" : "page");
  // L-13：草稿态先选「临时对话」时，会话还不存在，页头胶囊与懒创建上送都读这份 store。
  const draftMemoryOff = useDraftMemoryOff(surface);
  // 从工作台等页面跳转过来时可用 ?ask=... 预填提问（例如「帮我把版式调松一点」）。
  // 只预填、**不自动发送**：用户能改完再点发送，避免一个链接就替用户发起一次模型调用。
  const [content, setContent] = useState(() => (searchParams.get("ask") ?? "").slice(0, 4000));
  // F36：岗位/简历关联的状态、发送后清空、切会话清空与引用片跳转都由这个 hook 统一持有。
  const { jobIds, resumeRefs, setJobIds, setResumeRefs, clearContextRefs, openReference } =
    useAssistantContextSelection(searchParams);
  // 允许联网：惰性读上次的选择（首帧就是对的，不会先闪一下"关"再变"开"）。
  const [webSearch, setWebSearch] = useState(readStoredWebSearch);
  const [reasoningEffort, setReasoningEffort] =
    useState<ReasoningEffort>(readStoredReasoningEffort);
  const [groupTarget, setGroupTarget] = useState<AssistantConversationBrief | null>(null);
  const [groupValue, setGroupValue] = useState("");
  const [groupMode, setGroupMode] = useState<GroupEditorMode>("move");
  const [groupFrom, setGroupFrom] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const mountedRef = useRef(true);
  const messageEndRef = useRef<HTMLDivElement>(null);
  const requestedConversationId = positiveId(searchParams.get("conversation"));
  // ?new=1：从简历详情等入口进来时默认新开一个空对话，而不是续接/恢复上次会话。
  const startNew = searchParams.get("new") === "1";
  const conversationsState = useAssistantConversations({ message, startNew, surface });
  const {
    startDraft,
    activeId,
    activeIdRef,
    detail,
    detailLoading,
    conversations,
    conversationsLoading,
    conversationsError,
    reloadConversations,
    loadDetail,
    loadEarlier,
    earlierLoading,
    selectConversation,
    createConversation,
    ensureWelcomeConversation,
  } = conversationsState;
  // T24：技能改为消息级——勾选只是本机"待发送"状态，发送后清空（不再 PUT 到会话）。
  const {
    catalog: skillCatalog,
    selectedSkills,
    selectedSkillIds,
    budget: skillBudget,
    loaded: skillsLoaded,
    togglingSkillId,
    toggleSkill,
    clearSkills,
    reload: reloadSkills,
  } = useConversationSkills(activeId);
  const openSkillWorkbench = () => navigate("/skills");
  const attachmentsState = useAssistantAttachments({ mountedRef });
  const {
    attachments,
    attachmentsRef,
    attachmentReads,
    attachmentReadsRef,
    clearAttachments,
    removeAttachment,
    addAttachment,
  } = attachmentsState;
  // 引用追问：右键消息「引用这条继续问」后出现，只对下一次提问有效。
  const { quoted, clearQuote, quoteMessage } = useAssistantQuote({ message });

  const { selecting, setSelecting, selectedIds, toggleSelected, removeSelected, exitSelecting } =
    useAssistantMessageSelection({ activeId, loadDetail, message, surface });

  const messageCount = detail?.messages.length ?? 0;
  // T01：任务统一在首页「任务」卡展示，这里不拉列表也不轮询；activeId 仍用于会话详情 / 流式恢复。

  const stream = useAssistantStream({
    activeIdRef,
    reloadConversations,
    loadDetail,
    createConversation,
    clearAttachments,
    attachmentReadsRef,
    attachmentsRef,
    quotedMessageId: quoted?.id ?? null,
    clearQuote,
    jobIds,
    resumeRefs,
    clearContextRefs,
    webSearch,
    reasoningEffort,
    surface,
    skillIds: selectedSkillIds,
    skillRefs: selectedSkills,
    clearSkills,
  });
  const {
    sending,
    sendingConversationId,
    pendingUserText,
    pendingSentAt,
    pendingUserAttachments,
    pendingUserRefs,
    pendingUserSkills,
    streamingText,
    streamingReasoning,
    streamingSources,
    streamingSourceMap,
    streamingTools,
    progressText,
    streamError,
    roundLimitRounds,
    send,
    stop,
    regenerate,
  } = stream;
  const { displayText, displayReasoning } = useAssistantDisplayStream(stream);
  const historyMessages = detail?.messages ?? [];
  // #30：编辑用户消息 = 删除该条及之后的消息再重跑；确认后走批量删除 + 原发送链路。
  const editMessage = useAssistantMessageEditing({
    conversationId: activeId,
    messages: historyMessages,
    surface,
    send,
    confirm: (options) => modal.confirm(options),
    notifyError: (text) => message.error(text),
  });
  // #30：生成中 Enter 排队（最多 3 条）与「打断并发送」；队列跨路由存活。
  const queuedSend = useAssistantQueuedSend({
    conversationId: activeId,
    sending,
    content,
    attachmentsCount: attachments.length,
    send,
    stop,
    clearContent: () => setContent(""),
    notify: (text) => message.warning(text),
  });
  // 上下文用量（需求 #6）：流式事件优先，切会话时补一次 GET（失败静默）。
  const editQueued = useCallback(
    (id: number) => {
      const text = queuedSend.take(id);
      if (text !== null) setContent(text);
    },
    [queuedSend],
  );
  const {
    contextUsage,
    applyWindowTokens,
    reload: reloadContextUsage,
  } = useAssistantContextUsage(activeId);
  const { removeMessage, enterMessageSelecting } = useAssistantMessageActions({
    activeId,
    loadDetail,
    message,
    surface,
    messageCount,
    sending,
    setSelecting,
  });
  // #13A 重新生成：只对最后一条助手回答可用（消息列表侧只在那条上渲染按钮）。
  const handleRegenerate = useCallback(
    (target: { id: number }) => {
      if (activeId === null) return;
      void regenerate(activeId, target.id);
    },
    [activeId, regenerate],
  );
  // F36 引用片跳转：消息气泡是 memo 的，这个回调必须稳定，否则流式期间每个 delta
  // 都会重渲染全部历史气泡。岗位/简历详情页都用查询参数定位（与深链一致）。
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      // 问题 B：卸载**不再**中止流式回答。流式会话状态在全局 store
      // （assistantStreamStore）中跨路由存活，离场期间回复继续、结束后由 store
      // 完成数据刷新；abort 只来自用户手动停止（输入框的停止按钮）。
    };
  }, []);

  // 流式会话全局化（问题 B）：回到 /assistant 时恢复"发送中"的完整视图，
  // 整域下沉到 useRestoreStreamingConversation（挂载时一次性尝试，深链/?new=1 优先）。
  useRestoreStreamingConversation({
    sending,
    sendingConversationId,
    activeId,
    requestedConversationId,
    startNew,
    selectConversation,
  });

  // 思考强度：切一次记一次，下次打开助手页沿用上次的选择。
  useEffect(() => {
    window.localStorage.setItem("resumeforge.assistant.reasoning_effort", reasoningEffort);
  }, [reasoningEffort]);

  // 允许联网：与思考强度并排记一次。走 webSearchPref 而不是直接写 localStorage，
  // 是为了在存储被禁用时不抛（那会让整页白屏）。
  useEffect(() => {
    writeStoredWebSearch(webSearch);
  }, [webSearch]);

  // 深链 / ?new=1 / 欢迎草稿三段引导 effect：整域下沉到 useAssistantUrlBootstrap。
  useAssistantUrlBootstrap({
    requestedConversationId,
    startNew,
    conversations,
    conversationsLoading,
    conversationsError,
    message,
    selectConversation,
    startDraft,
    ensureWelcomeConversation,
  });

  const isActiveStream = activeId !== null && activeId === sendingConversationId;
  const hasActiveDetail = detail?.id === activeId;
  // "还没有会话"和"会话还在加载"在详情为空时长得一样，但只有后者该显示骨架屏。分不清的话
  // 空态会先画出来、被骨架屏顶掉、再画回来（实测每次进入都闪一下）。
  // "草稿"（activeId 为 null）不是"正在加载"：这时候该直接显示空态与输入框，
  // 而不是骨架屏——用户点进来就是要马上开始写。
  const awaitingConversation =
    activeId !== null && (detail === null || (detailLoading && !hasActiveDetail));
  const chooseStarterPrompt = (prompt: StarterPrompt) => {
    // 正文也是语言包 key（#23）：按当前界面语言取，英文界面就发英文开场白。
    setContent(t(prompt.promptKey));
    if (prompt.enableWebSearch) setWebSearch(true);
  };

  const sidebarActions = useAssistantSidebarActions({
    conversations: conversationsState,
    groupTarget,
    groupValue,
    groupMode,
    groupFrom,
    message,
    modal,
    reloadSkills,
    setGroupTarget,
    setGroupValue,
    setGroupMode,
    setGroupFrom,
    setHistoryOpen,
    toggleSkill,
    surface,
  });
  const { closeGroupEditor, confirmGroup, handleMemoryOffChange, handleToggleSkill } =
    sidebarActions;

  // ===== 滚动域（问题 A）：吸底跟随、定位到底部与「加载更早」跳过 =====
  // 整域下沉到 useAssistantAutoScroll；页面只消费回调与「回到底部」显隐。
  const {
    handleLoadEarlier,
    handleMessagesScroll,
    messagesScrollRef,
    scrollToBottom,
    showScrollBottom,
  } = useAssistantAutoScroll({
    messageEndRef,
    awaitingConversation,
    detailId: detail?.id,
    detailMessages: detail?.messages,
    historyCount: historyMessages.length,
    isActiveStream,
    sending,
    pendingUserText,
    progressText,
    streamError,
    streamingSources,
    streamingReasoning,
    streamingTools,
    streamingText,
    loadEarlier,
  });

  // 平板档把历史列表从横条改成抽屉；窄档 / 浮窗的形态见 hook 内注释。
  const {
    drawerVisible: historyDrawer,
    drawerOpen: historyDrawerOpen,
    setDrawerOpen: setHistoryDrawerOpen,
  } = useAssistantHistoryDrawer(compact, historyOpen, setHistoryOpen);

  return (
    <div className={`assistant-page${compact ? " assistant-page--floating" : ""}`}>
      <AssistantSidebarSlot
        compact={compact}
        surface={surface}
        historyOpen={historyOpen}
        onHistoryOpenChange={setHistoryOpen}
        drawerVisible={historyDrawer}
        drawerOpen={historyDrawerOpen}
        onDrawerOpenChange={setHistoryDrawerOpen}
        conversationsState={conversationsState}
        sidebarActions={sidebarActions}
        clearContextRefs={clearContextRefs}
      />
      <section className={`assistant-workspace${selecting ? " is-selecting" : ""}`}>
        <AssistantWorkspaceHeader
          compact={compact}
          // 平板档把历史收进抽屉时，页头那颗按钮改开抽屉（`aria-expanded` 也跟着走）。
          showHistoryButton={historyDrawer}
          historyOpen={historyDrawer ? historyDrawerOpen : historyOpen}
          onToggleHistory={() =>
            historyDrawer
              ? setHistoryDrawerOpen((current) => !current)
              : setHistoryOpen((current) => !current)
          }
          selecting={selecting}
          selectedIds={selectedIds}
          removeSelected={removeSelected}
          exitSelecting={exitSelecting}
          title={detail?.title || t("responsive.assistant.defaultTitle")}
          conversationId={activeId}
          surface={surface}
          memoryOff={activeId === null ? draftMemoryOff : (detail?.memory_off ?? false)}
          onResumeMemory={() => void handleMemoryOffChange(activeId, false)}
        />
        <AssistantBreadthPanel
          showDigest={!compact && historyMessages.length === 0 && !awaitingConversation}
          compact={compact}
        />
        <AssistantMessageList
          detail={detail}
          showLoading={awaitingConversation}
          activeStream={isActiveStream}
          sending={sending}
          pendingUserText={pendingUserText}
          pendingSentAt={pendingSentAt}
          pendingUserAttachments={pendingUserAttachments}
          pendingUserRefs={pendingUserRefs}
          pendingUserSkills={pendingUserSkills}
          streamingText={displayText}
          streamingReasoning={displayReasoning}
          streamingSources={streamingSources}
          streamingSourceMap={streamingSourceMap}
          streamingTools={streamingTools}
          progressText={progressText}
          streamError={streamError}
          messageEndRef={messageEndRef}
          hasEarlier={detail?.has_earlier ?? false}
          earlierLoading={earlierLoading}
          onLoadEarlier={() => void handleLoadEarlier()}
          messagesTotal={detail?.messages_total ?? 0}
          enabledSkillCount={selectedSkills.length}
          skillsLoaded={skillsLoaded}
          assistantLabel={
            compact ? t("responsive.assistant.shortLabel") : t("responsive.assistant.label")
          }
          emptyVariant={compact ? "floating" : "page"}
          surface={surface}
          onChoosePrompt={chooseStarterPrompt}
          onManageSkills={openSkillWorkbench}
          onQuote={quoteMessage}
          onDeleteMessage={removeMessage}
          onEditMessage={editMessage}
          onRegenerate={handleRegenerate}
          onEnterSelecting={enterMessageSelecting}
          selecting={selecting}
          selectedIds={selectedIds}
          onToggleSelected={toggleSelected}
          messagesScrollRef={messagesScrollRef}
          onMessagesScroll={handleMessagesScroll}
          onOpenReference={openReference}
        />
        {/* 问题 A：流式期间用户上翻退出吸底后出现的「回到底部」悬浮按钮。
            点击滚到底并恢复吸底跟随。z-index 用页面内局部浮层的个位数一档，
            不与悬浮球/浮窗（1000+）冲突。 */}
        {showScrollBottom && (
          <button
            type="button"
            className="assistant-scroll-bottom"
            aria-label={t("responsive.assistant.scrollBottom")}
            title={t("responsive.assistant.scrollBottom")}
            onClick={scrollToBottom}
          >
            <ArrowDownOutlined aria-hidden="true" />
          </button>
        )}
        {/* 撞到工具轮次上限时给「继续」：复用同一条发送链路，不新开端点（需求 #5）。 */}
        <AssistantContinueBar
          rounds={roundLimitRounds}
          disabled={sending}
          onContinue={() => void send(t("assistantLimits.continue.action"), () => setContent(""))}
        />
        <AssistantComposer
          compact={compact}
          // 投投浮窗打开时把焦点送进输入框（守卫先保证焦点不被弹窗陷阱抢走）。
          autoFocusOnMount={autoFocusComposer}
          conversationId={activeId}
          content={content}
          attachments={attachments}
          sending={sending}
          attachmentReads={attachmentReads}
          jobIds={jobIds}
          resumeRefs={resumeRefs}
          webSearch={webSearch}
          reasoningEffort={reasoningEffort}
          skillCatalog={skillCatalog}
          selectedSkills={selectedSkills}
          skillBudget={skillBudget}
          skillsLoaded={skillsLoaded}
          togglingSkillId={togglingSkillId}
          onContentChange={setContent}
          onJobIdsChange={setJobIds}
          onResumeRefsChange={setResumeRefs}
          onWebSearchChange={setWebSearch}
          onReasoningEffortChange={setReasoningEffort}
          onToggleSkill={(skill, enabled) => void handleToggleSkill(skill, enabled)}
          onManageSkills={openSkillWorkbench}
          onAddAttachment={(file) => void addAttachment(file)}
          onRemoveAttachment={removeAttachment}
          quoted={quoted}
          onClearQuote={clearQuote}
          contextUsage={contextUsage}
          onContextWindowSaved={applyWindowTokens}
          onContextChanged={reloadContextUsage}
          queued={queuedSend.queue}
          queuePaused={queuedSend.paused}
          onRemoveQueued={queuedSend.remove}
          onEditQueued={editQueued}
          onResumeQueue={queuedSend.resumeQueue}
          onSend={queuedSend.submit}
          onInterruptAndSend={queuedSend.interruptAndSend}
          onStop={queuedSend.stopKeepingQueue}
        />
      </section>
      <AssistantGroupDialog
        mode={groupMode}
        open={groupMode === "rename" || groupMode === "createEmpty" || groupTarget !== null}
        value={groupValue}
        onChange={setGroupValue}
        onClose={closeGroupEditor}
        onConfirm={() => void confirmGroup()}
      />
    </div>
  );
}
