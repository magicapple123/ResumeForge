// SPDX-License-Identifier: Apache-2.0
/**
 * 旧版「按保留期清理」弹窗（R19）：超期备份 / 日志先预览、按类别与逐文件勾选，
 * 执行后只移到清理区，永不硬删。
 *
 * 从 StorageStatsCard 拆出（#19 拆分）：本组件自管预览 / 勾选 / 执行状态，对外只留
 * `onChanged`（一次清理成功后由父级刷新总量）。
 */
import { DeleteOutlined, FolderOpenOutlined } from "@ant-design/icons";
import { Alert, App, Button, Checkbox, Modal, Select, Space, Typography } from "antd";
import { useState } from "react";
import {
  previewCleanup,
  revealCleanupFile,
  runCleanup,
  type CleanupCategoryKey,
  type CleanupPlan,
} from "../../api/storage";
import { formatErrorGuidance } from "../../api/errorGuidance";
import { storageCategoryLabel } from "./storageLabels";
import { formatBytes } from "../../utils/format";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

const CLEANUP_DAY_OPTIONS = [7, 30, 90, 180, 365];
const DEFAULT_CLEANUP_DAYS = 30;
const RECENT_BACKUPS_HINT_KEY = "storageStats.recentBackupsHint";
const CANDIDATE_PREVIEW_LIMIT = 20;

interface StorageCleanupDialogProps {
  /** 一次清理成功后回调：父级据此重拉总量统计。 */
  onChanged: () => void;
}

export default function StorageCleanupDialog({ onChanged }: StorageCleanupDialogProps) {
  useLocale();
  const { message, modal } = App.useApp();
  const [open, setOpen] = useState(false);
  const [plan, setPlan] = useState<CleanupPlan | null>(null);
  const [days, setDays] = useState(DEFAULT_CLEANUP_DAYS);
  const [selectedCategories, setSelectedCategories] = useState<CleanupCategoryKey[]>([]);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [running, setRunning] = useState(false);

  const applyPlan = (next: CleanupPlan) => {
    setPlan(next);
    setSelectedPaths(new Set(next.candidates.map((item) => item.path)));
  };

  const openPreview = async () => {
    try {
      const next = await previewCleanup(days);
      if (next.totals.files === 0) {
        message.success(t("storageStats.cleanup.nothing", { days }));
        return;
      }
      setSelectedCategories(next.categories.map((item) => item.key));
      applyPlan(next);
      setOpen(true);
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("storageStats.cleanup.planFailed"));
    }
  };

  const refreshPlan = async (nextDays: number, categories: CleanupCategoryKey[]) => {
    try {
      applyPlan(await previewCleanup(nextDays, categories));
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("storageStats.cleanup.planFailed"));
    }
  };

  const applyCategories = async (next: CleanupCategoryKey[]) => {
    setSelectedCategories(next);
    await refreshPlan(days, next);
  };

  const changeDays = async (next: number) => {
    setDays(next);
    await refreshPlan(next, selectedCategories);
  };

  const togglePath = (path: string, checked: boolean) => {
    setSelectedPaths((previous) => {
      const next = new Set(previous);
      if (checked) next.add(path);
      else next.delete(path);
      return next;
    });
  };

  const revealCandidate = async (path: string) => {
    try {
      await revealCleanupFile(path);
    } catch (err) {
      message.error(formatErrorGuidance(err, t("materials.files.toast.revealFailed")));
    }
  };

  const confirmCleanup = async () => {
    if (running) return;
    setRunning(true);
    try {
      const result = await runCleanup(days, selectedCategories, [...selectedPaths]);
      setOpen(false);
      const failed = result.failed.length;
      modal.success({
        title: t("storageStats.cleanup.done.title", { count: result.moved }),
        content: (
          <Space orientation="vertical" size={4} style={{ width: "100%" }}>
            <span>
              {t("storageStats.cleanup.done.freed", { size: formatBytes(result.freed_bytes) })}
            </span>
            <span>
              {t("storageStats.cleanup.done.kept", {
                hint: t(RECENT_BACKUPS_HINT_KEY),
                count: result.skipped.length,
              })}
            </span>
            {failed > 0 ? (
              <span>{t("storageStats.cleanup.done.busy", { count: failed })}</span>
            ) : null}
          </Space>
        ),
      });
      onChanged();
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("storageStats.cleanup.failed"));
    } finally {
      setRunning(false);
    }
  };

  const listed = plan?.candidates ?? [];
  const selectedSize = listed.reduce(
    (total, item) => (selectedPaths.has(item.path) ? total + item.size : total),
    0,
  );
  const allSelected = listed.length > 0 && listed.every((item) => selectedPaths.has(item.path));

  return (
    <>
      <Button size="small" icon={<DeleteOutlined />} onClick={() => void openPreview()}>
        {t("storageStats.cleanup.action")}
      </Button>
      <Modal
        title={t("storageStats.cleanup.title")}
        open={open}
        okText={
          plan
            ? t("storageStats.cleanup.okCount", { count: selectedPaths.size })
            : t("storageStats.cleanup.ok")
        }
        cancelText={t("common.action.cancel")}
        confirmLoading={running}
        okButtonProps={{ disabled: selectedPaths.size === 0 }}
        onOk={() => void confirmCleanup()}
        onCancel={() => setOpen(false)}
        styles={{ body: { maxHeight: "var(--rf-modal-body-max-h)", overflowY: "auto" } }}
        width="min(640px, 94vw)"
      >
        {plan ? (
          <Space orientation="vertical" size={8} style={{ width: "100%" }}>
            <Alert
              type="info"
              showIcon
              title={t("storageStats.cleanup.plan.title", {
                days: plan.older_than_days,
                size: formatBytes(plan.totals.bytes),
                count: plan.totals.files,
              })}
              description={t("storageStats.cleanup.plan.description")}
            />
            <Typography.Text type="secondary">
              {t("storageStats.cleanup.plan.kept", {
                hint: t(RECENT_BACKUPS_HINT_KEY),
                count: plan.skipped.length,
              })}
            </Typography.Text>
            <Space wrap size={8}>
              <Typography.Text>{t("storageStats.cleanup.days.prefix")}</Typography.Text>
              <Select
                size="small"
                style={{ width: 96 }}
                value={days}
                onChange={(next) => void changeDays(next)}
                options={CLEANUP_DAY_OPTIONS.map((option) => ({
                  value: option,
                  label: t("storageStats.cleanup.days.option", { count: option }),
                }))}
              />
              <Typography.Text type="secondary">
                {t("storageStats.cleanup.days.suffix")}
              </Typography.Text>
            </Space>
            <Checkbox.Group
              value={selectedCategories}
              onChange={(values) =>
                void applyCategories(values.map(String) as CleanupCategoryKey[])
              }
              style={{ width: "100%" }}
            >
              <Space orientation="vertical" size={4} style={{ width: "100%" }}>
                {plan.categories.map((category) => {
                  const stat = plan.by_category[category.key];
                  return (
                    <Checkbox key={category.key} value={category.key}>
                      <span>{storageCategoryLabel(category)}</span>
                      <Typography.Text type="secondary">
                        {` ${t("storageStats.category.files", {
                          files: stat?.files ?? 0,
                          size: formatBytes(stat?.bytes ?? 0),
                        })}`}
                      </Typography.Text>
                    </Checkbox>
                  );
                })}
              </Space>
            </Checkbox.Group>
            <div className="cleanup-candidate-head">
              <Typography.Text>
                {t("storageStats.cleanup.selected.summary", {
                  count: selectedPaths.size,
                  size: formatBytes(selectedSize),
                })}
              </Typography.Text>
              <Space size={4}>
                <Button
                  size="small"
                  type="link"
                  onClick={() => setSelectedPaths(new Set(listed.map((item) => item.path)))}
                  disabled={allSelected}
                >
                  {t("storageStats.cleanup.select.all")}
                </Button>
                <Button
                  size="small"
                  type="link"
                  onClick={() => setSelectedPaths(new Set())}
                  disabled={selectedPaths.size === 0}
                >
                  {t("storageStats.cleanup.select.none")}
                </Button>
              </Space>
            </div>
            <div className="cleanup-candidate-list">
              {listed.slice(0, CANDIDATE_PREVIEW_LIMIT).map((item) => (
                <label key={item.path} className="cleanup-candidate-row">
                  <Checkbox
                    checked={selectedPaths.has(item.path)}
                    onChange={(event) => togglePath(item.path, event.target.checked)}
                  />
                  <span className="cleanup-candidate-name" title={item.path}>
                    {item.label}·{item.path}
                  </span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <Typography.Text type="secondary">{formatBytes(item.size)}</Typography.Text>
                    <Button
                      size="small"
                      type="text"
                      icon={<FolderOpenOutlined />}
                      aria-label={t("materials.files.action.openFolder")}
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        void revealCandidate(item.path);
                      }}
                    />
                  </span>
                </label>
              ))}
              {listed.length > CANDIDATE_PREVIEW_LIMIT ? (
                <Typography.Text type="secondary">
                  {t("storageStats.cleanup.more", {
                    count: listed.length - CANDIDATE_PREVIEW_LIMIT,
                  })}
                </Typography.Text>
              ) : null}
            </div>
          </Space>
        ) : null}
      </Modal>
    </>
  );
}
