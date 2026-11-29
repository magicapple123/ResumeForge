// SPDX-License-Identifier: Apache-2.0
/**
 * 存储占用卡（RF-25 / #19）：数据目录各分项的体积概览，可展开看细分条目。
 *
 * 本文件只留数据钩子与布局；细分条目行见 `StorageCategoryRow` / `StorageItemList`，
 * 旧版按保留期清理弹窗见 `StorageCleanupDialog`。
 *
 * 删除口径：勾选条目「移入清理区」（可找回，不硬删）；顶部「清空清理区」是显式
 * 彻底释放；浏览器只清缓存，登录态只读；数据集与未分类条目不提供删除入口。
 */
import { ReloadOutlined, DeleteOutlined } from "@ant-design/icons";
import { App, Button, Card, Space, Typography } from "antd";
import { useCallback, useEffect, useState } from "react";
import {
  clearBrowserCache,
  deleteStoragePaths,
  getStorageStats,
  purgeStorageTrash,
  revealCleanupFile,
  type BrowserCacheKind,
  type StorageStats,
} from "../../api/storage";
import { formatErrorGuidance } from "../../api/errorGuidance";
import LoadingBlock from "../../components/common/LoadingBlock";
import ErrorState from "../../components/common/ErrorState";
import StorageCategoryRow from "./StorageCategoryRow";
import StorageCleanupDialog from "./StorageCleanupDialog";
import { formatBytes } from "../../utils/format";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

export default function StorageStatsCard() {
  useLocale();
  const { message, modal } = App.useApp();
  const [stats, setStats] = useState<StorageStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [moving, setMoving] = useState(false);
  const [purging, setPurging] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setStats(await getStorageStats());
    } catch (err) {
      setError(err instanceof Error ? err.message : t("storageStats.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // 与设置页其它卡片同一写法：首屏取数放到微任务里，避免在 effect 里同步 setState
    // （react-hooks/set-state-in-effect）。
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void load();
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const togglePath = (path: string, checked: boolean) => {
    setSelectedPaths((previous) => {
      const next = new Set(previous);
      if (checked) next.add(path);
      else next.delete(path);
      return next;
    });
  };

  const reveal = async (path: string) => {
    try {
      await revealCleanupFile(path);
    } catch (err) {
      message.error(formatErrorGuidance(err, t("materials.files.toast.revealFailed")));
    }
  };

  const clearCache = async (kind: BrowserCacheKind) => {
    try {
      await clearBrowserCache(kind);
      message.success(t("storageStats.action.clearCache"));
      void load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("storageStats.cache.busy"));
    }
  };

  const confirmMove = () => {
    if (selectedPaths.size === 0) return;
    modal.confirm({
      title: t("storageStats.confirm.move.title"),
      content: t("storageStats.confirm.move.body", { count: selectedPaths.size }),
      okText: t("storageStats.action.moveToTrash"),
      cancelText: t("common.action.cancel"),
      onOk: async () => {
        setMoving(true);
        try {
          const result = await deleteStoragePaths([...selectedPaths]);
          message.success(t("storageStats.move.done", { count: result.moved.length }));
          if (result.failed.length > 0) {
            message.warning(t("storageStats.cleanup.done.busy", { count: result.failed.length }));
          }
          setSelectedPaths(new Set());
          void load();
        } catch (err) {
          message.error(err instanceof Error ? err.message : t("storageStats.cleanup.failed"));
        } finally {
          setMoving(false);
        }
      },
    });
  };

  const confirmPurge = () => {
    modal.confirm({
      title: t("storageStats.confirm.purge.title"),
      content: t("storageStats.confirm.purge.body"),
      okText: t("storageStats.action.purgeTrash"),
      okButtonProps: { danger: true },
      cancelText: t("common.action.cancel"),
      onOk: async () => {
        setPurging(true);
        try {
          await purgeStorageTrash();
          message.success(t("storageStats.purge.done"));
          void load();
        } catch (err) {
          message.error(err instanceof Error ? err.message : t("storageStats.cleanup.failed"));
        } finally {
          setPurging(false);
        }
      },
    });
  };

  const top = stats
    ? [...stats.items]
        .sort((a, b) => b.size_bytes - a.size_bytes)
        .filter((item) => item.size_bytes > 0)
    : [];

  return (
    <Card
      title={t("storageStats.title")}
      className="settings-card"
      extra={
        <Space size={4}>
          <Button
            size="small"
            icon={<DeleteOutlined />}
            loading={purging}
            onClick={() => void confirmPurge()}
          >
            {t("storageStats.action.purgeTrash")}
          </Button>
          <StorageCleanupDialog onChanged={load} />
          <Button
            size="small"
            type="text"
            icon={<ReloadOutlined />}
            onClick={() => void load()}
            aria-label={t("storageStats.refresh.aria")}
          />
        </Space>
      }
    >
      {loading ? (
        <LoadingBlock />
      ) : error ? (
        <ErrorState description={error} onRetry={() => void load()} retrying={loading} />
      ) : stats ? (
        <Space orientation="vertical" style={{ width: "100%" }} size={8}>
          <Typography.Text type="secondary">
            {t("storageStats.summary", {
              size: formatBytes(stats.total_bytes),
              count: stats.total_file_count,
            })}
          </Typography.Text>
          {top.length > 0 ? (
            <Space orientation="vertical" size={4} style={{ width: "100%" }}>
              {top.map((item) => (
                <StorageCategoryRow
                  key={item.key}
                  item={item}
                  selected={selectedPaths}
                  onToggle={togglePath}
                  onReveal={reveal}
                  onClearCache={clearCache}
                />
              ))}
            </Space>
          ) : (
            <Typography.Text type="secondary">{t("storageStats.empty")}</Typography.Text>
          )}
          {selectedPaths.size > 0 ? (
            <Space style={{ width: "100%", justifyContent: "flex-end" }} size={8}>
              <Button disabled={moving} onClick={() => void confirmMove()}>
                {t("storageStats.action.moveToTrash")}
              </Button>
            </Space>
          ) : null}
        </Space>
      ) : null}
    </Card>
  );
}
