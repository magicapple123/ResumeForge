// SPDX-License-Identifier: Apache-2.0
/** 侧栏「分组」区：组头 + 折叠 + 组内会话（条目 34）。 */
import {
  DownOutlined,
  FolderOutlined,
  MoreOutlined,
  PlusOutlined,
  RightOutlined,
} from "@ant-design/icons";
import { Button, Dropdown, Typography } from "antd";
import type { ReactNode } from "react";
import type { AssistantConversationBrief } from "../../../types";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import type { ConversationGroup } from "./conversationGroups";

interface Props {
  groups: ConversationGroup[];
  collapsed: string[];
  onToggle: (name: string) => void;
  renderRow: (conversation: AssistantConversationBrief) => ReactNode;
  onCreate: () => void;
  /** 空组里的「在此组新建对话」（L-12）。 */
  onCreateInGroup?: (name: string) => void;
  onRename: (name: string) => void;
  onDissolve: (group: ConversationGroup) => void;
}

export default function ConversationGroupSection({
  groups,
  collapsed,
  onToggle,
  renderRow,
  onCreate,
  onCreateInGroup,
  onRename,
  onDissolve,
}: Props) {
  useLocale();
  return (
    <section className="assistant-group-section" aria-label={t("assistantUi.sidebar.groups")}>
      <div className="assistant-group-section-head">
        <Typography.Text strong>{t("assistantUi.sidebar.groups")}</Typography.Text>
        <Button
          type="text"
          size="small"
          icon={<PlusOutlined />}
          title={t("assistantUi.sidebar.group.new")}
          onClick={onCreate}
        >
          {t("assistantUi.sidebar.group.new")}
        </Button>
      </div>
      {groups.length === 0 ? (
        <Typography.Text type="secondary" className="assistant-group-empty">
          {t("assistantUi.sidebar.group.empty")}
        </Typography.Text>
      ) : (
        groups.map((group) => {
          const isCollapsed = collapsed.includes(group.name);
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
                    icon={<MoreOutlined />}
                    aria-label={t("assistantUi.sidebar.group.moreAria", { name: group.name })}
                  />
                </Dropdown>
              </div>
              {!isCollapsed ? (
                <div className="assistant-conversation-group-items">
                  {group.empty ? (
                    <div className="assistant-group-empty assistant-conversation-group-empty">
                      <Typography.Text type="secondary">
                        {t("assistantUi.sidebar.group.noConversations")}
                      </Typography.Text>
                      {onCreateInGroup ? (
                        <Button type="link" size="small" onClick={() => onCreateInGroup(group.name)}>
                          {t("assistantUi.sidebar.group.createInGroup")}
                        </Button>
                      ) : null}
                    </div>
                  ) : (
                    group.items.map((conversation) => (
                      <div key={conversation.id}>{renderRow(conversation)}</div>
                    ))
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
