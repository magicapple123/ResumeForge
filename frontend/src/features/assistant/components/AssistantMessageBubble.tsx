// SPDX-License-Identifier: Apache-2.0
/**
 * 单条历史消息气泡（含右键菜单）。
 *
 * 从 `AssistantMessageList.tsx` 拆出（#26）：执行过程并入消息体后那个文件越过
 * 500 行预算。这里是自洽的"一条消息"单元——气泡渲染 + 消息级菜单 + 保存知识库弹窗，
 * 与列表容器（分页、压缩边界、多选、流式占位）互不依赖。
 *
 * 包一层 `memo` 的**性能理由**（原注释保留）：流式期间每个 delta 都会更新页面级
 * state（streamingText）并让整棵助手页重渲染；历史气泡的 props（message 对象引用 +
 * 两个稳定回调 + selected 布尔）在流式期间全部不变，memo 把它们整个挡在渲染之外——
 * 否则长对话下每次 delta 都要重渲染全部历史气泡（正文解析有内层 useMemo 兜着，但
 * 工具调用折叠面板、附件、右键菜单这些仍然整树重跑）。右键菜单一并收进 memo 边界：
 * `actionsFor` 每次渲染都是新数组，留在外面会连累 RowContextMenu 一起重渲染。
 */
import { Alert, Button, Tooltip, Typography } from "antd";
import { memo, useState } from "react";
import type { MouseEvent } from "react";
import type { AssistantMessage, AssistantReferenceKind, AssistantSource } from "../../../types";
import { formatDateTime } from "../../../utils/format";
import { RowContextMenu } from "../../../components/common/RowActions";
import MessageActionsMore from "./MessageActionsMore";
import MessageCollapse from "./MessageCollapse";
import MessageEditBox from "./MessageEditBox";
import MessageProcess from "./MessageProcess";
import MessagePlanCheck from "./MessagePlanCheck";
import MessageReferences from "./MessageReferences";
import MessageSkills from "./MessageSkills";
import MemoryReferenceNote from "./MemoryReferenceNote";
import MessageRoundStats from "./MessageRoundStats";
import { useMessageMenuItems } from "./useMessageMenuItems";
import { useSaveKnowledge } from "./useSaveKnowledge";
import ProposalResultNote from "./ProposalResultNote";
import MessageFileCards from "./MessageFileCards";
import {
  AssistantMessageContent,
  MessageAttachments,
  MessageSources,
} from "./AssistantMessageContent";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";

/**
 * 落在这些节点上，说明指针停在"文字之间的留白"里而不是某段可见内容上：
 * Markdown 容器自身（段落与段落之间的空档）、空行占位（`assistant-markdown-spacer`）。
 * 命中它们时右键不弹菜单——菜单是"对这条消息"的操作，不是"对这片空白"的操作。
 */
const BLANK_MESSAGE_TARGETS = ["assistant-message-content", "assistant-markdown-spacer"];

/**
 * 消息里自带原生右键语义的控件：就地编辑框（`Input.TextArea`）与 `contenteditable`。
 * 光标停在这些地方时右键，用户要的是系统那套「剪切/复制/粘贴」，行菜单必须让位——
 * 与 `selectionGuard` 对选区的处理同一个道理，只是判据从"选了字"换成"焦点在输入区"。
 */
const NATIVE_CONTEXT_TARGETS = "textarea, input, [contenteditable='true']";

/** 一条消息气泡的全部入参；纯展示 + 回调，不持有数据。 */ interface BubbleProps {
  item: AssistantMessage;
  selected: boolean;
  /**
   * 旧会话的来源兜底（#7）：历史版本把 `sources` 只写在用户消息上，助手消息自己没有。
   * 列表按顺序把"上一条用户消息带的那份"传进来，拿不到就是 undefined（不跨页猜）。
   */
  fallbackSources?: AssistantSource[];
  /** 只在最后一条助手回答上显示「重新生成」（#13A）。 */
  showRegenerate: boolean;
  /** 流式生成中：重新生成按钮 disabled，避免两条流同时写同一会话。 */
  regenerateDisabled: boolean;
  /** 流式生成中禁止删除（后端同样 409）；缺省沿用 ``regenerateDisabled``。 */
  deleteDisabled?: boolean;
  onQuote: (message: AssistantMessage) => void;
  onDeleteMessage: (message: AssistantMessage) => void;
  onEditMessage?: (message: AssistantMessage, text: string) => void;
  onRegenerate?: (message: AssistantMessage) => void;
  /** 右键菜单「批量选择」的动作：进入消息多选模式（页头按钮已收进这里，R8）。 */
  onEnterSelecting: () => void;
  /** 点击气泡里的岗位/简历引用片（F36）；缺省不可点。 */
  onOpenReference?: (kind: AssistantReferenceKind, id: number) => void;
}

const AssistantMessageBubble = memo(function AssistantMessageBubble({
  item,
  selected,
  fallbackSources,
  showRegenerate,
  regenerateDisabled,
  deleteDisabled = regenerateDisabled,
  onQuote,
  onDeleteMessage,
  onEditMessage,
  onRegenerate,
  onEnterSelecting,
  onOpenReference,
}: BubbleProps) {
  useLocale();
  const [editing, setEditing] = useState(false);
  // #29B：保存弹窗与「已存」链接挂在这条气泡上，菜单项只负责调 openModal。
  const knowledge = useSaveKnowledge(item);
  // 生成中禁止删除：除了「整个会话正在生成」（`deleteDisabled`），**这条消息自己**
  // 还是 pending 时同样不能删——重新打开页面时流可能已不在，`sending` 是 false，
  // 但那条消息仍在服务端生成中（后端同样会 409）。
  const deleteLocked = deleteDisabled || item.status === "pending";
  // #7 来源归属：来源讲的是"这条回答参考了哪些公开来源"，所以只挂在助手消息下面。
  // 助手自己没有时（旧会话）才用列表传进来的兜底；两边都有时以助手那份为准，不重复。
  const ownSources = item.context.sources ?? [];
  const sources = ownSources.length > 0 ? ownSources : (fallbackSources ?? []);
  // 搜索失败 / 断流：来源仍然列出来，但要标成「上次检索到的来源」，并放到错误提示下方。
  const failed =
    item.status === "error" || item.status === "interrupted" || item.status === "cancelled";
  // 每条消息的操作只在右键 / 窄档「⋯」里出现（F37）；菜单项一份实现，两处共用。
  const menuItems = useMessageMenuItems({
    message: item,
    showRegenerate: item.role === "assistant" && showRegenerate,
    regenerateDisabled,
    deleteDisabled: deleteLocked,
    onQuote,
    onDelete: onDeleteMessage,
    onEdit: onEditMessage && item.role === "user" ? () => setEditing(true) : undefined,
    editDisabled: regenerateDisabled,
    onRegenerate,
    onEnterSelecting,
    onSaveKnowledge:
      item.role === "assistant" && item.content.trim() ? knowledge.openModal : undefined,
  });

  // 末尾操作条只平铺这三项（复制 / 引用 / 重新生成），其余收进「⋯」：
  // 删除、批量选择这类低频/危险动作不该摆在每条回答下面（#23）。
  const footerKeys = ["copy", "quote", "regenerate"];
  const footerItems = menuItems.filter(
    (entry): entry is Extract<typeof entry, { onClick?: () => void }> =>
      (entry as { type?: string }).type !== "divider" &&
      footerKeys.includes(String(entry.key)) &&
      Boolean((entry as { onClick?: () => void }).onClick),
  );
  const moreItems = menuItems.filter((entry) => !footerKeys.includes(String(entry.key)));

  // T01-A：写操作终态的派生回写渲染成一行状态提示，不再是普通助手气泡——
  // 它不代表模型说话，只代表"那次写入最后怎么样了"。
  const proposalResult = item.context.proposal_result;
  if (item.kind === "proposal_result" && proposalResult) {
    return <ProposalResultNote result={proposalResult} conversationId={item.conversation_id} />;
  }

  /**
   * #10 命中区：菜单只从**可见内容**打开。
   *
   * 点在本条消息的骨架节点上（正文容器自身、Markdown 容器、空行占位）说明指针落在
   * 文字之间的留白里，不算命中内容——阻止事件冒泡到 RowContextMenu 的触发元素，
   * 菜单就不会开。文字、列表、表格、代码块、附件、引用片等真实内容照常冒泡。
   *
   * 空白判定只对助手消息生效：用户消息的命中区就是那颗气泡（气泡的内边距属于气泡本身）。
   * 输入区判定两种角色都生效，编辑框的原生菜单不被抢。
   */
  const handleContextMenu = (event: MouseEvent<HTMLDivElement>): void => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.closest(NATIVE_CONTEXT_TARGETS)) {
      event.stopPropagation();
      return;
    }
    if (item.role !== "assistant") return;
    if (target === event.currentTarget) {
      event.stopPropagation();
      return;
    }
    if (BLANK_MESSAGE_TARGETS.some((name) => target.classList.contains(name))) {
      event.stopPropagation();
    }
  };

  const bubbleBody = (
    <div className="assistant-message-body" onContextMenu={handleContextMenu}>
      {item.context.quoted ? (
        <div className="assistant-quoted-block">
          <span className="assistant-quoted-label">
            {item.context.quoted.role === "user"
              ? t("assistantComposer.quote.user")
              : t("assistantComposer.quote.assistant")}
          </span>
          <span className="assistant-quoted-text">{item.context.quoted.excerpt}</span>
        </div>
      ) : null}
      {/* F36：本轮引用的岗位/简历（快照标题，可点击跳到岗位/简历详情）。 */}
      {item.role === "user" ? (
        <MessageReferences refs={item.context} onOpenReference={onOpenReference} />
      ) : null}
      {/* #26 执行过程置顶：思考与工具调用合成一条时间线（整块可收、每步可展开），
              放在回答之前——先看它做了什么，再看结论。 */}
      {/* Q-40 计划先于过程：先看"打算怎么做"，再看"做了什么"。 */}
      {item.role === "assistant" ? (
        <MessagePlanCheck
          plan={item.context.plan}
          planSteps={item.context.plan_steps}
          check={item.context.self_check}
        />
      ) : null}
      {item.role === "assistant" ? (
        <MessageProcess
          calls={item.context.tool_calls ?? []}
          reasoning={item.context.reasoning}
          reasoningTruncated={item.context.reasoning_truncated}
          conversationId={item.conversation_id}
          messageId={item.id}
        />
      ) : null}
      {/* #13B 长回答折叠：只对助手消息生效，折叠不影响复制（复制取完整正文）。 */}
      {editing && onEditMessage ? (
        <MessageEditBox
          initialText={item.content}
          onSubmit={(text) => onEditMessage(item, text)}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <MessageCollapse enabled={item.role === "assistant"} content={item.content}>
          <AssistantMessageContent content={item.content} sourceMap={item.context.source_map} />
        </MessageCollapse>
      )}
      <MessageAttachments attachments={item.attachments} />
      {/* Q-30 第 6 项：本轮生成的文件卡（导出简历 / 写文本 / 写 PDF）。 */}
      {item.role === "assistant" ? (
        <MessageFileCards calls={item.context.tool_calls ?? []} />
      ) : null}
      {/* 正常回答：来源就在回答下方（用户气泡不再出现来源卡）。 */}
      {item.role === "assistant" && !failed ? <MessageSources sources={sources} /> : null}
      {/* T24 可追溯：这条**用户消息**发送时用了哪些技能（消息级，只记名字）。
            F36：与「本轮引用」同款 chip；前缀写「使用」——技能只作用于这一条消息。 */}
      {item.role === "user" ? <MessageSkills skills={item.context.skills ?? []} /> : null}
      {/* T23：这一轮注入过哪些记忆（一行小字，可展开快照）。 */}
      {item.role === "assistant" ? <MemoryReferenceNote memories={item.context.memories} /> : null}
      {(() => {
        if (
          item.status !== "error" &&
          item.status !== "interrupted" &&
          item.status !== "cancelled"
        ) {
          return null;
        }
        if (item.status === "error" && !item.error) return null;
        const retryAction = (item.context.tool_calls ?? []).some((call) => call.changed) ? (
          <Typography.Text type="secondary">
            {t("assistantUi.messageList.retryWriteBlocked")}
          </Typography.Text>
        ) : onRegenerate ? (
          <Button size="small" disabled={regenerateDisabled} onClick={() => onRegenerate(item)}>
            {t("assistantUi.messageList.retry")}
          </Button>
        ) : undefined;
        if (item.status === "interrupted") {
          return (
            <Alert
              type="warning"
              title={t("assistantUi.messageList.interrupted")}
              action={retryAction}
            />
          );
        }
        if (item.status === "cancelled") {
          return (
            <Alert
              type="info"
              title={item.error || t("assistantUi.messageList.cancelled")}
              action={retryAction}
            />
          );
        }
        return <Alert type="error" title={item.error} action={retryAction} />;
      })()}
      {/* #7 失败态：这一轮没跑完，但检索确实发生过——来源放在错误提示**下方**，
              并标明它是「上次检索到的来源」，不要读成这轮失败结论的出处。 */}
      {item.role === "assistant" && failed ? <MessageSources sources={sources} stale /> : null}
      {/* #29B 保存结果：一行「已存：标题」链接，不是操作行。 */}
      {knowledge.savedLink}
    </div>
  );

  return (
    <article
      className={`assistant-message assistant-message--${item.role}${
        selected ? " assistant-message--selected" : ""
      }`}
    >
      {/*
        #10 菜单的触发元素就是这里的 `surface`：助手消息用 `width: fit-content`
        收窄到正文宽度，短回复右侧的留白、页脚空白、消息之间的间距因此在触发元素
        之外，右键不会弹菜单。用户消息的 `surface` 直接包着气泡，命中区即气泡。
      */}
      <RowContextMenu items={menuItems}>
        {item.role === "assistant" ? (
          <div className="assistant-message-surface">{bubbleBody}</div>
        ) : (
          bubbleBody
        )}
      </RowContextMenu>
      {/* 末尾信息条：左侧动作、右侧「本轮用量 + 时间」。 */}
      <div className="assistant-message-foot">
        {item.role === "assistant" ? (
          <div className="assistant-message-foot-actions">
            {footerItems.map((entry) => (
              <Tooltip key={entry.key} title={entry.label}>
                <Button
                  type="text"
                  size="small"
                  className="assistant-message-foot-btn"
                  aria-label={entry.label}
                  icon={entry.icon}
                  disabled={entry.disabled}
                  onClick={entry.onClick}
                />
              </Tooltip>
            ))}
            <MessageActionsMore items={moreItems} />
          </div>
        ) : (
          <span />
        )}
        <div className="assistant-message-foot-meta">
          {item.role === "assistant" ? (
            <MessageRoundStats
              durationMs={item.context.duration_ms}
              toolCallsCount={item.context.tool_calls_count}
            />
          ) : null}
          <time className="assistant-message-time" dateTime={item.created_at}>
            {formatDateTime(item.created_at)}
          </time>
        </div>
      </div>
      {knowledge.modal}
    </article>
  );
});

export default AssistantMessageBubble;
