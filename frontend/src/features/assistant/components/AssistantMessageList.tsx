// SPDX-License-Identifier: Apache-2.0
/**
 * 对话消息列表、流式回复和加载状态展示。
 *
 * 单条消息气泡（含右键菜单与消息级操作）在 `AssistantMessageBubble.tsx`（#26 拆出，
 * 让这个文件回到 500 行预算内）；这里只负责容器职责：历史消息循环、多选态、
 * 压缩边界、乐观气泡、流式占位与空态 / 骨架屏。
 */

import { UpOutlined } from "@ant-design/icons";
import { Alert, Button, Checkbox, Typography } from "antd";
import { Fragment } from "react";
import type { RefObject } from "react";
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
  StreamingStatus,
} from "./AssistantMessageContent";
import MessageProcess from "./MessageProcess";
import type { PendingAttachment } from "../assistantUtils";
import type { StarterPrompt } from "../assistantTypes";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";

interface Props {
  assistantLabel?: string;
  emptyVariant?: "page" | "floating";
  /** 页面 / 浮窗：空态的起步提问要按各自 surface 的视角草稿取（#23）。 */
  surface?: AssistantSurface;
  detail: AssistantConversationDetail | null;
  showLoading: boolean;
  activeStream: boolean;
  sending: boolean;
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
  /** 会话消息总数（B5：消息被截断时如实显示全量数；0 = 未知，不显示）。 */
  messagesTotal?: number;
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
}

export default function AssistantMessageList({
  assistantLabel,
  emptyVariant = "page",
  surface = "page",
  detail,
  showLoading,
  activeStream,
  sending,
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
  messagesTotal = 0,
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
}: Props) {
  useLocale();
  // 页面总会传已翻译的显示名；缺省时按整页形态的「求职助手」兜底。
  const resolvedAssistantLabel = assistantLabel ?? t("responsive.assistant.label");
  const historyMessages = detail?.messages ?? [];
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

  return (
    <div
      className="assistant-messages"
      aria-live="polite"
      ref={messagesScrollRef}
      onScroll={onMessagesScroll}
    >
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
          {/* B5 按需加载：消息被截断时，顶部提供「加载更早」并如实展示总条数。 */}
          {(hasEarlier || messagesTotal > 0) && (
            <div className="assistant-messages-head">
              {hasEarlier && (
                <Button
                  size="small"
                  icon={<UpOutlined />}
                  loading={earlierLoading}
                  onClick={onLoadEarlier}
                >
                  {t("assistantUi.messageList.loadEarlier")}
                </Button>
              )}
              {messagesTotal > 0 && (
                <Typography.Text type="secondary">
                  {t("assistantUi.messageList.total", { count: messagesTotal })}
                </Typography.Text>
              )}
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
                assistantLabel={resolvedAssistantLabel}
                selected={selectedIds.has(item.id)}
                showRegenerate={item.id === lastAssistantId}
                regenerateDisabled={sending}
                onQuote={onQuote}
                onDeleteMessage={onDeleteMessage}
                onEditMessage={onEditMessage}
                onRegenerate={onRegenerate}
                onEnterSelecting={onEnterSelecting}
                onOpenReference={onOpenReference}
              />
            );
            // T25：摘要覆盖到的最后一条消息下方画边界（不是上方：边界之后的消息仍然在上下文里）。
            const content =
              compaction && anchorVisible && item.id === anchorId ? (
                <>
                  {bubble}
                  <CompactionBoundary conversationId={detail?.id ?? 0} compaction={compaction} />
                </>
              ) : (
                bubble
              );
            // 多选时不挂右键菜单：那套操作（引用、复制）此时都用不上，右键还要和勾选抢交互。
            if (selecting) {
              return (
                <label key={item.id} className="assistant-message-pick">
                  <Checkbox
                    checked={selectedIds.has(item.id)}
                    onChange={() => onToggleSelected(item)}
                    aria-label={
                      item.role === "user"
                        ? t("assistantUi.messageList.aria.selectOwn")
                        : t("assistantUi.messageList.aria.selectAssistant")
                    }
                  />
                  {content}
                </label>
              );
            }
            return <Fragment key={item.id}>{content}</Fragment>;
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
          <div className="assistant-message-head">
            <span className="assistant-message-author">{resolvedAssistantLabel}</span>
          </div>
          <div className="assistant-message-body">
            {/* 流式期间也走同一条过程块：标题显示「进行中 · N 个步骤」，
                进度文字由下方 StreamingStatus 承担（#13C 不再单独占一行）。 */}
            <MessageProcess
              calls={streamingTools}
              reasoning={streamingReasoning}
              reasoningActive
              active
            />
            <AssistantMessageContent
              content={streamingText || progressText || t("assistantUi.messageList.thinking")}
              sourceMap={streamingSourceMap}
            />
            <StreamingStatus
              message={
                streamingText
                  ? t("assistantUi.messageList.streaming")
                  : progressText || t("assistantUi.messageList.preparing")
              }
            />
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
