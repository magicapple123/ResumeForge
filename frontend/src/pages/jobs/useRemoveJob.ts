// SPDX-License-Identifier: Apache-2.0
/**
 * 岗位广场的单条删除（Q9 从 `JobsPage` 抽出，给它腾出行数预算）。
 *
 * 软删可撤销：删除不再前置确认，Toast 里给 5 秒「撤销」（`useDeleteUndo`）。
 * 行为与原页面内联实现逐字一致：成功后就地从勾选集合移除并刷新列表，失败只提示。
 */
import { useCallback } from "react";
import type { Dispatch, SetStateAction } from "react";
import { App } from "antd";
import { deleteJob } from "../../api/jobs";
import { useDeleteUndo } from "../../features/trash/useDeleteUndo";
import { t } from "../../i18n";

interface Args {
  setSelectedJobIds: Dispatch<SetStateAction<number[]>>;
  onReload: () => void;
}

export function useRemoveJob({ setSelectedJobIds, onReload }: Args) {
  const { message } = App.useApp();
  const deleteUndo = useDeleteUndo();
  return useCallback(
    async (id: number) => {
      try {
        await deleteUndo.run({ type: "job", ids: [id] }, () => deleteJob(id), {
          onRestored: onReload,
        });
        setSelectedJobIds((current) => current.filter((jobId) => jobId !== id));
        onReload();
      } catch (err) {
        message.error(
          err instanceof Error ? err.message : t("pagesMisc.jobsPage.error.deleteFailed"),
        );
      }
    },
    [deleteUndo, message, onReload, setSelectedJobIds],
  );
}
