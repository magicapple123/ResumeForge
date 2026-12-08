// SPDX-License-Identifier: Apache-2.0
/**
 * 助手页的历史会话栏位：宽档内联、平板档抽屉、浮窗浮层三处共用同一个会话列表节点。
 *
 * 从 AssistantPage 拆出（行数预算）：列表**只有一份 JSX**，写三遍的话（曾经有过两遍）
 * 「会话搜索」「批量删除」这类能力会在某一处悄悄缺失。本组件承担三件事——会话列表的
 * props 接线、新建/切换会话时清空岗位/简历关联（F36）、三种容器形态的摆放。
 */
import { Drawer, Tooltip } from "antd";
import {
  useCallback,
  useRef,
  useState,
  type CSSProperties,
  type Dispatch,
  type SetStateAction,
} from "react";
import SidebarPanelIcon from "../components/common/icons/SidebarPanelIcon";
import ConversationSidebar from "../features/assistant/components/ConversationSidebar";
import type { Props as ConversationSidebarProps } from "../features/assistant/components/ConversationSidebar.types";
import { useContextResetOnSwitch } from "../features/assistant/hooks/useAssistantContextSelection";
import type { useAssistantConversations } from "../features/assistant/hooks/useAssistantConversations";
import type { useAssistantSidebarActions } from "../features/assistant/hooks/useAssistantSidebarActions";
import { t } from "../i18n";
import { useLocale } from "../i18n/i18nContext";

export interface AssistantSidebarSlotProps {
  compact: boolean;
  surface: ConversationSidebarProps["surface"];
  historyOpen: boolean;
  onHistoryOpenChange: Dispatch<SetStateAction<boolean>>;
  /** 平板档把历史列表从横条改成抽屉（由父级 useAssistantHistoryDrawer 计算）。 */
  drawerVisible: boolean;
  drawerOpen: boolean;
  onDrawerOpenChange: Dispatch<SetStateAction<boolean>>;
  conversationsState: ReturnType<typeof useAssistantConversations>;
  sidebarActions: ReturnType<typeof useAssistantSidebarActions>;
  clearContextRefs: () => void;
}

export default function AssistantSidebarSlot({
  compact,
  surface,
  historyOpen,
  onHistoryOpenChange,
  drawerVisible,
  drawerOpen,
  onDrawerOpenChange,
  conversationsState,
  sidebarActions,
  clearContextRefs,
}: AssistantSidebarSlotProps) {
  useLocale();
  const {
    conversations,
    conversationsLoading,
    groups,
    groupsLoading,
    activeId,
    conversationSearch,
    handleConversationSearch,
  } = conversationsState;
  const {
    handleSidebarCreate,
    handleSidebarSelect,
    handleSidebarDelete,
    handleSidebarRestored,
    handleSidebarBatchDelete,
    handleSidebarRename,
    handleSidebarToggleFlag,
    handleSidebarArchive,
    handleSidebarFork,
    handleMemoryToggle,
    openGroupModal,
    openCreateGroup,
    handleCreateInGroup,
    openRenameGroup,
    handleDissolveGroup,
  } = sidebarActions;
  // F36：新建 / 切换会话都要丢掉上一段对话的岗位/简历关联，否则对话 A 的岗位会跟着
  // 对话 B 的下一条消息发出去。
  const { handleCreate: handleSidebarCreateWithClear, handleSelect: handleSidebarSelectWithClear } =
    useContextResetOnSwitch(clearContextRefs, handleSidebarCreate, handleSidebarSelect);

  // #6 侧栏拖宽：范围 240–420，双击复位 280，宽度落本地偏好；脏值回退默认。
  const SIDEBAR_WIDTH_KEY = "assistant.sidebar.width";
  const SIDEBAR_DEFAULT_WIDTH = 280;
  const SIDEBAR_MIN_WIDTH = 240;
  const SIDEBAR_MAX_WIDTH = 420;

  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const raw = window.localStorage.getItem(SIDEBAR_WIDTH_KEY);
      // 没有存过（null）或空串时要用默认 280；直接 Number(raw) 会得到 0，
      // 再被 clamp 成最小值 240，看起来像"默认宽度永远是最窄档"。
      if (!raw) return SIDEBAR_DEFAULT_WIDTH;
      const parsed = Number(raw);
      if (!Number.isFinite(parsed)) return SIDEBAR_DEFAULT_WIDTH;
      return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, Math.round(parsed)));
    } catch {
      return SIDEBAR_DEFAULT_WIDTH;
    }
  });
  const dragStateRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const gripRef = useRef<HTMLDivElement | null>(null);

  // #Q17 收起 / 展开：只作用于宽档内联侧栏，收起后完全隐藏（不留窄轨）。
  const SIDEBAR_COLLAPSED_KEY = "assistant.sidebar.collapsed";
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
    } catch {
      return false;
    }
  });
  const toggleCollapsed = useCallback(() => {
    setCollapsed((previous) => {
      const next = !previous;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? "1" : "0");
      } catch {
        // 存不下只影响下次启动，本次仍然收起 / 展开。
      }
      return next;
    });
  }, []);
  const inlineWide = !compact && !drawerVisible;

  const persistSidebarWidth = (width: number) => {
    const clamped = Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, Math.round(width)));
    setSidebarWidth(clamped);
    try {
      window.localStorage.setItem(SIDEBAR_WIDTH_KEY, String(clamped));
    } catch {
      // 本地单用户偏好：存不下只影响下次宽度，不影响会话列表。
    }
  };

  const startResize = (event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragStateRef.current = { startX: event.clientX, startWidth: sidebarWidth };
    const onMouseMove = (moveEvent: MouseEvent) => {
      const start = dragStateRef.current;
      if (!start) return;
      persistSidebarWidth(start.startWidth + (moveEvent.clientX - start.startX));
    };
    const onMouseUp = () => {
      dragStateRef.current = null;
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      gripRef.current?.classList.remove("is-dragging");
    };
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    gripRef.current?.classList.add("is-dragging");
  };

  const onGripKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      persistSidebarWidth(sidebarWidth - 16);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      persistSidebarWidth(sidebarWidth + 16);
    }
  };

  const sidebarNode = (
    <ConversationSidebar
      surface={surface}
      conversations={conversations}
      loading={conversationsLoading}
      groupRows={groups ?? []}
      groupsLoading={groupsLoading}
      activeId={activeId}
      onCreate={handleSidebarCreateWithClear}
      onSelect={handleSidebarSelectWithClear}
      onDelete={handleSidebarDelete}
      onRestored={handleSidebarRestored}
      onBatchDelete={handleSidebarBatchDelete}
      onRename={handleSidebarRename}
      onToggleFlag={handleSidebarToggleFlag}
      onArchive={handleSidebarArchive}
      onFork={handleSidebarFork}
      onMoveToGroup={openGroupModal}
      onToggleMemory={handleMemoryToggle}
      onCreateGroup={openCreateGroup}
      onCreateInGroup={handleCreateInGroup}
      onRenameGroup={openRenameGroup}
      onDissolveGroup={handleDissolveGroup}
      onCollapse={inlineWide ? toggleCollapsed : undefined}
      // 会话搜索（P0-2）：输入防抖后走服务端 keyword 过滤。
      search={conversationSearch}
      onSearchChange={handleConversationSearch}
      className={compact ? "assistant-sidebar--floating" : undefined}
    />
  );
  return (
    <>
      {compact && historyOpen && (
        <button
          type="button"
          className="assistant-sidebar-backdrop"
          aria-label={t("responsive.assistant.aria.closeHistory")}
          onClick={() => onHistoryOpenChange(false)}
        />
      )}
      {inlineWide ? (
        collapsed ? (
          <>
            {/* 零尺寸标记：父级栅格靠 `:has()` 收成一列，不留 20px 空洞。 */}
            <div className="assistant-sidebar-slot is-collapsed" hidden aria-hidden />
            {/* #31：图标与收起态同一个形状，状态只由 tooltip / aria-label 表达。 */}
            <Tooltip title={t("assistantUi.sidebar.expandAria")}>
              <button
                type="button"
                className="assistant-sidebar-expand-fab"
                aria-label={t("assistantUi.sidebar.expandAria")}
                aria-expanded={false}
                onClick={toggleCollapsed}
              >
                <SidebarPanelIcon size={18} />
              </button>
            </Tooltip>
          </>
        ) : (
          <div
            className="assistant-sidebar-resize"
            style={
              {
                width: `${sidebarWidth}px`,
                "--assistant-sidebar-w": `${sidebarWidth}px`,
              } as CSSProperties
            }
          >
            {sidebarNode}
            <div
              ref={gripRef}
              className="assistant-sidebar-grip"
              role="separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-label={t("assistantUi.sidebar.resizeAria")}
              aria-valuemin={SIDEBAR_MIN_WIDTH}
              aria-valuemax={SIDEBAR_MAX_WIDTH}
              aria-valuenow={sidebarWidth}
              onMouseDown={startResize}
              onDoubleClick={() => persistSidebarWidth(SIDEBAR_DEFAULT_WIDTH)}
              onKeyDown={onGripKeyDown}
            >
              <span className="assistant-sidebar-grip-glow" />
            </div>
          </div>
        )
      ) : compact && historyOpen ? (
        sidebarNode
      ) : null}
      {drawerVisible ? (
        <Drawer
          className="assistant-history-drawer"
          open={drawerOpen}
          onClose={() => onDrawerOpenChange(false)}
          title={t("responsive.assistant.history.title")}
          size="default"
          destroyOnHidden
        >
          {sidebarNode}
        </Drawer>
      ) : null}
    </>
  );
}
