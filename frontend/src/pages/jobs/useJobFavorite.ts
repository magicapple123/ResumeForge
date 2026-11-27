// SPDX-License-Identifier: Apache-2.0
/**
 * 岗位收藏切换（#41）：乐观更新，**不重拉整表**。
 *
 * 旧实现是「请求成功 → `reload()` 整页列表」：收藏一次要多一轮 `/api/jobs`，还会
 * 让整张表闪一下。这里只把 `favorite / favorited_at / favorited_at_estimated`
 * 三个字段并回内存里的那一行（`JobList` 是瘦身版，整对象替换会丢 `has_description`），
 * 失败再翻回原值。
 */
import { App } from "antd";
import { useCallback } from "react";
import { updateJob } from "../../api/jobs";
import { t } from "../../i18n";
import type { Job } from "../../types";
import type { BatchAction } from "./jobFilterOptions";
import type { JobFavoritePatch } from "./useJobsPageState";

interface Options {
  /** 正在请求中的行：只禁用这一行，防连点（其它行保持可点）。 */
  favoriteJobId: number | null;
  setFavoriteJobId: (jobId: number | null) => void;
  batchAction: BatchAction;
  patchJob: (jobId: number, patch: JobFavoritePatch) => void;
  setDetailJob: (updater: (current: Job | null) => Job | null) => void;
}

export function useJobFavorite({
  favoriteJobId,
  setFavoriteJobId,
  batchAction,
  patchJob,
  setDetailJob,
}: Options) {
  const { message } = App.useApp();
  return useCallback(
    async (job: { id: number; favorite: boolean }) => {
      if (batchAction !== null || favoriteJobId !== null) return;
      const nextFavorite = !job.favorite;
      setFavoriteJobId(job.id);
      patchJob(job.id, { favorite: nextFavorite });
      setDetailJob((current) =>
        current?.id === job.id ? { ...current, favorite: nextFavorite } : current,
      );
      try {
        const updated = await updateJob(job.id, { favorite: nextFavorite });
        patchJob(job.id, {
          favorite: updated.favorite,
          favorited_at: updated.favorited_at,
          favorited_at_estimated: updated.favorited_at_estimated,
        });
        setDetailJob((current) => (current?.id === job.id ? updated : current));
      } catch (err) {
        patchJob(job.id, { favorite: job.favorite });
        setDetailJob((current) =>
          current?.id === job.id ? { ...current, favorite: job.favorite } : current,
        );
        message.error(
          err instanceof Error ? err.message : t("pagesMisc.jobsPage.error.favoriteFailed"),
        );
      } finally {
        setFavoriteJobId(null);
      }
    },
    [batchAction, favoriteJobId, message, patchJob, setDetailJob, setFavoriteJobId],
  );
}
