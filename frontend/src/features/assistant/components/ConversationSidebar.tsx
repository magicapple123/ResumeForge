// SPDX-License-Identifier: Apache-2.0
/** 求职助手会话列表：筛选、按需管理操作与整行右键菜单。 */

import {
  CheckSquareOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  FolderOutlined,
  InboxOutlined,
  LinkOutlined,
  PushpinFilled,
  PushpinOutlined,
  StopOutlined,
  SplitCellsOutlined,
  UndoOutlined,
} from "@ant-design/icons";
import { StarFilled, StarOutlined } from "@ant-design/icons";
import { App, Button } from "antd";
import EmptyState from "../../../components/common/EmptyState";
import { memo, useEffect, useRef, useState } from "react";
import type { AssistantConversationBrief } from "../../../types";
import type { Props } from "./ConversationSidebar.types";
import { conversationToMaterial, exportConversation } from "../../../api/assistant";
import { copyText } from "../../../utils/clipboard";
import { downloadBlob } from "../../../utils/download";
import BatchActionBar from "../../../components/common/BatchActionBar";
import { RowContextMenu, type RowActionItem } from "../../../components/common/RowActions";
import { useBatchSelection } from "../../../hooks/useBatchSelection";
import { useDeleteUndo } from "../../trash/useDeleteUndo";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import ConversationSidebarSkeleton from "./ConversationSidebarSkeleton";
import ConversationSidebarTop from "./ConversationSidebarTop";
import { closeAllDropdownContextMenus } from "../../../features/context-menu/useDropdownContextMenu";
import { isInsideMenuSurface } from "../../../features/context-menu/useMenuDismiss";
import "./assistantConversationSidebar.css";
import {
  groupConversations,
  loadCollapsedGroups,
  loadRecentExpanded,
  pinnedConversations,
  recentConversations,
  saveCollapsedGroups,
  saveRecentExpanded,
} from "./conversationGroups";
import ConversationSidebarRow from "./ConversationSidebarRow";
import ConversationSidebarSections from "./ConversationSidebarSections";

function ConversationSidebar({
  className,
  surface = "page",
  conversations,
  loading,
  groupRows,
  groupsLoading,
  activeId,
  onCreate,
  onSelect,
  onDelete,
  onCreateInGroup,
  onRename,
  onToggleFlag,
  onArchive,
  onFork,
  onMoveToGroup,
  onToggleMemory,
  onCreateGroup,
  onRenameGroup,
  onDissolveGroup,
  onBatchDelete,
  onRestored,
  search,
  onSearchChange,
}: Props) {
  useLocale();
  const { message, modal } = App.useApp();
  // 批量选择：勾选若干段对话后一次删除。
  const batch = useBatchSelection<number>();
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  /** 「⋯」菜单的宿主行：用「分区:id」而不是裸 id——同一个会话会同时出现在置顶与最近，
   * 只按 id 判断会让两份行同时展开菜单（2026-11-30 截图：点一个 ⋯ 弹出两张卡）。 */
  const [actionMenuKey, setActionMenuKey] = useState<string | null>(null);
  // 右键菜单当前开在哪一行；与「⋯」菜单一起用于抑制悬停信息卡（#14）。
  const [contextMenuId, setContextMenuId] = useState<number | null>(null);
  /** 悬停信息卡在任意行菜单打开时全局抑制，避免菜单与卡片叠在一起。 */
  const hoverCardSuppressed = actionMenuKey !== null || contextMenuId !== null;
  /** 侧栏列表滚动容器：维护 data-at-end，滚到底时取消底部渐隐（#8）。 */
  const listRef = useRef<HTMLDivElement | null>(null);
  const [recentExpanded, setRecentExpanded] = useState(loadRecentExpanded);
  const [collapsedGroups, setCollapsedGroups] = useState(loadCollapsedGroups);
  // 软删可撤销：单条删除不再前置确认，Toast 里给 5 秒「撤销」（见 useDeleteUndo）。
  const deleteUndo = useDeleteUndo();

  useEffect(() => saveRecentExpanded(recentExpanded), [recentExpanded]);
  // `null` = 从未改过（默认全折叠）；只有用户交互过才写本地，避免首帧把「全折叠」固化。
  useEffect(() => {
    if (collapsedGroups) saveCollapsedGroups(collapsedGroups);
  }, [collapsedGroups]);

  /**
   * 右键落点在任何地方之前，先把侧栏里已开的菜单全关掉（2026-11-30 用户截图：
   * 两张行菜单叠在一起）。行的 `onContextMenuCapture` 只覆盖"被点的那一行及其祖先"，
   * 管不到"另一行还开着"；改到 document 捕获阶段就与落点无关了——先清场，
   * 再由目标行自己的 Dropdown 重新打开，任何时刻最多一张。
   */
  useEffect(() => {
    const closeMenusBeforeOpen = () => {
      setActionMenuKey(null);
      closeAllDropdownContextMenus();
    };
    document.addEventListener("contextmenu", closeMenusBeforeOpen, true);
    return () => document.removeEventListener("contextmenu", closeMenusBeforeOpen, true);
  }, []);

  /** 单条删除：**先删成功，再给撤销入口**——删失败还弹「已删除 / 撤销」比不弹更糟。 */
  const removeConversation = async (conversation: AssistantConversationBrief) => {
    const removed = await onDelete(conversation.id);
    if (removed === false) return;
    // `remove` 传空操作：接口调用已经在上一行完成，这里只是拿到统一的那张撤销卡。
    await deleteUndo.run({ type: "conversation", ids: [conversation.id] }, async () => undefined, {
      onRestored,
    });
  };

  const visibleConversations = (conversations ?? []).filter(
    (conversation) => !conversation.archived,
  );

  // 列表全量渲染（滚动由样式接管）：会话再多也是一屏内滚动，不再分页。

  const startRename = (conversation: AssistantConversationBrief) => {
    setActionMenuKey(null);
    setEditingId(conversation.id);
    setEditingTitle(conversation.title);
  };

  const saveTitle = (id: number) => {
    const title = editingTitle.trim();
    if (!title) return;
    onRename(id, title);
    setEditingId(null);
  };

  const copyShareLink = async (conversation: AssistantConversationBrief) => {
    setActionMenuKey(null);
    const link = `${window.location.origin}/assistant?conversation=${conversation.id}&surface=${surface}`;
    const ok = await copyText(link);
    if (ok) {
      message.success(t("assistantUi.sidebar.toast.shareLinkCopied"));
    } else {
      message.warning(t("assistantUi.sidebar.toast.copyLinkFailed", { link }));
    }
  };

  const copyConversationId = async (conversation: AssistantConversationBrief) => {
    setActionMenuKey(null);
    const ok = await copyText(String(conversation.id));
    if (ok) message.success(t("assistantUi.sidebar.toast.idCopied", { id: conversation.id }));
  };

  /** 导出为 Markdown 文件：内容含时间、附件名、助手做过的操作与参考来源。 */
  const exportToFile = async (conversation: AssistantConversationBrief) => {
    setActionMenuKey(null);
    try {
      const { blob, filename } = await exportConversation(conversation.id, "md", surface);
      downloadBlob(blob, filename);
      message.success(t("assistantUi.sidebar.toast.exported"));
    } catch (error) {
      message.error(
        error instanceof Error ? error.message : t("assistantUi.sidebar.toast.exportFailed"),
      );
    }
  };

  /** 存进资料箱：之后可以让助手读它、总结成面试复盘或整理进个人资料。 */
  const saveToMaterials = async (conversation: AssistantConversationBrief) => {
    setActionMenuKey(null);
    try {
      await conversationToMaterial(conversation.id, { title: conversation.title }, surface);
      message.success(t("assistantUi.sidebar.toast.savedToMaterials"));
    } catch (error) {
      message.error(
        error instanceof Error ? error.message : t("assistantUi.sidebar.toast.saveFailed"),
      );
    }
  };

  /** 右键菜单顶部的「批量选择」入口：侧栏按钮已收进这里（R8）。 */
  const batchSelectAction = (): RowActionItem => ({
    key: "batch_select",
    label: t("common.action.batchSelect"),
    icon: <CheckSquareOutlined />,
    onClick: batch.enterSelecting,
  });

  /** 会话的完整操作清单：三点菜单与整行右键共用同一份。 */
  const actionsFor = (conversation: AssistantConversationBrief): RowActionItem[] => [
    {
      key: "pin",
      label: conversation.pinned
        ? t("assistantUi.sidebar.action.unpin")
        : t("assistantUi.sidebar.action.pin"),
      icon: conversation.pinned ? <PushpinFilled /> : <PushpinOutlined />,
      onClick: () => {
        setActionMenuKey(null);
        onToggleFlag(conversation, "pinned");
      },
    },
    {
      key: "favorite",
      label: conversation.favorite
        ? t("assistantUi.sidebar.action.unfavorite")
        : t("assistantUi.sidebar.action.favorite"),
      icon: conversation.favorite ? <StarFilled /> : <StarOutlined />,
      onClick: () => (setActionMenuKey(null), onToggleFlag(conversation, "favorite")),
    },
    {
      key: "link",
      label: t("assistantUi.sidebar.action.shareLink"),
      icon: <LinkOutlined />,
      onClick: () => void copyShareLink(conversation),
    },
    {
      key: "rename",
      label: t("assistantUi.sidebar.action.rename"),
      icon: <EditOutlined />,
      onClick: () => startRename(conversation),
    },
    {
      key: "fork",
      label: t("assistantUi.sidebar.action.fork"),
      icon: <SplitCellsOutlined />,
      onClick: () => {
        setActionMenuKey(null);
        onFork(conversation);
      },
    },
    {
      key: "export",
      label: t("assistantUi.sidebar.action.export"),
      icon: <DownloadOutlined />,
      onClick: () => void exportToFile(conversation),
    },
    {
      key: "material",
      label: t("assistantUi.sidebar.action.saveToMaterials"),
      icon: <InboxOutlined />,
      onClick: () => void saveToMaterials(conversation),
    },
    {
      key: "group",
      label: conversation.group_name
        ? t("assistantUi.group.moveCurrent", { name: conversation.group_name })
        : t("assistantUi.group.move"),
      icon: <FolderOutlined />,
      onClick: () => {
        setActionMenuKey(null);
        onMoveToGroup(conversation);
      },
    },
    ...(onToggleMemory
      ? [
          {
            key: "memory",
            label: conversation.memory_off
              ? t("assistantUi.memory.action.memoryOn")
              : t("assistantUi.memory.action.memoryOff"),
            icon: conversation.memory_off ? <UndoOutlined /> : <StopOutlined />,
            onClick: () => {
              setActionMenuKey(null);
              onToggleMemory(conversation);
            },
          },
        ]
      : []),
    {
      key: "copy-id",
      label: t("assistantUi.sidebar.action.copyId"),
      icon: <LinkOutlined />,
      onClick: () => void copyConversationId(conversation),
    },
    {
      key: "archive",
      label: conversation.archived
        ? t("assistantUi.sidebar.action.unarchive")
        : t("assistantUi.sidebar.action.archive"),
      icon: <InboxOutlined />,
      onClick: () => {
        setActionMenuKey(null);
        onArchive(conversation, !conversation.archived);
        // 归档后给出口位置提示；恢复归档不重复提示。
        if (!conversation.archived) {
          message.success(t("assistantUi.sidebar.toast.archived"));
        }
      },
    },
    {
      key: "delete",
      label: t("common.action.delete"),
      danger: true,
      icon: <DeleteOutlined />,
      // 软删可撤销：不弹确认，撤销入口在 Toast 上（见 useDeleteUndo）。
      undo: true,
      onClick: () => {
        setActionMenuKey(null);
        void removeConversation(conversation);
      },
    },
  ];

  /** 批量删除：确认后交给父级（接口调用与刷新在父级的删除通路上）。 */
  const removeSelected = () => {
    const ids = [...batch.selectedIds];
    if (!onBatchDelete || ids.length === 0) return;
    modal.confirm({
      title: t("assistantUi.sidebar.confirm.deleteSelectedTitle"),
      // 与单条删除同措辞的后果段：批量删除同样是软删除，能恢复。条数进正文（§4.4 例外）。
      // 软删后果的唯一出处是 common.note.trashRecovery（语言包），这里只做拼接。
      content: t("assistantUi.sidebar.confirm.deleteSelectedContent", {
        count: ids.length,
        note: t("common.note.trashRecovery"),
      }),
      okText: t("common.action.delete"),
      okButtonProps: { danger: true },
      onOk: () => {
        onBatchDelete(ids);
        batch.exitSelecting();
      },
    });
  };

  /** 一行会话（最近区、分组区与归档平铺共用同一份渲染）。 */
  const renderRow = (
    conversation: AssistantConversationBrief,
    allowDoneDot = false,
    surface: "pinned" | "recent" | "group" | "archive" = "recent",
  ) => {
    const menuKey = `${surface}:${conversation.id}`;
    return (
      <div
        onContextMenuCapture={() => {
          // 右键与「⋯」是两套菜单：右键时先收起行内菜单，避免两张卡叠在一起（L-11）。
          setActionMenuKey(null);
          closeAllDropdownContextMenus();
        }}
      >
        <RowContextMenu
          onOpenChange={(open) => setContextMenuId(open ? conversation.id : null)}
          items={
            batch.selecting
              ? []
              : onBatchDelete
                ? [batchSelectAction(), ...actionsFor(conversation)]
                : actionsFor(conversation)
          }
        >
          <ConversationSidebarRow
            conversation={conversation}
            activeId={activeId}
            selecting={batch.selecting}
            selected={batch.isSelected(conversation.id)}
            onToggleSelected={() => batch.toggle(conversation.id)}
            actions={actionsFor(conversation)}
            menuOpen={actionMenuKey === menuKey}
            onMenuOpenChange={(open) => {
              if (open) closeAllDropdownContextMenus();
              setActionMenuKey(open ? menuKey : null);
            }}
            editing={editingId === conversation.id}
            editingTitle={editingTitle}
            onEditingTitleChange={setEditingTitle}
            onFinishEditing={() => saveTitle(conversation.id)}
            onSelect={() =>
              batch.selecting ? batch.toggle(conversation.id) : onSelect(conversation.id)
            }
            allowDoneDot={allowDoneDot}
            hoverCardSuppressed={hoverCardSuppressed}
          />
        </RowContextMenu>
      </div>
    );
  };

  // 时间视图与主题视图各管一边：最近区放全部（含已分组），分组区再按 group_name 重现一次。
  // 归档筛选与批量选择保持平铺（归档不进两个区；多选时重复行会勾出同一 id 两次）。
  const grouped = !batch.selecting;
  const pinned = pinnedConversations(visibleConversations);
  const recent = recentConversations(visibleConversations, recentExpanded);
  // L-12：搜索时隐藏空组（空组没有可匹配的会话）；非空组仍按会话聚合。
  const groups = groupConversations(
    visibleConversations,
    (search ?? "").trim() ? [] : (groupRows ?? []),
  );
  // 没有会话但有分组时仍渲染两区——组本身就是内容。
  const hasContent = visibleConversations.length > 0 || (grouped && groups.length > 0);
  // 没存过折叠偏好时所有组默认折叠；存过（包括显式全展开的 `[]`）就按存的那份。
  const collapsedNames = collapsedGroups ?? groups.map((group) => group.name);
  const hiddenRecent = visibleConversations.length - recent.length;

  // #8：滚到底时取消底部渐隐（data-at-end）。直接写 dataset，不走 setState，避免滚动重渲染。
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const sync = () => {
      el.dataset.atEnd = String(el.scrollTop + el.clientHeight >= el.scrollHeight - 1);
    };
    sync();
    el.addEventListener("scroll", sync, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(sync);
    observer?.observe(el);
    if (el.firstElementChild) observer?.observe(el.firstElementChild);
    return () => {
      el.removeEventListener("scroll", sync);
      observer?.disconnect();
    };
  }, [hasContent]);

  return (
    <aside className={`assistant-sidebar${className ? ` ${className}` : ""}`}>
      <ConversationSidebarTop
        search={search ?? ""}
        onSearchChange={(value) => onSearchChange?.(value)}
        onCreate={onCreate}
      />
      {onBatchDelete && batch.selecting && (
        <div style={{ marginTop: 8 }}>
          <BatchActionBar
            count={batch.selectedCount}
            onExit={batch.exitSelecting}
            pageSelectAll={{
              allSelected:
                visibleConversations.length > 0 &&
                visibleConversations.every((item) => batch.isSelected(item.id)),
              someSelected: visibleConversations.some((item) => batch.isSelected(item.id)),
              onToggle: (checked) =>
                batch.selectPage(
                  visibleConversations.map((item) => item.id),
                  checked,
                ),
            }}
          >
            <Button danger disabled={batch.selectedCount === 0} onClick={removeSelected}>
              {t("assistantUi.sidebar.deleteSelected")}
            </Button>
          </BatchActionBar>
        </div>
      )}
      {/* 首次加载用与真实行同高的骨架，不用整块 LoadingBlock（L-11）。 */}
      {!hasContent ? (
        <div className="assistant-conversation-list" ref={listRef}>
          {loading || groupsLoading ? (
            <ConversationSidebarSkeleton />
          ) : (
            <EmptyState inline description={t("assistantUi.sidebar.empty")} />
          )}
        </div>
      ) : (
        <div
          className="assistant-conversation-list assistant-conversation-sections"
          ref={listRef}
          onScrollCapture={(event) => {
            // 菜单自身的滚动不算「列表滚动」：它 portal 到 body，但会经 React 树冒泡到这里（#15）。
            if (isInsideMenuSurface(event.target)) return;
            // 列表滚动时菜单会跟丢锚点，直接收起（L-11 双开修复）。
            setActionMenuKey(null);
            closeAllDropdownContextMenus();
          }}
        >
          <ConversationSidebarSections
            grouped={grouped}
            pinned={pinned}
            recent={recent}
            groups={groups}
            collapsedNames={collapsedNames}
            recentExpanded={recentExpanded}
            hiddenRecent={hiddenRecent}
            visibleConversations={visibleConversations}
            renderRow={renderRow}
            onCreateGroup={onCreateGroup}
            onCreateInGroup={onCreateInGroup}
            onRenameGroup={onRenameGroup}
            onDissolveGroup={onDissolveGroup}
            onToggleGroup={(name) =>
              setCollapsedGroups((current) => {
                const base = current ?? groups.map((group) => group.name);
                return base.includes(name) ? base.filter((item) => item !== name) : [...base, name];
              })
            }
            onToggleRecentExpanded={() => setRecentExpanded((current) => !current)}
          />
        </div>
      )}
    </aside>
  );
}

/** 流式期间页面每来一个 delta 都会重渲染；props 稳定（父级已 useCallback）时 memo 掉，会话列表不再陪跑。 */
export default memo(ConversationSidebar);
