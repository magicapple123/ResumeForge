// SPDX-License-Identifier: Apache-2.0
/** 侧栏「分组」区：段头带 + 组头 + 折叠 + 组内会话（条目 34 / L-11）。 */
import {
  DownOutlined,
  FolderAddOutlined,
  FolderOutlined,
  MessageOutlined,
  MoreOutlined,
  RightOutlined,
} from "@ant-design/icons";
import { Button, Dropdown, Tooltip, Typography } from "antd";
import { useState, type ReactNode } from "react";
import type { AssistantConversationBrief } from "../../../types";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import type { ConversationGroup } from "./conversationGroups";

const GROUP_PREVIEW_COUNT = 5;

interface Props {
  groups: ConversationGroup[];
  collapsed: string[];
  onToggle: (name: string) => void;
  /** 段头 ▾：一次收起或展开全部组。 */
  allCollapsed: boolean;
  onToggleAll: () => void;
  renderRow: (conversation: AssistantConversationBrief) => ReactNode;
  onCreate: () => void;
  /** 组头气泡（以及空组链接）：在该组新建对话（L-11 / L-12）。 */
  onCreateInGroup?: (name: string) => void;
  onRename: (name: string) => void;
  onDissolve: (group: ConversationGroup) => void;
}

export default function ConversationGroupSection({
  groups,
  collapsed,
  onToggle,
  allCollapsed,
  onToggleAll,
  renderRow,
  onCreate,
  onCreateInGroup,
  onRename,
  onDissolve,
}: Props) {
  useLocale();
  const [expandedGroups, setExpandedGroups] = useState<string[]>([]);

  const toggleGroupExpanded = (name: string) => {
    setExpandedGroups((current) =>
      current.includes(name) ? current.filter((item) => item !== name) : [...current, name],
    );
  };

  return (
    <section className="assistant-group-section" aria-label={t("assistantUi.sidebar.groups")}>
      <div className="assistant-group-section-head assistant-group-section-head--band">
        <Tooltip
          title={
            allCollapsed
              ? t("assistantUi.sidebar.group.expandAllAria")
              : t("assistantUi.sidebar.group.collapseAllAria")
          }
        >
          <Button
            type="text"
            size="small"
            className="assistant-group-section-toggle"
            aria-expanded={!allCollapsed}
            aria-label={
              allCollapsed
                ? t("assistantUi.sidebar.group.expandAllAria")
                : t("assistantUi.sidebar.group.collapseAllAria")
            }
            icon={allCollapsed ? <RightOutlined /> : <DownOutlined />}
            onClick={onToggleAll}
          />
        </Tooltip>
        <span className="assistant-section-label">{t("assistantUi.sidebar.groups")}</span>
        <span style={{ flex: 1 }} />
        <Tooltip title={t("assistantUi.sidebar.group.new")}>
          <Button
            type="text"
            size="small"
            className="assistant-group-tool"
            aria-label={t("assistantUi.sidebar.group.new")}
            icon={<FolderAddOutlined />}
            onClick={onCreate}
          />
        </Tooltip>
      </div>
      {groups.length === 0 ? (
        <Typography.Text type="secondary" className="assistant-group-empty">
          {t("assistantUi.sidebar.group.empty")}
        </Typography.Text>
      ) : (
        groups.map((group) => {
          const isCollapsed = collapsed.includes(group.name);
          const isExpanded = expandedGroups.includes(group.name);
          const visibleItems =
            isExpanded || group.empty ? group.items : group.items.slice(0, GROUP_PREVIEW_COUNT);
          const hiddenCount = group.items.length - visibleItems.length;
          return (
            <div key={group.name} className="assistant-conversation-group" data-group={group.name}>
              <div className="assistant-conversation-group-head">
                <Button
                  type="text"
                  size="small"
                  className="assistant-conversation-group-toggle"
                  aria-expanded={!isCollapsed}
                  onClick={() => onToggle(group.name)}
                >
                  {isCollapsed ? <RightOutlined /> : <DownOutlined />}
                  <FolderOutlined />
                  <span className="assistant-conversation-group-name">{group.name}</span>
                  <span className="assistant-conversation-group-count">{group.count}</span>
                </Button>
                <span className="assistant-group-tools">
                  {onCreateInGroup ? (
                    <Tooltip title={t("assistantUi.sidebar.group.newConversationAria")}>
                      <Button
                        type="text"
                        size="small"
                        className="assistant-group-tool"
                        aria-label={t("assistantUi.sidebar.group.newConversationAria")}
                        icon={<MessageOutlined />}
                        onClick={() => onCreateInGroup(group.name)}
                      />
                    </Tooltip>
                  ) : null}
                  <Dropdown
                    trigger={["click"]}
                    menu={{
                      items: [
                        {
                          key: "rename",
                          label: t("assistantUi.sidebar.group.rename"),
                          onClick: () => onRename(group.name),
                        },
                        {
                          key: "dissolve",
                          label: t("assistantUi.sidebar.group.dissolve"),
                          danger: true,
                          onClick: () => onDissolve(group),
                        },
                      ],
                    }}
                  >
                    <Button
                      type="text"
                      size="small"
                      className="assistant-group-tool"
                      icon={<MoreOutlined />}
                      aria-label={t("assistantUi.sidebar.group.moreAria", { name: group.name })}
                    />
                  </Dropdown>
                </span>
              </div>
              {!isCollapsed ? (
                <div className="assistant-conversation-group-items">
                  {group.empty ? (
                    <div className="assistant-group-empty assistant-conversation-group-empty">
                      <Typography.Text type="secondary">
                        {t("assistantUi.sidebar.group.noConversations")}
                      </Typography.Text>
                      {onCreateInGroup ? (
                        <Button
                          type="link"
                          size="small"
                          onClick={() => onCreateInGroup(group.name)}
                        >
                          {t("assistantUi.sidebar.group.createInGroup")}
                        </Button>
                      ) : null}
                    </div>
                  ) : (
                    <>
                      {visibleItems.map((conversation) => (
                        <div key={conversation.id}>{renderRow(conversation)}</div>
                      ))}
                      {hiddenCount > 0 || isExpanded ? (
                        <Button
                          type="text"
                          size="small"
                          className="assistant-section-more"
                          style={{ paddingInlineStart: 24 }}
                          onClick={() => toggleGroupExpanded(group.name)}
                        >
                          {isExpanded
                            ? t("assistantUi.sidebar.collapse")
                            : t("assistantUi.sidebar.viewMore", { count: hiddenCount })}
                        </Button>
                      ) : null}
                    </>
                  )}
                </div>
              ) : null}
            </div>
          );
        })
      )}
    </section>
  );
}
