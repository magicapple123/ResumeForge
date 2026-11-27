// SPDX-License-Identifier: Apache-2.0
/**
 * `?job_id=N` 深链的**列表定位**（整改 #38）。
 *
 * 深链原先只开详情抽屉，列表停在用户上次的页码/筛选上——目标行根本不在眼前。
 * 这里补上"详情到手 → 反查名次 → 翻到那一页 → 滚到中间并高亮 2 秒"。
 *
 * ## 只给"进入页面时 URL 里就带着的 job_id"定位
 *
 * 页内点开一行也会把 `job_id` 写进 URL（详情可分享），但那一行本来就在眼前，
 * 再发一次 position 请求、再闪一次高亮只是噪音。`entryJobId` 在挂载时冻结。
 *
 * ## 被筛选排除 / 已删是两条不同的分支
 *
 * - `null`（被当前筛选排除）→ 顶部定位条 +「清除筛选并定位」；
 * - 详情 404（已软删）→ 由 `useJobsPageState` 负责 toast 并删掉 `job_id`，
 *   这里拿不到详情就不会发起 position 请求，也不会反复报错。
 *
 * 定位只做一次：StrictMode 的"effect 跑两遍"靠**成功之后**才占位的 ref 兼容
 * （与 `useTrackerTrackFocus` 同一套写法，见那里的注释）。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Page } from "../../types";
import type { JobList } from "../../types";
import type { JobSortState } from "../../utils/jobSort";
import { getJobPosition } from "./jobPositionApi";

/** 高亮保留时长：与投递进度的 `?track=` 深链保持一致。 */
export const JOB_POSITION_HIGHLIGHT_MS = 2000;

export interface JobPositionFilters {
  keyword: string;
  jobType: string;
  status: string;
  sourceKind: "" | "collected" | "manual";
  incomplete: boolean;
  sortState: JobSortState;
  pageSize: number;
}

interface Options {
  /** 进入页面时 URL 里的 `job_id`（挂载时冻结）；页内点开的行不参与定位。 */
  entryJobId: number | null;
  /** 详情是否已经到手（`getJob` 成功）；null 表示还没拿到/已被删。 */
  detailJobId: number | null;
  filters: JobPositionFilters;
  jobs: Page<JobList> | undefined;
  setPage: (page: number) => void;
  /** 清空全部筛选并回到第 1 页（定位条上的动作）。 */
  clearFilters: () => void;
}

interface Result {
  /** 当前要高亮的行 id（2 秒后自动清空）。 */
  highlightedJobId: number | null;
  /** 目标岗位不在当前筛选结果里：显示顶部定位条。 */
  positionMissing: boolean;
  /** 清空筛选后重新定位一次。 */
  clearFiltersAndLocate: () => void;
}

export function useJobPositionDeepLink({
  entryJobId,
  detailJobId,
  filters,
  jobs,
  setPage,
  clearFilters,
}: Options): Result {
  const [highlightedJobId, setHighlightedJobId] = useState<number | null>(null);
  const [positionMissing, setPositionMissing] = useState(false);
  // 名次已算过（成功拿到结果才占位：StrictMode 第二次 effect 能重新请求）。
  const resolvedFor = useRef<number | null>(null);
  // 已经点亮过的行 id：高亮到点清空后，jobs 每次重载不能再把它点亮回来。
  const appliedFor = useRef<number | null>(null);
  // 名次已知、但还没有滚过去的行（等 jobs 里真的出现它）。
  const [pendingJobId, setPendingJobId] = useState<number | null>(null);
  // 「清除筛选并定位」的重试信号（effect 不会自我重触发）。
  const [locateTick, setLocateTick] = useState(0);

  const { keyword, jobType, status, sourceKind, incomplete, sortState, pageSize } = filters;

  // 这两段的 setState 等的是**外部数据**（position 请求的响应 / 分页列表的到达），
  // 没有更早的时机可以算——与 `useTrackerTrackFocus` 同一条豁免理由。
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (entryJobId === null) {
      resolvedFor.current = null;
      appliedFor.current = null;
      setPendingJobId(null);
      setPositionMissing(false);
      return;
    }
    // 详情还没到手（或详情 404 已被处理）→ 不猜、不提前请求。
    if (detailJobId !== entryJobId) return;
    if (resolvedFor.current === entryJobId) return;
    let cancelled = false;
    void getJobPosition(entryJobId, {
      keyword,
      job_type: jobType,
      status,
      source_kind: sourceKind || undefined,
      incomplete_only: incomplete || undefined,
      sort: sortState.sort,
      order: sortState.order ?? undefined,
      page_size: pageSize,
    })
      .then((result) => {
        if (cancelled) return;
        resolvedFor.current = entryJobId;
        if (!result) {
          setPositionMissing(true);
          return;
        }
        setPositionMissing(false);
        setPendingJobId(entryJobId);
        setPage(result.page);
      })
      .catch(() => {
        // 定位失败不阻塞详情：列表照常可用，只是不自动翻页。
      });
    return () => {
      cancelled = true;
    };
  }, [
    entryJobId,
    detailJobId,
    locateTick,
    keyword,
    jobType,
    status,
    sourceKind,
    incomplete,
    sortState,
    pageSize,
    setPage,
  ]);

  // 名次已知且这一行已经随分页到位：点亮并滚到视口中间。
  useEffect(() => {
    if (pendingJobId === null) return;
    if (appliedFor.current === pendingJobId) return;
    if (!jobs?.items.some((item) => item.id === pendingJobId)) return;
    appliedFor.current = pendingJobId;
    setPendingJobId(null);
    setHighlightedJobId(pendingJobId);
  }, [pendingJobId, jobs]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // 滚动 + 到点摘掉高亮（卸载时清 timer，不留一个 2 秒后炸的 setState）。
  useEffect(() => {
    if (highlightedJobId === null) return;
    const node = document.querySelector<HTMLElement>(`[data-row-key="${highlightedJobId}"]`);
    // jsdom 没有 scrollIntoView：类型上存在，运行时可能缺失。
    if (node && typeof node.scrollIntoView === "function") {
      node.scrollIntoView({ block: "center" });
    }
    const timer = setTimeout(() => setHighlightedJobId(null), JOB_POSITION_HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [highlightedJobId]);

  const clearFiltersAndLocate = useCallback(() => {
    resolvedFor.current = null;
    appliedFor.current = null;
    setPendingJobId(null);
    setPositionMissing(false);
    clearFilters();
    setLocateTick((tick) => tick + 1);
  }, [clearFilters]);

  return { highlightedJobId, positionMissing, clearFiltersAndLocate };
}
