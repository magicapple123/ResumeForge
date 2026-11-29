// SPDX-License-Identifier: Apache-2.0
/**
 * #19 存储分项行：头部展示分项名 / 体积，展开后懒加载细分条目。
 *
 * - 可清理分项（备份、自动备份、缓存）：条目带勾选，勾选抬给父级批量移入清理区；
 * - 浏览器分项：头部给「清缓存」入口，条目分「缓存 / 登录数据」两段，登录态只读；
 * - 数据集 / 未分类：只读，条目只提供「在文件夹中显示」。
 */
import { DownOutlined, RightOutlined } from "@ant-design/icons";
import { Button, Space, Tag, Typography } from "antd";
import { useCallback, useState } from "react";
import type { StorageStatsItem } from "../../api/storage";
import {
  getStorageBreakdown,
  type BrowserCacheKind,
  type StorageBreakdownItem,
} from "../../api/storage";
import { formatBytes } from "../../utils/format";
import { breakdownCategoryForItem, storageItemLabel } from "./storageLabels";
import StorageItemList from "./StorageItemList";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

const BROWSER_KIND_BY_KEY: Record<string, BrowserCacheKind> = {
  browser_profile: "apply",
  webform_browser_profile: "webform",
};

interface StorageCategoryRowProps {
  item: StorageStatsItem;
  selected: ReadonlySet<string>;
  onToggle: (path: string, checked: boolean) => void;
  onReveal: (path: string) => void;
  onClearCache: (kind: BrowserCacheKind) => void;
}

export default function StorageCategoryRow({
  item,
  selected,
  onToggle,
  onReveal,
  onClearCache,
}: StorageCategoryRowProps) {
  useLocale();
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<StorageBreakdownItem[]>([]);
  const [loadError, setLoadError] = useState("");

  const category = breakdownCategoryForItem(item.key);
  const browserKind = BROWSER_KIND_BY_KEY[item.key];

  const loadBreakdown = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const result = await getStorageBreakdown(category ?? item.key);
      setItems(result.items);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : t("storageStats.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [category, item.key]);

  const toggleExpand = () => {
    const next = !expanded;
    setExpanded(next);
    if (next && items.length === 0 && !loading) void loadBreakdown();
  };

  const cacheItems = items.filter((entry) => entry.note === "cache");
  const profileItems = items.filter((entry) => entry.note !== "cache");

  return (
    <div className="storage-category-row">
      <div className="storage-category-head">
        <Space size={8} style={{ flex: 1, minWidth: 0 }}>
          {category ? (
            <Button
              type="text"
              size="small"
              onClick={toggleExpand}
              icon={expanded ? <DownOutlined /> : <RightOutlined />}
              aria-label={t("storageStats.action.expand")}
            />
          ) : null}
          <Typography.Text>{storageItemLabel(item)}</Typography.Text>
        </Space>
        <Space size={8}>
          {browserKind ? (
            <Button size="small" onClick={() => onClearCache(browserKind)}>
              {t("storageStats.action.clearCache")}
            </Button>
          ) : null}
          <Typography.Text type="secondary">{formatBytes(item.size_bytes)}</Typography.Text>
        </Space>
      </div>
      {expanded && category ? (
        <div className="storage-category-body">
          {loading ? (
            <Typography.Text type="secondary">{t("storageStats.loadFailed")}</Typography.Text>
          ) : loadError ? (
            <Typography.Text type="danger">{loadError}</Typography.Text>
          ) : browserKind ? (
            <>
              {cacheItems.length > 0 ? (
                <ItemSection
                  title={t("storageStats.breakdown.cacheSegment")}
                  items={cacheItems}
                  selected={selected}
                  onToggle={onToggle}
                  onReveal={onReveal}
                />
              ) : null}
              {profileItems.length > 0 ? (
                <ItemSection
                  title={t("storageStats.breakdown.profileSegment")}
                  items={profileItems}
                  selected={selected}
                  onToggle={onToggle}
                  onReveal={onReveal}
                />
              ) : null}
            </>
          ) : (
            <StorageItemList
              items={items}
              selected={selected}
              onToggle={onToggle}
              onReveal={onReveal}
            />
          )}
        </div>
      ) : null}
    </div>
  );
}

function ItemSection({
  title,
  items,
  selected,
  onToggle,
  onReveal,
}: {
  title: string;
  items: StorageBreakdownItem[];
  selected: ReadonlySet<string>;
  onToggle: (path: string, checked: boolean) => void;
  onReveal: (path: string) => void;
}) {
  return (
    <div className="storage-breakdown-section">
      <Tag>{title}</Tag>
      <StorageItemList items={items} selected={selected} onToggle={onToggle} onReveal={onReveal} />
    </div>
  );
}
