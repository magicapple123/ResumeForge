// SPDX-License-Identifier: Apache-2.0
/** 资料卡片：类型标签 + 标题 + 一行说明 + 附件/链接/时间元信息（#45 不再铺正文）。 */
import {
  CheckSquareOutlined,
  DeleteOutlined,
  EditOutlined,
  LinkOutlined,
  PaperClipOutlined,
} from "@ant-design/icons";
import { Card, Checkbox, Tag, Typography } from "antd";
import { DetailTrigger } from "../../components/common/RecordDetail";
import { RowActions, RowContextMenu } from "../../components/common/RowActions";
import { materialCategoryLabel } from "../../i18n/enum/knowledge";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { formatDateTime } from "../../utils/format";
import type { MaterialSummary } from "../../types";

interface Props {
  material: MaterialSummary;
  selecting: boolean;
  checked: boolean;
  onToggleSelect: () => void;
  onOpen: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onEnterSelecting: () => void;
}

export default function MaterialCard({
  material,
  selecting,
  checked,
  onToggleSelect,
  onOpen,
  onEdit,
  onDelete,
  onEnterSelecting,
}: Props) {
  useLocale();

  const more = [
    { key: "edit", label: t("materials.action.edit"), icon: <EditOutlined />, onClick: onEdit },
    {
      key: "delete",
      label: t("materials.action.delete"),
      danger: true,
      icon: <DeleteOutlined />,
      undo: true,
      onClick: onDelete,
    },
  ];
  const all = selecting
    ? []
    : [
        {
          key: "batch_select",
          label: t("materials.selectMode"),
          icon: <CheckSquareOutlined />,
          onClick: onEnterSelecting,
        },
        ...more,
      ];

  return (
    // 右键菜单挂在 DOM 元素上（DetailTrigger 不透传 ref/事件，直接包它会失效）。
    <RowContextMenu key={material.id} items={all}>
      <div>
        <DetailTrigger
          label={t("materials.aria.open", {
            title: material.title || materialCategoryLabel(material.category),
          })}
          onOpen={onOpen}
        >
          <Card size="small" className="material-card">
            <div className="material-card-head">
              {selecting && (
                <Checkbox
                  aria-label={t("materials.aria.select", {
                    title: material.title || materialCategoryLabel(material.category),
                  })}
                  checked={checked}
                  onClick={(event) => event.stopPropagation()}
                  onChange={onToggleSelect}
                />
              )}
              <Tag color="blue">{materialCategoryLabel(material.category)}</Tag>
              <RowActions primary={[]} more={all} disabled={selecting} />
            </div>
            <Typography.Title level={5} ellipsis={{ tooltip: material.title }}>
              {material.title || t("materials.untitled")}
            </Typography.Title>
            {material.note && (
              <Typography.Paragraph
                type="secondary"
                ellipsis={{ rows: 1 }}
                className="material-card-content"
              >
                {material.note}
              </Typography.Paragraph>
            )}
            <div className="material-card-meta">
              {material.files.length > 0 && (
                <Typography.Text type="secondary">
                  <PaperClipOutlined />{" "}
                  {t("materials.attachments", { count: material.files.length })}
                </Typography.Text>
              )}
              {material.url && (
                <Typography.Link href={material.url} target="_blank" rel="noopener noreferrer">
                  <LinkOutlined /> {t("materials.link")}
                </Typography.Link>
              )}
              <Typography.Text type="secondary">
                {formatDateTime(material.updated_at)}
              </Typography.Text>
            </div>
          </Card>
        </DetailTrigger>
      </div>
    </RowContextMenu>
  );
}
