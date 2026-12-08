// SPDX-License-Identifier: Apache-2.0
/**
 * 对话消息列表、流式回复和加载状态展示。
 *
 * 单条消息气泡（含右键菜单与消息级操作）在 `AssistantMessageBubble.tsx`（#26 拆出，
 * 让这个文件回到 500 行预算内）；这里只负责容器职责：历史消息循环、多选态、
 * 压缩边界、乐观气泡、流式占位与空态 / 骨架屏。
 */

import { UpOutlined } from "@ant-design/icons";
import { Alert, Button, Checkbox } from "antd";
import { useMemo } from "react";
import type { MouseEvent, ReactNode, RefObject } from "react";
import type {
  AssistantConversationDetail,
  AssistantMessage,
  AssistantMessageReferences,
  AssistantMessageSkill,
  AssistantReferenceKind,
  AssistantSource,
  AssistantSourceNumber,
  AssistantSurface,
  AssistantToolCall,
} from "../../../types";
import { formatDateTime } from "../../../utils/format";
import PageSkeleton from "../../../components/common/PageSkeleton";
import AssistantEmptyState from "./AssistantEmptyState";
import CompactionBoundary from "./CompactionBoundary";
import LegacySkillsNotice from "./LegacySkillsNotice";
import AssistantMessageBubble from "./AssistantMessageBubble";
import MessageReferences from "./MessageReferences";
import MessageSkills from "./MessageSkills";
import {
  AssistantMessageContent,
  MessageAttachments,
  MessageSources,
} from "./AssistantMessageContent";
import MessageProcess from "./MessageProcess";
import ReplyProgress from "./ReplyProgress";
import type { ReplyPhase } from "./ReplyProgress";
import SearchBudgetPausedCard from "./SearchBudgetPausedCard";
import type { PendingAttachment } from "../assistantUtils";
import type { StarterPrompt } from "../assistantTypes";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";

/**
 * #03 回复阶段：可见正文 > 工具步骤 > 思考内容 > 等待。
 *
 * 正文一旦出现就由末尾光标承担进行态（过程入口同时转为中性）；有工具步骤时过程块
 * 本身就是唯一状态；只有思考内容时由思考块承担；都还没有才是「正在准备回答」。
 * 阶段与可见提示的对应关系见 `ReplyProgress`。
 */
function resolveReplyPhase({
  streamingText,
  streamingReasoning,
  toolCount,
}: {
  streamingText: string;
  streamingReasoning: string;
  toolCount: number;
}): ReplyPhase {
  if (streamingText.trim().length > 0) return "streaming";
  if (toolCount > 0) return "steps";
  if (streamingReasoning.trim().length > 0) return "reasoning";
  return "waiting";
}

interface Props {
  emptyVariant?: "page" | "floating";
  /** 页面 / 浮窗：空态的起步提问要按各自 surface 的视角草稿取（#23）。 */
  surface?: AssistantSurface;
  detail: AssistantConversationDetail | null;
  showLoading: boolean;
  activeStream: boolean;
  sending: boolean;
  /** 当前正在流式生成/重连的助手消息 id（防止刷新重连期间重复渲染占位的 pending 气泡）。 */
  activeMessageId?: number | null;
  pendingUserText: string;
  /** 正在发送的那条消息的发出时刻（服务端时间戳还没有）。 */
  pendingSentAt: string;
  pendingUserAttachments: PendingAttachment[];
  /** 正在发送的那条用户消息引用了哪个岗位/简历（发送后输入区已清空，靠这份快照显示）。 */
  pendingUserRefs?: AssistantMessageReferences | null;
  /** 正在发送的那条用户消息勾选了哪些技能（T24，发送后输入区已清空）。 */
  pendingUserSkills?: AssistantMessageSkill[];
  streamingText: string;
  /** 正在流式产出的思考内容（开启思考强度时才有）。 */
  streamingReasoning: string;
  streamingSources: AssistantSource[];
  streamingSourceMap: AssistantSourceNumber[];
  streamingTools: AssistantToolCall[];
  progressText: string;
  streamError: string;
  messageEndRef: RefObject<HTMLDivElement | null>;
  /** 还有更早的消息未加载（B5 按需加载）：列表顶部出「加载更早」。 */
  hasEarlier?: boolean;
  /** 「加载更早」请求进行中（按钮转圈，防连点）。 */
  earlierLoading?: boolean;
  onLoadEarlier?: () => void;
  enabledSkillCount: number;
  skillsLoaded: boolean;
  onChoosePrompt: (prompt: StarterPrompt) => void;
  onManageSkills: () => void;
  /** 引用某条历史消息追问（右键菜单）。 */
  onQuote: (message: AssistantMessage) => void;
  onDeleteMessage: (message: AssistantMessage) => void;
  /** #30：用户消息就地编辑，确认后删除该条及之后的消息并重跑。 */
  onEditMessage?: (message: AssistantMessage, text: string) => void;
  /** #13A 重新生成最后一条回答（生成期间按钮 disabled）。 */
  onRegenerate?: (message: AssistantMessage) => void;
  /** 右键菜单「批量选择」的动作：进入消息多选模式（页头按钮已收进这里，R8）。 */
  onEnterSelecting: () => void;
  /** 多选模式：勾选多条后一次删掉。 */
  selecting: boolean;
  selectedIds: ReadonlySet<number>;
  onToggleSelected: (message: AssistantMessage) => void;
  /** 滚动容器（.assistant-messages）ref：页面侧实现 stick-to-bottom（问题 A）用。 */
  messagesScrollRef?: RefObject<HTMLDivElement | null>;
  /** 用户滚动容器时回调：页面侧据此判断是否吸底。 */
  onMessagesScroll?: () => void;
  /** 点击气泡里的岗位/简历引用片（F36）；缺省不可点。 */
  onOpenReference?: (kind: AssistantReferenceKind, id: number) => void;
  /** 邮件深链的提示/权限引导卡：渲染在对话流顶部，不阻塞消息。 */
  mailNotice?: ReactNode;
}

export default function AssistantMessageList({
  emptyVariant = "page",
  surface = "page",
  detail,
  showLoading,
  activeStream,
  sending,
  activeMessageId = null,
  pendingUserText,
  pendingSentAt,
  pendingUserAttachments,
  pendingUserRefs = null,
  pendingUserSkills = [],
  streamingText,
  streamingReasoning,
  streamingSources,
  streamingSourceMap,
  streamingTools,
  progressText,
  streamError,
  messageEndRef,
  hasEarlier = false,
  earlierLoading = false,
  onLoadEarlier,
  enabledSkillCount,
  skillsLoaded,
  onChoosePrompt,
  onManageSkills,
  onQuote,
  onDeleteMessage,
  onEditMessage,
  onRegenerate,
  onEnterSelecting,
  selecting,
  selectedIds,
  onToggleSelected,
  messagesScrollRef,
  onMessagesScroll,
  onOpenReference,
  mailNotice,
}: Props) {
  useLocale();
  const rawHistoryMessages = detail?.messages ?? [];
  const historyMessages =
    activeStream && sending && activeMessageId !== null
      ? rawHistoryMessages.filter(
          (item) =>
            !(
              item.role === "assistant" &&
              item.status === "pending" &&
              item.id === activeMessageId
            ),
        )
      : rawHistoryMessages;
  // #13A：「重新生成」只对**最后一条**助手回答出现——历史回答重跑会打乱后面的上下文。
  const lastAssistantId =
    [...historyMessages]
      .reverse()
      .find((message) => message.role === "assistant" && message.kind !== "proposal_result")?.id ??
    null;
  // T25：压缩边界插在摘要覆盖到的最后一条消息下方；分页把它挤出已加载范围时退化到顶部。
  const compaction = detail?.compaction ?? null;
  const anchorId = compaction?.covered_until_message_id ?? null;
  const anchorVisible = anchorId !== null && historyMessages.some((item) => item.id === anchorId);

  /**
   * #7 旧会话兜底：历史版本把 `sources` 只写在用户消息的 context 上，助手消息没有。
   * 按顺序记住「最近一条用户消息的来源」，交给紧随其后的助手消息；交过一次就清空，
   * 不让上一轮的检索结果漏给下一轮回答。分页之外的更早消息不猜——拿不到就不显示。
   */
  const legacySources = useMemo(() => {
    const byAssistantId = new Map<number, AssistantSource[]>();
    let pendingUserSources: AssistantSource[] = [];
    for (const message of historyMessages) {
      if (message.role === "user") {
        pendingUserSources = message.context.sources ?? [];
        continue;
      }
      if ((message.context.sources ?? []).length > 0) {
        // 助手自己有来源：以它为准（两边都有时不重复显示）。
        pendingUserSources = [];
        continue;
      }
      if (pendingUserSources.length > 0) byAssistantId.set(message.id, pendingUserSources);
      pendingUserSources = [];
    }
    return byAssistantId;
  }, [historyMessages]);

  /**
   * #11 多选：整行可点，但消息内部的交互元素要放行——点「复制」、展开「思考过程」、
   * 用户消息的编辑框、勾选框本身都不能顺带把这条勾上（否则一次点击两个动作）。
   * 勾选框自己的 `onChange` 已经处理了勾选，这里必须把整条 label 链都排除掉。
   */
  const handleSlotClick =
    (item: AssistantMessage) =>
    (event: MouseEvent<HTMLDivElement>): void => {
      const target = event.target as HTMLElement;
      if (
        target.closest(
          "a, button, input, textarea, [role='button'], .ant-checkbox, .ant-checkbox-wrapper",
        )
      ) {
        return;
      }
      onToggleSelected(item);
    };

  /**
   * #03 回复阶段：一个阶段只留一处可见进行提示（映射与读屏播报见 `ReplyProgress`）。
   * 优先级：可见正文 > 工具步骤 > 思考内容 > 正在准备。
   */
  const replyPhase = resolveReplyPhase({
    streamingText,
    streamingReasoning,
    toolCount: streamingTools.length,
  });
  const hasReplyText = replyPhase === "streaming";
  // 步骤 / 思考阶段由过程块自身承担状态；正文开始输出后转中性「处理过程」。
  const processRunning = replyPhase === "steps" || replyPhase === "reasoning";
  const processNeutral = replyPhase === "streaming";

  return (
    <div
      className="assistant-messages"
      aria-live="polite"
      ref={messagesScrollRef}
      onScroll={onMessagesScroll}
    >
      {mailNotice}
      {/* T24：旧会话的技能关联已不生效；给一次可关闭的说明（按会话记 localStorage）。 */}
      {detail && (detail.legacy_skills?.length ?? 0) > 0 ? (
        <LegacySkillsNotice
          key={detail.id}
          conversationId={detail.id}
          skills={detail.legacy_skills ?? []}
        />
      ) : null}
      {showLoading ? (
        <PageSkeleton rows={6} card={false} />
      ) : historyMessages.length === 0 && !(sending && activeStream) ? (
        <AssistantEmptyState
          variant={emptyVariant}
          surface={surface}
          onChoosePrompt={onChoosePrompt}
          enabledSkillCount={enabledSkillCount}
          skillsLoaded={skillsLoaded}
          onManageSkills={onManageSkills}
        />
      ) : (
        <>
          {hasEarlier && (
            <div className="assistant-messages-head">
              <Button
                size="small"
                icon={<UpOutlined />}
                loading={earlierLoading}
                onClick={onLoadEarlier}
              >
                {t("assistantUi.messageList.loadEarlier")}
              </Button>
            </div>
          )}
          {/* T25：锚点不在已加载范围（分页截断）时退化到列表顶部，说明更早的轮次已压缩。 */}
          {compaction && !anchorVisible ? (
            <CompactionBoundary conversationId={detail?.id ?? 0} compaction={compaction} degraded />
          ) : null}
          {historyMessages.map((item) => {
            const bubble = (
              <AssistantMessageBubble
                item={item}
                selected={selectedIds.has(item.id)}
                fallbackSources={legacySources.get(item.id)}
                showRegenerate={item.id === lastAssistantId}
                regenerateDisabled={sending}
                deleteDisabled={sending}
                onQuote={onQuote}
                onDeleteMessage={onDeleteMessage}
                onEditMessage={onEditMessage}
                onRegenerate={onRegenerate}
                onEnterSelecting={onEnterSelecting}
                onOpenReference={onOpenReference}
              />
            );
            // 搜索额度用完的暂停卡片挂在这条回答下方：状态来自消息 context，
            // 刷新后仍在，必须整块（气泡 + 卡片）一起被压缩边界/多选包裹。
            const pauseCard =
              item.role === "assistant" && item.context.search_budget?.paused ? (
                <SearchBudgetPausedCard
                  budget={item.context.search_budget}
                  conversationId={item.conversation_id}
                  messageId={item.id}
                  surface={surface}
                  disabled={sending}
                />
              ) : null;
            const bubbleWithPause = pauseCard ? (
              <>
                {bubble}
                {pauseCard}
              </>
            ) : (
              bubble
            );
            // T25：摘要覆盖到的最后一条消息下方画边界（不是上方：边界之后的消息仍然在上下文里）。
            const content =
              compaction && anchorVisible && item.id === anchorId ? (
                <>
                  {bubbleWithPause}
                  <CompactionBoundary conversationId={detail?.id ?? 0} compaction={compaction} />
                </>
              ) : (
                bubbleWithPause
              );
            // #11 多选：包装元素**恒定为同一个 div**，多选态只在里面追加一个勾选框，
            // 不再在 `<Fragment>` 与 `<label>` 之间切换——元素类型一变，React 会重建整张
            // 列表的 DOM，滚动容器被夹回顶部、折叠/展开态也全丢（"点批量选择就跳顶"）。
            // 也不用 `<label>` 包普通态：用户消息编辑态里有 textarea，点哪儿都会被转发成聚焦。
            return (
              <div
                key={item.id}
                className={`assistant-message-slot${selecting ? " assistant-message-pick" : ""}`}
                onClick={selecting ? handleSlotClick(item) : undefined}
              >
                {selecting ? (
                  <Checkbox
                    checked={selectedIds.has(item.id)}
                    onChange={() => onToggleSelected(item)}
                    aria-label={
                      item.role === "user"
                        ? t("assistantUi.messageList.aria.selectOwn")
                        : t("assistantUi.messageList.aria.selectAssistant")
                    }
                  />
                ) : null}
                {content}
              </div>
            );
          })}
        </>
      )}
      {activeStream && (pendingUserText || pendingUserAttachments.length > 0) && (
        <article className="assistant-message assistant-message--user">
          <div className="assistant-message-body">
            {/* F36 乐观气泡：发送后输入区已清空，引用的岗位/简历靠发送瞬间的快照显示。 */}
            <MessageReferences refs={pendingUserRefs ?? {}} onOpenReference={onOpenReference} />
            <MessageSkills skills={pendingUserSkills} />
            <AssistantMessageContent content={pendingUserText} />
            <MessageAttachments attachments={pendingUserAttachments} />
          </div>
          <div className="assistant-message-foot">
            <span />
            <div className="assistant-message-foot-meta">
              <time className="assistant-message-time" dateTime={pendingSentAt}>
                {formatDateTime(pendingSentAt)}
              </time>
            </div>
          </div>
        </article>
      )}
      {activeStream && sending && (
        <article className="assistant-message assistant-message--assistant">
          <div className="assistant-message-body">
            {/* #03 过程块与下方 ReplyProgress 分工：有工具步骤时过程入口就是唯一状态，
                正文开始输出后过程入口转为中性「处理过程」，进行态交给正文末尾的光标。 */}
            <MessageProcess
              calls={streamingTools}
              reasoning={streamingReasoning}
              reasoningActive={replyPhase === "reasoning"}
              active={processRunning}
              neutral={processNeutral}
            />
            {hasReplyText && (
              <AssistantMessageContent content={streamingText} sourceMap={streamingSourceMap} />
            )}
            {/* 每个阶段只有一处可见进行提示；失败时不留进行态（错误独立提示）。 */}
            {streamError ? null : (
              <ReplyProgress phase={replyPhase} stepCount={streamingTools.length} />
            )}
            {/* 真实业务提示（来源异常、搜索额度）独立展示，不并入上面那条进行态。 */}
            {progressText ? <p className="assistant-reply-notice">{progressText}</p> : null}
            <MessageSources sources={streamingSources} />
          </div>
          <div className="assistant-message-foot">
            <span />
            <div className="assistant-message-foot-meta">
              <time className="assistant-message-time" dateTime={pendingSentAt}>
                {formatDateTime(pendingSentAt)}
              </time>
            </div>
          </div>
        </article>
      )}
      {activeStream && streamError && <Alert type="error" showIcon title={streamError} />}
      <div ref={messageEndRef} />
    </div>
  );
}
