// SPDX-License-Identifier: Apache-2.0
/** JobsPage 的状态层：筛选/分页/详情 job_id 的 URL 状态化，以及由它驱动的列表查询。 */
import { App } from "antd";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ApiError } from "../../api/client";
import { getJob, listJobs } from "../../api/jobs";
import { useApi } from "../../hooks/useApi";
import {
  DEFAULT_PAGE_SIZE_OPTIONS,
  usePageSizePreference,
} from "../../hooks/usePageSizePreference";
import { t } from "../../i18n";
import type { Job, JobList } from "../../types";
import { DEFAULT_JOB_SORT_STATE, type JobSortState } from "../../utils/jobSort";
import { useJobPositionDeepLink } from "./useJobPositionDeepLink";

/** 岗位广场的每页条数选项（Q1：显式传给分页器，保证存储值一定在选项内）。 */
export const JOB_PAGE_SIZE_OPTIONS = DEFAULT_PAGE_SIZE_OPTIONS;

/** 本模块消费的深链参数（登记在 `utils/deepLinks.ts`，守卫双向比对）。 */
export const DEEP_LINK_PARAMS: readonly string[] = ["job_id", "collect_task_ids"];

export type JobFavoritePatch = Partial<
  Pick<Job, "favorite" | "favorited_at" | "favorited_at_estimated" | "note">
>;

export function useJobsPageState() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { message } = App.useApp();

  // 筛选 / 分页 / 详情的初值从 URL 读：链接可分享、刷新后状态不丢（与 WebFormPage 的
  // URL 化同一模式）。用户改动后由下面的 effect 用 replace 语义写回，不堆历史栈。
  const [keyword, setKeyword] = useState(searchParams.get("keyword") ?? "");
  const [jobType, setJobType] = useState(searchParams.get("job_type") ?? "");
  const [status, setStatus] = useState(searchParams.get("status") ?? "");
  const [sourceKind, setSourceKind] = useState<"" | "collected" | "manual">(() => {
    const raw = searchParams.get("source_kind");
    return raw === "collected" || raw === "manual" ? raw : "";
  });
  const [page, setPage] = useState(Number(searchParams.get("page")) || 1);
  // 每页条数：URL > 本地偏好 > 10（Q1）。URL 写回 effect 保持不变。
  const urlPageSize = Number(searchParams.get("page_size"));
  const [pageSize, setPageSize] = usePageSizePreference({
    scope: "jobs",
    options: JOB_PAGE_SIZE_OPTIONS,
    fallback: 10,
    urlValue: Number.isSafeInteger(urlPageSize) ? urlPageSize : null,
  });
  // 数据完整度筛选（CR-36）：缺公司 + 缺薪资 + 无来源链接。进 URL（?incomplete=1）所以
  // 链接可分享、刷新不丢；判定口径只在后端 `filtered_query` 里，这里只持有一个布尔。
  const [incomplete, setIncomplete] = useState(searchParams.get("incomplete") === "1");
  // 排序（E）：**只存在组件状态里**，不进 URL。离开岗位广场（组件卸载）即恢复默认，
  // 从简历中心回来不会停在上次的排序上；URL 里的 sort/order 也不再被读取。
  // 后端是分页排序的唯一权威——绝不能在前端对本页数据本地排序（分页会错）。
  const [sortState, setSortState] = useState<JobSortState>(DEFAULT_JOB_SORT_STATE);
  /** 换排序一定回到第 1 页：停在第 3 页看"按标题排"的第一批没有意义。 */
  const applySort = useCallback((next: JobSortState) => {
    setSortState(next);
    setPage(1);
  }, []);

  // 详情抽屉的岗位本体与 ?job_id= 的写入/移除绑在同一处；页面里其它逻辑（收藏、批量
  // 操作）通过返回的 setDetailJob 更新它。详情必须是 getJob 的**全量**那份——列表项
  // 已不带 JD 全文（JobList），直接复用会让抽屉空着一份岗位描述。
  const [detailJob, setDetailJob] = useState<Job | null>(null);
  // 已发起过详情请求的 job_id：防止 jobs 重载时重复拉取。用 ref 而不是 state，是因为
  // 它只在 effect 内部被读写，变成 state 会让"清空锁存允许重试"和 effect 依赖互相触发。
  const openedLinkedJobId = useRef<number | null>(null);
  // 详情请求序号：只接受**最后一次**请求的结果。快速 A→B 时，A 的慢响应不能覆盖 B。
  const detailRequestSeq = useRef(0);
  // 显式重试信号：只有用户动作（打开详情）会递增它，effect 因此永远不会自我重触发。
  // 失败时锁存已被清空，这一次递增就是"再试一次"的唯一入口（R2）。
  const [detailRequestTick, setDetailRequestTick] = useState(0);

  const linkedJobId = Number(searchParams.get("job_id")) || null;
  // 进入页面时 URL 里就带着的 job_id（挂载时冻结）：只有深链到达才自动翻页定位，
  // 页内点开一行不重复请求 position、也不闪高亮（那一行本来就在眼前）。
  const [entryJobId] = useState<number | null>(linkedJobId);
  const collectTaskIdsKey = searchParams.get("collect_task_ids") ?? "";
  const collectTaskIds = useMemo(
    () => [
      ...new Set(
        collectTaskIdsKey
          .split(",")
          .map(Number)
          .filter((value) => Number.isInteger(value) && value > 0),
      ),
    ],
    [collectTaskIdsKey],
  );

  const {
    data: jobs,
    loading,
    reload,
    error,
    setData,
  } = useApi(
    () =>
      listJobs({
        keyword,
        job_type: jobType,
        status,
        source_kind: sourceKind || undefined,
        incomplete_only: incomplete || undefined,
        sort: sortState.sort,
        order: sortState.order ?? undefined,
        page,
        page_size: pageSize,
      }),
    [keyword, jobType, status, sourceKind, incomplete, sortState, page, pageSize],
    // 回到前台静默重拉（问题 27a）：岗位列表是第二个开启的列表页。
    { refetchOnFocus: {} },
  );

  // 筛选 / 分页写回 URL（replace 语义）。effect 只依赖这些状态本身，不依赖 searchParams：
  // 写回触发的重渲染里 deps 没变、不会再写，因此不会形成循环重渲染。
  // 其余参数（job_id、collect_task_ids）通过 functional 更新原样保留。
  useEffect(() => {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        const values: [string, string][] = [
          ["keyword", keyword],
          ["job_type", jobType],
          ["status", status],
          ["source_kind", sourceKind],
          ["incomplete", incomplete ? "1" : ""],
          ["page", page > 1 ? String(page) : ""],
          ["page_size", pageSize !== 10 ? String(pageSize) : ""],
          // 排序不进 URL（E）：显式删除，清掉旧链接里残留的 sort/order。
          ["sort", ""],
          ["order", ""],
        ];
        for (const [key, value] of values) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true },
    );
  }, [keyword, jobType, status, sourceKind, incomplete, page, pageSize, setSearchParams]);

  // 详情与 ?job_id= 同步：打开详情只写 URL（可分享/刷新后恢复），岗位本体由下面的
  // effect 统一经 getJob 拉全量——列表项已瘦身（JobList），这里不再直接复用。
  //
  // R2：**不能无条件清空 detailJob**。双击同一行（或重新点开刚看过的岗位）时，清空会
  // 让抽屉空着，而 effect 又因为 job_id 没变、锁存仍是该 id 而不重新拉取——于是详情永远
  // 不出现。只有换成**另一个**岗位时才清空（避免把上一个岗位的内容当成新的显示）。
  const openDetail = useCallback(
    (job: Pick<JobList, "id">) => {
      if (detailJob?.id !== job.id) setDetailJob(null);
      setDetailRequestTick((tick) => tick + 1);
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          next.set("job_id", String(job.id));
          return next;
        },
        { replace: true },
      );
    },
    [detailJob?.id, setSearchParams],
  );

  const closeDetail = useCallback(() => {
    // 作废所有在途请求：关闭之后它们的结果不该再写回抽屉。
    detailRequestSeq.current += 1;
    // 清空锁存，否则再次打开同一个岗位时 effect 会因为 id 相同而跳过拉取。
    openedLinkedJobId.current = null;
    setDetailJob(null);
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete("job_id");
        return next;
      },
      { replace: true },
    );
  }, [setSearchParams]);

  // 从 ?job_id= 恢复详情：统一走 getJob 单取全量（列表项已瘦身，不带 JD 全文）。
  // openedLinkedJobId 标记防止重复拉取（jobs 每次重载都是新对象，没有这个锁存就会重复请求）。
  useEffect(() => {
    if (!linkedJobId || loading) return;
    if (openedLinkedJobId.current === linkedJobId) return;
    openedLinkedJobId.current = linkedJobId;
    const seq = (detailRequestSeq.current += 1);
    void getJob(linkedJobId)
      .then((job) => {
        if (seq !== detailRequestSeq.current) return;
        setDetailJob(job);
      })
      .catch((err) => {
        if (seq !== detailRequestSeq.current) return;
        if (err instanceof ApiError && err.status === 404) {
          // 岗位已被软删：toast 一次并把 job_id 从 URL 去掉。否则每个 jobs 重载都
          // 会重新拉一次、再报一次（锁存在失败分支被清空正是为了"再点一次可重试"）。
          openedLinkedJobId.current = null;
          message.error(t("jobsPage.position.gone"));
          setSearchParams(
            (previous) => {
              const next = new URLSearchParams(previous);
              next.delete("job_id");
              return next;
            },
            { replace: true },
          );
          return;
        }
        // 失败不锁死：清空锁存，用户再点一次这一行（或重新点开）就会重新拉取。
        openedLinkedJobId.current = null;
        message.error(err instanceof Error ? err.message : t("jobsPage.detail.loadFailed"));
      });
  }, [detailRequestTick, jobs, linkedJobId, loading, message, setSearchParams]);

  /** 只合并行内可写字段（收藏与备注；列表项是瘦身版 JobList，整对象替换会丢 has_description）。 */
  const patchJob = useCallback(
    (jobId: number, patch: JobFavoritePatch) => {
      setData((previous) => {
        if (!previous) return { items: [], total: 0 };
        return {
          ...previous,
          items: previous.items.map((item) => (item.id === jobId ? { ...item, ...patch } : item)),
        };
      });
    },
    [setData],
  );

  /** 顶部定位条的「清除筛选并定位」：清空全部筛选并回到第 1 页。 */
  const clearFilters = useCallback(() => {
    setKeyword("");
    setJobType("");
    setStatus("");
    setSourceKind("");
    setIncomplete(false);
    setPage(1);
  }, []);

  const { highlightedJobId, positionMissing, clearFiltersAndLocate } = useJobPositionDeepLink({
    entryJobId,
    detailJobId: detailJob?.id ?? null,
    filters: { keyword, jobType, status, sourceKind, incomplete, sortState, pageSize },
    jobs,
    setPage,
    clearFilters,
  });

  return {
    keyword,
    setKeyword,
    jobType,
    setJobType,
    status,
    setStatus,
    sourceKind,
    setSourceKind,
    incomplete,
    setIncomplete,
    sortState,
    applySort,
    page,
    setPage,
    pageSize,
    setPageSize,
    detailJob,
    setDetailJob,
    openDetail,
    closeDetail,
    patchJob,
    highlightedJobId,
    positionMissing,
    clearFiltersAndLocate,
    collectTaskIdsKey,
    collectTaskIds,
    jobs,
    loading,
    reload,
    error,
  };
}
