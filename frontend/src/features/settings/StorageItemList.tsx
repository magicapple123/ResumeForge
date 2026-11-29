// SPDX-License-Identifier: Apache-2.0
/**
 * #19 细分条目列表：一行一个条目（名称 / 备注 / 体积 / 时间）。
 *
 * 可删条目带勾选框，勾选状态抬给父级统一提交；只读条目（数据集、未分类、浏览器
 * 登录态）不显示勾选框，只给「在文件夹中显示」。
 */
import { FolderOpenOutlined } from "@ant-design/icons";
import { Button, Checkbox, Typography } from "antd";
import type { StorageBreakdownItem } from "../../api/storage";
import { formatBytes, formatDateTime } from "../../utils/format";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

interface StorageItemListProps {
  items: StorageBreakdownItem[];
  selected: ReadonlySet<string>;
  onToggle: (path: string, checked: boolean) => void;
  onReveal: (path: string) => void;
}

export default function StorageItemList({
  items,
  selected,
  onToggle,
  onReveal,
}: StorageItemListProps) {
  useLocale();
  if (items.length === 0) {
    return <Typography.Text type="secondary">{t("storageStats.breakdown.empty")}</Typography.Text>;
  }
  return (
    <div className="storage-breakdown-list">
      {items.map((item) => (
        <label key={item.path} className="storage-breakdown-row">
          {item.deletable ? (
            <Checkbox
              checked={selected.has(item.path)}
              onChange={(event) => onToggle(item.path, event.target.checked)}
              aria-label={item.name}
            />
          ) : null}
          <span className="storage-breakdown-name" title={item.path}>
            {item.name}
          </span>
          <span className="storage-breakdown-meta">
            <Typography.Text type="secondary">{formatBytes(item.size)}</Typography.Text>
            {item.mtime ? (
              <Typography.Text type="secondary">{formatDateTime(item.mtime)}</Typography.Text>
            ) : null}
            <Button
              size="small"
              type="text"
              icon={<FolderOpenOutlined />}
              aria-label={t("materials.files.action.openFolder")}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onReveal(item.path);
              }}
            />
          </span>
        </label>
      ))}
    </div>
  );
}
