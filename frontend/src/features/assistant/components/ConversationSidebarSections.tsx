// SPDX-License-Identifier: Apache-2.0
/** 侧栏列表分区：置顶区 / 最近区 / 分组区（从 ConversationSidebar 拆出，压 500 行预算）。
 *
 * 只负责三个区的排版与「查看更多」展开；行渲染、操作清单与状态仍由父组件传入。
 */
import { Button, Listy } from "antd";
import type { ReactNode } from "react";
import type { AssistantConversationBrief } from "../../../types";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import ConversationGroupSection from "./ConversationGroupSection";
import type { ConversationGroup } from "./conversationGroups";

interface SectionsProps {
  /** 非批量选择态：置顶 / 最近 / 分组三分区；多选态平铺全部会话。 */
  grouped: boolean;
  pinned: AssistantConversationBrief[];
  recent: AssistantConversationBrief[];
  groups: ConversationGroup[];
  collapsedNames: string[];
  recentExpanded: boolean;
  hiddenRecent: number;
  visibleConversations: AssistantConversationBrief[];
  renderRow: (conversation: AssistantConversationBrief, allowDoneDot?: boolean) => ReactNode;
  onCreateGroup?: () => void;
  onCreateInGroup?: (name: string) => void;
  onRenameGroup?: (from: string) => void;
  onDissolveGroup?: (group: ConversationGroup) => void;
  onToggleGroup: (name: string) => void;
  onToggleAllGroups: () => void;
  onToggleRecentExpanded: () => void;
}

export default function ConversationSidebarSections({
  grouped,
  pinned,
  recent,
  groups,
  collapsedNames,
  recentExpanded,
  hiddenRecent,
  visibleConversations,
  renderRow,
  onCreateGroup,
  onCreateInGroup,
  onRenameGroup,
  onDissolveGroup,
  onToggleGroup,
  onToggleAllGroups,
  onToggleRecentExpanded,
}: SectionsProps) {
  useLocale();
  if (!grouped) {
    return (
      <Listy
        className="assistant-conversation-list"
        items={visibleConversations}
        rowKey={(conversation) => conversation.id}
        itemRender={(conversation) => renderRow(conversation, false)}
      />
    );
  }

  return (
    <>
      {pinned.length > 0 ? (
        <section className="assistant-pinned-section" aria-label={t("assistantUi.sidebar.pinned")}>
          <div className="assistant-group-section-head">
            <span className="assistant-section-label">{t("assistantUi.sidebar.pinned")}</span>
          </div>
          <Listy
            className="assistant-conversation-list"
            items={pinned}
            rowKey={(conversation) => conversation.id}
            itemRender={(conversation) => renderRow(conversation, true)}
          />
        </section>
      ) : null}
      <section className="assistant-recent-section" aria-label={t("assistantUi.sidebar.recent")}>
        <div className="assistant-group-section-head">
          <span className="assistant-section-label">{t("assistantUi.sidebar.recent")}</span>
        </div>
        <Listy
          className="assistant-conversation-list"
          items={recent}
          rowKey={(conversation) => conversation.id}
          itemRender={(conversation) => renderRow(conversation, true)}
        />
        {hiddenRecent > 0 || recentExpanded ? (
          <Button
            type="text"
            size="small"
            className="assistant-section-more"
            onClick={onToggleRecentExpanded}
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
          onToggle={onToggleGroup}
          allCollapsed={groups.length > 0 && groups.every((group) => collapsedNames.includes(group.name))}
          onToggleAll={onToggleAllGroups}
          renderRow={(conversation) => renderRow(conversation, false)}
          onCreate={onCreateGroup}
          onCreateInGroup={onCreateInGroup}
          onRename={onRenameGroup}
          onDissolve={onDissolveGroup}
        />
      ) : null}
    </>
  );
}
