// SPDX-License-Identifier: Apache-2.0
/** 会话列表的单行渲染（从 ConversationSidebar 拆出，压 500 行预算）。
 *
 * 只负责一行的外观与行内交互：标题/元信息、重命名输入框、批量选择勾选框、
 * 三点操作菜单。操作清单本身由父组件生成后传入（保持"一处逻辑一份实现"）。
 */
import {
  ClockCircleOutlined,
  EllipsisOutlined,
  FolderOutlined,
  MessageOutlined,
  MonitorOutlined,
  SaveOutlined,
} from "@ant-design/icons";
import { Button, Checkbox, Input, Popconfirm, Popover, Tooltip } from "antd";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { formatServerTime } from "../../../utils/serverTime";
import type { RowActionItem } from "../../../components/common/RowActions";
import { ListyItem } from "../../../components/common/ListyItem";
import type { AssistantConversationBrief } from "../../../types";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { relativeConversationTime } from "./conversationGroups";
import { useConversationStreaming } from "../hooks/useConversationStreaming";
import { clearConversationFinished, useFinishedConversations } from "../hooks/assistantStreamStore";

/** 标题跑马灯速度（px/s）。13px 中文约 4.9 字/秒，比原来的 ≈38px/s 快一档（#13）。 */
const MARQUEE_SPEED = 64;
/** 两份标题之间的间隔（px）。轨道宽 = 2 份标题 + 该间隔，一个完整周期 = 单份 + 该间隔。 */
const MARQUEE_GAP = 18;

interface ConversationSidebarRowProps {
  conversation: AssistantConversationBrief;
  activeId: number | null;
  /** 批量选择模式：行动作区换成勾选框。 */
  selecting: boolean;
  selected: boolean;
  onToggleSelected: () => void;
  /** 该行的完整操作清单（三点菜单与整行右键共用父组件那一份）。 */
  actions: RowActionItem[];
  /** 三点菜单是否展开。 */
  menuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
  editing: boolean;
  onFinishEditing: (title: string) => void;
  onCancelEditing: () => void;
  /** 行点击：选择模式下切换勾选，否则打开会话。 */
  onSelect: () => void;
  /** 置顶/最近区允许显示完成态蓝点；分组区不重复显示。 */
  allowDoneDot?: boolean;
  /** 任一行菜单（右键 / ⋯）打开时为 true：抑制悬停信息卡，避免两张浮层叠加（#14）。 */
  hoverCardSuppressed?: boolean;
}

export default function ConversationSidebarRow({
  conversation,
  activeId,
  selecting,
  selected,
  onToggleSelected,
  actions,
  menuOpen,
  onMenuOpenChange,
  editing,
  onFinishEditing,
  onCancelEditing,
  onSelect,
  allowDoneDot = false,
  hoverCardSuppressed = false,
}: ConversationSidebarRowProps) {
  // 本组件用模块级 t()：必须订阅语言变化。
  useLocale();
  const streaming = useConversationStreaming(conversation.id);
  const finishedIds = useFinishedConversations();
  const done = finishedIds.has(conversation.id);

  // #7 标题循环滚动：常态静止并右侧渐隐；只有悬停且标题真的溢出才启动。
  // 轨道在运行态按「两份标题 + 间隔」的自然宽度铺开（CSS 里解除 max-width），裁切交给
  // 外层视窗；这里量出**一个完整周期**（单份宽度 + 间隔）交给动画，位移按真实宽度走。
  // 时长按同一位移与 64px/s 计算；离开标题立即停下，避免静止时被动画裁掉开头几个字。
  const titleContainerRef = useRef<HTMLSpanElement | null>(null);
  const titleCopyRef = useRef<HTMLSpanElement | null>(null);
  const [overflowing, setOverflowing] = useState(false);
  const [marqueeRun, setMarqueeRun] = useState(false);
  const [marqueeDuration, setMarqueeDuration] = useState(8);
  // 一个完整周期的水平位移（单份标题宽 + 间隔）。CSS 动画端点用它，不用百分比：
  // 百分比是相对轨道自身宽度算的，轨道一旦被裁剪过，循环距离就跟着错。
  const [marqueeShift, setMarqueeShift] = useState(0);
  // 悬停信息卡受控：菜单打开时被全局抑制（#14）。
  const [infoOpen, setInfoOpen] = useState(false);
  const hoverCardBlocked = menuOpen || hoverCardSuppressed;
  useEffect(() => {
    // 菜单打开是外部状态：必须把卡的内部开合也置回 false，否则菜单关闭后它会“报复性”弹回来。
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 与外部浮层状态同步，不是派生渲染
    if (hoverCardBlocked) setInfoOpen(false);
  }, [hoverCardBlocked]);

  useEffect(() => {
    const container = titleContainerRef.current;
    const copy = titleCopyRef.current;
    if (!container || !copy) return;
    const measure = () => {
      // 单份标题的自然宽度：轨道宽度 = 2 份 + 间隔，周期 = 1 份 + 间隔。
      const copyWidth = copy.offsetWidth;
      const overflow = copyWidth > container.clientWidth;
      setOverflowing(overflow);
      if (overflow) {
        setMarqueeShift(copyWidth + MARQUEE_GAP);
        setMarqueeDuration((copyWidth + MARQUEE_GAP) / MARQUEE_SPEED);
      } else {
        setMarqueeRun(false);
      }
    };
    measure();
    const observer =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    observer?.observe(container);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [conversation.title]);
  const info = (
    <div className="assistant-hovercard">
      <div className="assistant-hovercard-title">{conversation.title}</div>
      <div className="assistant-hovercard-row">
        <MonitorOutlined />
        <em>{t("assistantUi.sidebar.row.info.local")}</em>
      </div>
      <div className="assistant-hovercard-row">
        <FolderOutlined />
        <em>
          {conversation.group_name
            ? t("assistantUi.sidebar.row.info.group", { name: conversation.group_name })
            : t("assistantUi.sidebar.row.info.ungrouped")}
        </em>
      </div>
      <div className="assistant-hovercard-row">
        <MessageOutlined />
        <em>{t("assistantUi.sidebar.row.info.messages", { count: conversation.message_count })}</em>
      </div>
      <div className="assistant-hovercard-row">
        <ClockCircleOutlined />
        <em>
          {t("assistantUi.sidebar.row.info.updated", {
            time: formatServerTime(conversation.updated_at),
          })}
        </em>
      </div>
    </div>
  );
  return (
    <ListyItem
      className={`assistant-conversation-row${conversation.id === activeId ? " is-active" : ""}${
        streaming ? " is-running" : ""
      }${selecting ? " is-selecting" : ""}`}
      actions={
        editing
          ? []
          : selecting
            ? [
                // 多选模式：行动作区换成勾选框，点行（标题）也切换勾选。
                <Checkbox
                  key="pick"
                  aria-label={t("assistantUi.sidebar.aria.selectConversation", {
                    title: conversation.title,
                  })}
                  checked={selected}
                  onChange={onToggleSelected}
                />,
              ]
            : [
                <Popover
                  key="more"
                  trigger="click"
                  placement="bottomRight"
                  arrow={false}
                  align={{ offset: [0, -1] }}
                  open={menuOpen}
                  onOpenChange={onMenuOpenChange}
                  content={
                    <div className="assistant-conversation-actions-menu">
                      {actions.map((item) =>
                        item.confirm ? (
                          <Popconfirm
                            key={item.key}
                            title={item.confirm}
                            // 这个「···」菜单是手写的 Popover（不走 useRowActionMenu），
                            // 所以正文要在这里显式传，否则右键菜单有后果段、这里没有。
                            description={item.confirmBody}
                            onConfirm={() => {
                              onMenuOpenChange(false);
                              item.onClick?.();
                            }}
                          >
                            <Button
                              type="text"
                              size="small"
                              danger={item.danger}
                              icon={item.icon}
                              title={item.label}
                            >
                              {item.label}
                            </Button>
                          </Popconfirm>
                        ) : (
                          <Button
                            key={item.key}
                            type="text"
                            size="small"
                            danger={item.danger}
                            icon={item.icon}
                            title={item.label}
                            onClick={item.onClick}
                          >
                            {item.label}
                          </Button>
                        ),
                      )}
                    </div>
                  }
                >
                  <Button
                    type="text"
                    size="small"
                    aria-label={t("assistantUi.sidebar.moreAria")}
                    className="assistant-conversation-more-button"
                    icon={<EllipsisOutlined />}
                  />
                </Popover>,
              ]
      }
    >
      {editing ? (
        <ConversationTitleEditor
          title={conversation.title}
          onSave={onFinishEditing}
          onCancel={onCancelEditing}
        />
      ) : (
        <Popover
          content={info}
          placement="right"
          mouseEnterDelay={0.32}
          overlayClassName="assistant-conversation-info-popover"
          open={hoverCardBlocked ? false : infoOpen}
          onOpenChange={(open) => {
            if (!hoverCardBlocked) setInfoOpen(open);
          }}
        >
          <div className="assistant-conversation-item">
            <div className="assistant-conversation-line">
              <span
                className={`assistant-conversation-title${overflowing ? " is-clipped" : ""}`}
                ref={titleContainerRef}
                onMouseEnter={() => {
                  if (overflowing) setMarqueeRun(true);
                }}
                onMouseLeave={() => setMarqueeRun(false)}
              >
                <button
                  type="button"
                  className="assistant-conversation-button"
                  aria-label={conversation.title}
                  onClick={() => {
                    clearConversationFinished(conversation.id);
                    onSelect();
                  }}
                >
                  <span
                    className={`assistant-title-mq${marqueeRun ? " run" : ""}`}
                    style={
                      {
                        "--mqd": `${marqueeDuration}s`,
                        "--mq-gap": `${MARQUEE_GAP}px`,
                        "--mq-shift": `${marqueeShift}px`,
                      } as CSSProperties
                    }
                  >
                    <span className="assistant-title-mq-copy" ref={titleCopyRef}>
                      {conversation.title}
                    </span>
                    {marqueeRun ? (
                      <span className="assistant-title-mq-copy" aria-hidden="true">
                        {conversation.title}
                      </span>
                    ) : null}
                  </span>
                </button>
              </span>
              <span className="assistant-conversation-meta">
                <time className="assistant-conversation-time" dateTime={conversation.updated_at}>
                  {relativeConversationTime(conversation.updated_at)}
                </time>
              </span>
              {streaming ? (
                <span
                  className="assistant-row-spinner"
                  role="img"
                  aria-label={t("assistantUi.sidebar.row.info.streaming")}
                  title={t("assistantUi.sidebar.row.info.streaming")}
                >
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 16 16"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <rect x="7.15" y="0.9" width="1.7" height="4" rx=".85" opacity="1" />
                    <rect
                      x="7.15"
                      y="0.9"
                      width="1.7"
                      height="4"
                      rx=".85"
                      opacity=".86"
                      transform="rotate(45 8 8)"
                    />
                    <rect
                      x="7.15"
                      y="0.9"
                      width="1.7"
                      height="4"
                      rx=".85"
                      opacity=".72"
                      transform="rotate(90 8 8)"
                    />
                    <rect
                      x="7.15"
                      y="0.9"
                      width="1.7"
                      height="4"
                      rx=".85"
                      opacity=".58"
                      transform="rotate(135 8 8)"
                    />
                    <rect
                      x="7.15"
                      y="0.9"
                      width="1.7"
                      height="4"
                      rx=".85"
                      opacity=".44"
                      transform="rotate(180 8 8)"
                    />
                    <rect
                      x="7.15"
                      y="0.9"
                      width="1.7"
                      height="4"
                      rx=".85"
                      opacity=".32"
                      transform="rotate(225 8 8)"
                    />
                    <rect
                      x="7.15"
                      y="0.9"
                      width="1.7"
                      height="4"
                      rx=".85"
                      opacity=".22"
                      transform="rotate(270 8 8)"
                    />
                    <rect
                      x="7.15"
                      y="0.9"
                      width="1.7"
                      height="4"
                      rx=".85"
                      opacity=".12"
                      transform="rotate(315 8 8)"
                    />
                  </svg>
                </span>
              ) : null}
              {allowDoneDot && done && conversation.id !== activeId ? (
                <span
                  className="assistant-row-done-dot"
                  title={t("assistantUi.sidebar.row.done")}
                  aria-label={t("assistantUi.sidebar.row.done")}
                />
              ) : null}
            </div>
          </div>
        </Popover>
      )}
    </ListyItem>
  );
}

function ConversationTitleEditor({
  title,
  onSave,
  onCancel,
}: {
  title: string;
  onSave: (title: string) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(title);
  const finished = useRef(false);
  const save = () => {
    // Enter, the save button and a subsequent blur can all finish one edit.
    if (finished.current) return;
    finished.current = true;
    onSave(draft.trim());
  };

  return (
    <div
      onBlur={(event) => {
        if (event.relatedTarget && event.currentTarget.contains(event.relatedTarget)) return;
        save();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
        event.stopPropagation();
        finished.current = true;
        onCancel();
      }}
    >
      <Input
        size="small"
        value={draft}
        aria-label={t("assistantUi.sidebar.action.rename")}
        autoFocus
        maxLength={120}
        suffix={
          <Tooltip title={t("assistantUi.sidebar.saveTitleTooltip")}>
            <Button
              type="text"
              size="small"
              aria-label={t("assistantUi.sidebar.saveTitleAria")}
              icon={<SaveOutlined />}
              onClick={save}
            />
          </Tooltip>
        }
        onChange={(event) => setDraft(event.target.value)}
        onPressEnter={save}
      />
    </div>
  );
}
