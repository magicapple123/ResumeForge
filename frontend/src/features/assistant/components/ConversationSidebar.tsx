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
  StarFilled,
  StarOutlined,
  StopOutlined,
  SplitCellsOutlined,
  UndoOutlined,
} from "@ant-design/icons";
import { App, Button, Listy } from "antd";
import EmptyState from "../../../components/common/EmptyState";
import { memo, useEffect, useState } from "react";
import type { AssistantConversationBrief, ConversationFilter } from "../../../types";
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
import ConversationGroupSection from "./ConversationGroupSection";
import ConversationSidebarSkeleton from "./ConversationSidebarSkeleton";
import ConversationSidebarTop from "./ConversationSidebarTop";
import { closeAllDropdownContextMenus } from "../../../features/context-menu/useDropdownContextMenu";
import "./assistantConversationSidebar.css";
import {
  groupConversations,
  loadCollapsedGroups,
  loadRecentExpanded,
  recentConversations,
  saveCollapsedGroups,
  saveRecentExpanded,
} from "./conversationGroups";
import ConversationSidebarRow from "./ConversationSidebarRow";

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
  const [filter, setFilter] = useState<ConversationFilter>("all");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [actionMenuId, setActionMenuId] = useState<number | null>(null);
  const [recentExpanded, setRecentExpanded] = useState(loadRecentExpanded);
  const [collapsedGroups, setCollapsedGroups] = useState(loadCollapsedGroups);
  // 软删可撤销：单条删除不再前置确认，Toast 里给 5 秒「撤销」（见 useDeleteUndo）。
  const deleteUndo = useDeleteUndo();

  useEffect(() => saveRecentExpanded(recentExpanded), [recentExpanded]);
  // `null` = 从未改过（默认全折叠）；只有用户交互过才写本地，避免首帧把「全折叠」固化。
  useEffect(() => {
    if (collapsedGroups) saveCollapsedGroups(collapsedGroups);
  }, [collapsedGroups]);

  /** 单条删除：**先删成功，再给撤销入口**——删失败还弹「已删除 / 撤销」比不弹更糟。 */
  const removeConversation = async (conversation: AssistantConversationBrief) => {
    const removed = await onDelete(conversation.id);
    if (removed === false) return;
    // `remove` 传空操作：接口调用已经在上一行完成，这里只是拿到统一的那张撤销卡。
    await deleteUndo.run({ type: "conversation", ids: [conversation.id] }, async () => undefined, {
      onRestored,
    });
  };

  const visibleConversations = (conversations ?? []).filter((conversation) => {
    if (filter === "archived") return conversation.archived;
    if (filter === "favorite") return conversation.favorite;
    return !conversation.archived;
  });

  // 列表全量渲染（滚动由样式接管）：会话再多也是一屏内滚动，不再分页。

  const startRename = (conversation: AssistantConversationBrief) => {
    setActionMenuId(null);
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
    setActionMenuId(null);
    const link = `${window.location.origin}/assistant?conversation=${conversation.id}&surface=${surface}`;
    const ok = await copyText(link);
    if (ok) {
      message.success(t("assistantUi.sidebar.toast.shareLinkCopied"));
    } else {
      message.warning(t("assistantUi.sidebar.toast.copyLinkFailed", { link }));
    }
  };

  const copyConversationId = async (conversation: AssistantConversationBrief) => {
    setActionMenuId(null);
    const ok = await copyText(String(conversation.id));
    if (ok) message.success(t("assistantUi.sidebar.toast.idCopied", { id: conversation.id }));
  };

  /** 导出为 Markdown 文件：内容含时间、附件名、助手做过的操作与参考来源。 */
  const exportToFile = async (conversation: AssistantConversationBrief) => {
    setActionMenuId(null);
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
    setActionMenuId(null);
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
        setActionMenuId(null);
        onToggleFlag(conversation, "pinned");
      },
    },
    {
      key: "favorite",
      label: conversation.favorite
        ? t("assistantUi.sidebar.action.unfavorite")
        : t("assistantUi.sidebar.action.favorite"),
      icon: conversation.favorite ? <StarFilled /> : <StarOutlined />,
      onClick: () => {
        setActionMenuId(null);
        onToggleFlag(conversation, "favorite");
      },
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
        setActionMenuId(null);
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
        setActionMenuId(null);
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
              setActionMenuId(null);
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
        setActionMenuId(null);
        onArchive(conversation, !conversation.archived);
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
        setActionMenuId(null);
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
  const renderRow = (conversation: AssistantConversationBrief) => (
    <div
      onContextMenuCapture={() => {
        // 右键与「⋯」是两套菜单：右键时先收起行内菜单，避免两张卡叠在一起（L-11）。
        setActionMenuId(null);
        closeAllDropdownContextMenus();
      }}
    >
      <RowContextMenu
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
          menuOpen={actionMenuId === conversation.id}
          onMenuOpenChange={(open) => {
            if (open) closeAllDropdownContextMenus();
            setActionMenuId(open ? conversation.id : null);
          }}
          editing={editingId === conversation.id}
          editingTitle={editingTitle}
          onEditingTitleChange={setEditingTitle}
          onFinishEditing={() => saveTitle(conversation.id)}
          onSelect={() =>
            batch.selecting ? batch.toggle(conversation.id) : onSelect(conversation.id)
          }
        />
      </RowContextMenu>
    </div>
  );

  // 时间视图与主题视图各管一边：最近区放全部（含已分组），分组区再按 group_name 重现一次。
  // 归档筛选与批量选择保持平铺（归档不进两个区；多选时重复行会勾出同一 id 两次）。
  const grouped = filter !== "archived" && !batch.selecting;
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

  return (
    <aside className={`assistant-sidebar${className ? ` ${className}` : ""}`}>
      <ConversationSidebarTop
        search={search ?? ""}
        onSearchChange={(value) => onSearchChange?.(value)}
        filter={filter}
        onFilterChange={setFilter}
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
        <div className="assistant-conversation-list">
          {loading || groupsLoading ? (
            <ConversationSidebarSkeleton />
          ) : (
            <EmptyState inline description={t("assistantUi.sidebar.empty")} />
          )}
        </div>
      ) : (
        <div
          className="assistant-conversation-list assistant-conversation-sections"
          onScrollCapture={() => {
            // 列表滚动时菜单会跟丢锚点，直接收起（L-11 双开修复）。
            setActionMenuId(null);
            closeAllDropdownContextMenus();
          }}
        >
          {grouped ? (
            <>
              <section
                className="assistant-recent-section"
                aria-label={t("assistantUi.sidebar.recent")}
              >
                <div className="assistant-group-section-head">
                  <span className="assistant-section-label">{t("assistantUi.sidebar.recent")}</span>
                </div>
                <Listy
                  className="assistant-conversation-list"
                  items={recent}
                  rowKey={(conversation) => conversation.id}
                  itemRender={renderRow}
                />
                {hiddenRecent > 0 || recentExpanded ? (
                  <Button
                    type="text"
                    size="small"
                    className="assistant-section-more"
                    onClick={() => setRecentExpanded((current) => !current)}
                  >
                    {recentExpanded
                      ? t("assistantUi.sidebar.collapse")
                      : t("assistantUi.sidebar.viewMore", { count: hiddenRecent })}
                  </Button>
                ) : null}
              </section>
              {onCreateGroup && onRenameGroup && onDissolveGroup ? (
                <ConversationGroupSection
                  groups={groups}
                  collapsed={collapsedNames}
                  onToggle={(name) =>
                    setCollapsedGroups((current) => {
                      const base = current ?? groups.map((group) => group.name);
                      return base.includes(name)
                        ? base.filter((item) => item !== name)
                        : [...base, name];
                    })
                  }
                  allCollapsed={
                    groups.length > 0 &&
                    groups.every((group) => collapsedNames.includes(group.name))
                  }
                  onToggleAll={() =>
                    setCollapsedGroups(
                      groups.length > 0 &&
                        groups.every((group) => collapsedNames.includes(group.name))
                        ? []
                        : groups.map((group) => group.name),
                    )
                  }
                  renderRow={renderRow}
                  onCreate={onCreateGroup}
                  onCreateInGroup={onCreateInGroup}
                  onRename={onRenameGroup}
                  onDissolve={onDissolveGroup}
                />
              ) : null}
            </>
          ) : (
            <Listy
              className="assistant-conversation-list"
              items={visibleConversations}
              rowKey={(conversation) => conversation.id}
              itemRender={renderRow}
            />
          )}
        </div>
      )}
    </aside>
  );
}

/** 流式期间页面每来一个 delta 都会重渲染；props 稳定（父级已 useCallback）时 memo 掉，会话列表不再陪跑。 */
export default memo(ConversationSidebar);
