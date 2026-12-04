// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历的批量删除（从 `ExternalResumePanel` 抽出，2026-12-04）。
 *
 * 抽出的原因只是行数：面板贴着 500 行硬线，而"确认 → 逐条删 → 三种结果提示"这一整段
 * 与列表结构无关。行为一字未改：
 *
 * - **先确认再删**（一次删十几份，误点的代价远大于一次点击）；
 * - 确认弹窗写清「进回收站可恢复」——批量场景**不叠** 5 秒撤销条（十几份的撤销条会
 *   盖住列表，而且"全部恢复"的语义在 Toast 里放不下）；
 * - 部分失败要同时说两个数字：假装全成功会让用户以为列表刷新出了问题。
 */
import { App } from "antd";
import { useCallback, useMemo } from "react";
import type { RowActionItem } from "../../components/common/RowActions";
import type { BatchSelection } from "../../hooks/useBatchSelection";
import { useToast } from "../../hooks/useToast";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

export interface ExternalBatchDeleteApi {
  /** 弹确认框并执行；确认后逐条调接口，只刷新一次列表。 */
  confirmBatchDelete: () => void;
  /** 多选态的整行右键菜单项（目前只有「删除所选」）。 */
  batchActions: RowActionItem[];
}

export function useExternalBatchDelete({
  batch,
  removeMany,
}: {
  batch: BatchSelection<number>;
  removeMany: (ids: number[]) => Promise<{ deleted: number; failed: number }>;
}): ExternalBatchDeleteApi {
  useLocale();
  const toast = useToast();
  const { message, modal } = App.useApp();

  const confirmBatchDelete = useCallback(() => {
    if (batch.selectedCount === 0) return;
    const ids = [...batch.selectedIds];
    modal.confirm({
      title: t("resumesPage.external.batchDelete.title", { count: ids.length }),
      content: t("common.note.trashRecovery"),
      okText: t("common.action.delete"),
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          const { deleted, failed } = await removeMany(ids);
          if (failed === 0) {
            toast.success(t("resumesPage.external.batchDelete.done", { count: deleted }));
          } else if (deleted > 0) {
            toast.warning(t("resumesPage.external.batchDelete.partial", { done: deleted, failed }));
          } else {
            toast.error(t("resumesPage.external.batchDelete.failed"));
          }
        } catch (err) {
          message.error(
            err instanceof Error ? err.message : t("resumesPage.external.batchDelete.failed"),
          );
        } finally {
          batch.exitSelecting();
        }
      },
    });
  }, [batch, message, modal, removeMany, toast]);

  const batchActions = useMemo<RowActionItem[]>(
    () => [
      {
        key: "batch_delete",
        label: t("common.batchBar.deleteSelected"),
        danger: true,
        onClick: confirmBatchDelete,
      },
    ],
    [confirmBatchDelete],
  );

  return { confirmBatchDelete, batchActions };
}
