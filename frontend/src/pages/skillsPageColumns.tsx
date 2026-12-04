// SPDX-License-Identifier: Apache-2.0
/**
 * 工作台「技能」表格的列与行操作（原在 `SkillsPage.tsx`，为守住 500 行预算拆出）。
 *
 * 拆出的只是**渲染结构**：行操作仍然由页面持有（删除、标为已验证都会触发请求与刷新），
 * 这里通过 `handlers` 注进来。文案全部走 `t()`，所以这个文件不含中文界面字面量。
 */
import { DeleteOutlined, EditOutlined } from "@ant-design/icons";
import { Button, Space, Tag, Tooltip, Typography } from "antd";
import type { TableColumnsType } from "antd";
import type { RowMenuItem } from "../components/common/RowActions";
import { RowActions } from "../components/common/RowActions";
import { t } from "../i18n";
import type { AssistantSkill } from "../types";
import { formatDateTime } from "../utils/format";

/** 页面注入的三个动作：打开编辑、标为已验证、删除。 */
export interface SkillRowHandlers {
  openEditor: (skill: AssistantSkill) => void;
  validate: (skill: AssistantSkill) => void;
  remove: (skill: AssistantSkill) => void;
}

/** 一行技能的操作项：表格「更多」与整行右键共用这一份。 */
export function skillRowActions(skill: AssistantSkill, handlers: SkillRowHandlers): RowMenuItem[] {
  return [
    {
      key: "view",
      label: t("skills.action.view"),
      icon: <EditOutlined />,
      onClick: () => handlers.openEditor(skill),
    },
    ...(skill.validation_status === "pending"
      ? [
          {
            key: "validate",
            label: t("skills.learning.action.validate"),
            confirm: t("skills.learning.validateConfirm"),
            onClick: () => handlers.validate(skill),
          },
        ]
      : []),
    {
      key: "delete",
      label: t("skills.action.delete"),
      danger: true,
      icon: <DeleteOutlined />,
      confirm: t("skills.confirm.delete", { name: skill.name }),
      onClick: () => handlers.remove(skill),
    },
  ];
}

/** 技能表格的列定义（第一列的名称就是编辑入口）。 */
export function skillColumns(handlers: SkillRowHandlers): TableColumnsType<AssistantSkill> {
  return [
    {
      title: t("skills.column.skill"),
      dataIndex: "name",
      render: (_, skill) => (
        <Space orientation="vertical" size={0}>
          <Space size={6} wrap>
            <Button
              type="link"
              className="table-text-link"
              onClick={() => handlers.openEditor(skill)}
            >
              {skill.name}
            </Button>
            {/* #31D：自动生成的技能默认「待验证」，不自动生效；点行内「标为已验证」收尾。 */}
            {skill.validation_status === "pending" && (
              <Tag color="orange">{t("skills.learning.pendingBadge")}</Tag>
            )}
          </Space>
          {skill.description && (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {skill.description}
            </Typography.Text>
          )}
        </Space>
      ),
    },
    {
      title: t("skills.column.prompt"),
      dataIndex: "prompt_chars",
      width: 110,
      render: (value: number) => t("skills.column.promptLength", { count: value }),
    },
    {
      title: t("skills.column.files"),
      dataIndex: "files",
      width: 200,
      render: (files: string[]) =>
        files.length === 0 ? (
          <Typography.Text type="secondary">{t("skills.none")}</Typography.Text>
        ) : (
          <Tooltip title={files.join(" / ")}>
            <Tag>{t("skills.fileCount", { count: files.length })}</Tag>
          </Tooltip>
        ),
    },
    {
      title: t("skills.column.source"),
      dataIndex: "source_name",
      width: 140,
      render: (value: string) => value || "-",
    },
    {
      title: t("skills.column.updatedAt"),
      dataIndex: "updated_at",
      width: 170,
      render: (value: string) => formatDateTime(value),
    },
    {
      title: t("skills.column.actions"),
      key: "actions",
      width: 120,
      render: (_, skill) => <RowActions more={skillRowActions(skill, handlers)} />,
    },
  ];
}
