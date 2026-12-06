// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历面板的取数与动作（第 21 条）：列表 / 上传 / 删除。
 *
 * 为什么单独一个 feature hook：面板（列表 + 空态 + 操作）与上传弹窗都要"上传成功后
 * 刷新列表"，把这份状态留在两个组件里会出现两份 loading、两次刷新和两种失败提示。
 * 这里只做**取数与动作**，Toast 文案与跳转由组件决定（同一动作在不同入口措辞不同）。
 *
 * 删除是软删（进回收站），所以这里只负责调 delete 接口；"撤销"由面板用
 * `restoreTrashItem` 提供——恢复是回收站的语义，不属于本 hook。
 *
 * **分页与排序（T09）都在服务端**：列表一次只取 `page_size` 条（默认 20，可选 10/20/50），
 * 排序下推 SQL。之前的 `PAGE_SIZE = 100` + `pagination={false}` 是"外部简历只有几份"的
 * 假设，一旦用户攒到 100 份以上，第 101 份起就永远看不见（也不会报错，只是"少了几份"）；
 * 而前端排序只能排到当页，翻页就露馅。页码 / 条数 / 排序都进请求参数，翻页只换数据。
 *
 * **组级分页（2026-12-04 #2）**：请求固定带 `group=job`——同岗位至少两份有效文件时由
 * 服务端合成一条组头，分页按「组 + 独立文件」的**顶层条目**算（`topTotal`），
 * `total` 仍是命中的文件数。把分组放在服务端而不是浏览器，是为了让排序与分页口径一致，
 * 也避免一次搜索把上千行拉进内存。
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  deleteExternalResume,
  listExternalResumes,
  uploadExternalResume,
} from "../../api/externalResumes";
import type {
  ExternalResumeDetail,
  ExternalResumeItem,
  ExternalResumeSortKey,
  ExternalResumeSortOrder,
  ExternalResumeUnit,
} from "../../api/externalResumes";
import { useApi } from "../../hooks/useApi";
import { usePageSizePreference } from "../../hooks/usePageSizePreference";
import { fileUnit, flattenUnits } from "./externalResumeUnits";

/**
 * 每页条数。
 *
 * 20 与简历中心内部列表、岗位广场同口径：外部简历是"用户手动上传的几份"，20 条一屏
 * 已经够看。分页器常驻、条数可选（10 / 20 / 50），与内部简历列表一致——`MAX_PAGE_SIZE`
 * 是后端 `page_size` 的上限（100），URL 里超过它的值一律回落默认，不发给后端换 422。
 */
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;
export const PAGE_SIZE_OPTIONS: readonly number[] = [10, 20, 50];

/** 默认排序：最近上传在前（与后端缺省值 `created_at desc` 一致）。 */
export const DEFAULT_SORT_KEY: ExternalResumeSortKey = "created_at";
export const DEFAULT_SORT_ORDER: ExternalResumeSortOrder = "desc";

export interface ExternalResumeUploadOptions {
  name?: string;
  jobId?: number | null;
}

export interface ExternalResumeFilters {
  keyword?: string;
  jobId?: number;
  /** 服务端排序字段；缺省 `created_at`（不传即后端默认）。 */
  sort?: ExternalResumeSortKey;
  /** 服务端排序方向；缺省 `desc`。 */
  order?: ExternalResumeSortOrder;
}

/** #36 分页种子：URL `?page=N` 刷新 / 分享后落在原页；非法值回落第 1 页。 */
function pageSeedFromUrl(): number {
  if (typeof window === "undefined") return 1;
  const parsed = Number(new URLSearchParams(window.location.search).get("page"));
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : 1;
}

/**
 * 每页条数种子：URL `?page_size=N`。这里只判「是不是正整数」，**是否在选项内**交给
 * `usePageSizePreference` 统一校验（Q1：URL > 本地偏好 > 20）。
 */
function pageSizeSeedFromUrl(): number | null {
  if (typeof window === "undefined") return null;
  const raw = new URLSearchParams(window.location.search).get("page_size");
  if (raw === null) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : null;
}

export interface ExternalResumesApi {
  items: ExternalResumeItem[];
  /** 本页的顶层条目（组头 + 独立文件），按服务端顺序；旧响应没带 `units` 时按单文件兜底。 */
  units: ExternalResumeUnit[];
  /** 命中文件总数（分页器旁边那句「共 N 份」）。 */
  total: number;
  /** 顶层条目总数（分页器按它翻页）。 */
  topTotal: number;
  loading: boolean;
  error: string;
  /** 当前页（1 基）。删到当前页空了由调用方夹取，见面板的 `useEffect`。 */
  page: number;
  /** 每页条数（用户可从 10 / 20 / 50 里选）；写进请求的 `page_size`。 */
  pageSize: number;
  setPage: (page: number) => void;
  /** 改每页条数**同时回第 1 页**：停在"第 3 页 + 新条数"会让这页看起来是空的。 */
  setPageSize: (pageSize: number) => void;
  reload: () => Promise<void>;
  /** 就地补丁某一行（不重取列表）：收藏这类"标记位"切换用，避免整表重载。 */
  patchItem: (id: number, patch: Partial<ExternalResumeItem>) => void;
  uploading: boolean;
  upload: (file: File, options?: ExternalResumeUploadOptions) => Promise<ExternalResumeDetail>;
  remove: (id: number) => Promise<void>;
  /** 批量软删：没有批量端点，逐条 `allSettled` 后只刷新一次列表。 */
  removeMany: (ids: number[]) => Promise<{ deleted: number; failed: number }>;
}

export function useExternalResumes({
  keyword = "",
  jobId,
  sort = DEFAULT_SORT_KEY,
  order = DEFAULT_SORT_ORDER,
}: ExternalResumeFilters = {}): ExternalResumesApi {
  const [page, setPage] = useState(pageSeedFromUrl);
  const [pageSize, setPageSizePreference] = usePageSizePreference({
    scope: "externalResumes",
    options: PAGE_SIZE_OPTIONS,
    fallback: DEFAULT_PAGE_SIZE,
    urlValue: pageSizeSeedFromUrl(),
  });

  /**
   * 改每页条数必须**同时回第 1 页**：否则"第 3 页 + 新条数"会落到一页空集上。
   * 非法值（不在 10 / 20 / 50 内）由 hook 忽略。
   */
  const setPageSize = useCallback(
    (next: number) => {
      setPageSizePreference(next);
      setPage(1);
    },
    [setPageSizePreference],
  );

  /**
   * 筛选或排序一变就回第一页。
   *
   * 不回第一页的后果是"搜出 0 条"：用户在别处翻到第 3 页，再改关键词，服务端返回的
   * 是"第 3 页的空集"，界面看起来像搜索没结果。`setPage` 传函数形式，已经是 1 时
   * 不产生新状态（否则每次改筛选都会多一次空刷新）。
   */
  useEffect(() => {
    setPage(1);
  }, [keyword, jobId, sort, order]);

  const listing = useApi(
    () =>
      listExternalResumes({
        keyword: keyword.trim() || undefined,
        job_id: jobId,
        page,
        page_size: pageSize,
        sort,
        order,
        // 组级分页：同岗位收拢 + 顶层条目分页（2026-12-04 #2）。
        group: "job",
      }),
    [keyword, jobId, page, pageSize, sort, order],
  );
  const { reload, setData } = listing;
  const [uploading, setUploading] = useState(false);

  /**
   * 顶层条目：优先用服务端下发的 `units`（组头带总份数、命中份数、最近更新摘要）；
   * 没有这个字段时（旧响应 / 测试夹具）按"一份文件一条"兜底，界面退化成原平铺观感，
   * 不会白屏。
   */
  const units = useMemo<ExternalResumeUnit[]>(() => {
    const raw = listing.data?.units;
    if (raw && raw.length > 0) return raw;
    return (listing.data?.items ?? []).map(fileUnit);
  }, [listing.data]);
  const items = useMemo(() => flattenUnits(units), [units]);

  const total = listing.data?.total ?? 0;
  const topTotal = listing.data?.top_total ?? total;
  const loaded = items.length;

  /**
   * 页码夹取：把当前页删空之后停在「第 3 页 · 0 条」是最难解释的空态——用户会以为
   * 简历全没了。这里在"当页 0 条、但总数不为 0"时退回最后一页。
   *
   * 三个守卫都必要：`loading` 期间 `items` 一定是空的（会把正常翻页打回上一页）；
   * `total === 0` 是真的删光了（该走空态，不该翻页）；`page > lastPage` 才动手
   * （否则平局时会无限 setState）。**页数是按顶层条目算的**（组级分页），用文件总数
   * 算会把"7 份简历收成 3 条"的页数算多。
   */
  useEffect(() => {
    if (listing.loading || loaded > 0 || topTotal === 0 || page === 1) return;
    const lastPage = Math.max(1, Math.ceil(topTotal / pageSize));
    if (page > lastPage) setPage(lastPage);
  }, [listing.loading, loaded, topTotal, page, pageSize]);

  const upload = useCallback(
    async (file: File, options: ExternalResumeUploadOptions = {}) => {
      setUploading(true);
      try {
        const record = await uploadExternalResume(file, {
          name: options.name,
          jobId: options.jobId ?? null,
        });
        await reload();
        return record;
      } finally {
        setUploading(false);
      }
    },
    [reload],
  );

  const remove = useCallback(
    async (id: number) => {
      await deleteExternalResume(id);
      await reload();
    },
    [reload],
  );

  /**
   * 批量软删：后端**没有**批量端点（外部简历是一次传一份的私人文件），所以逐条删。
   *
   * 用 `allSettled` 而不是 `all`：一份失败不该让已经删掉的那些"看起来没删"
   * （列表里它们真的没了），返回值把成功/失败分开报，调用方据此给出不同提示。
   * 列表只刷新一次——每条都刷会把整页翻十遍。
   */
  const removeMany = useCallback(
    async (ids: number[]) => {
      const results = await Promise.allSettled(ids.map((id) => deleteExternalResume(id)));
      const deleted = results.filter((result) => result.status === "fulfilled").length;
      await reload();
      return { deleted, failed: results.length - deleted };
    },
    [reload],
  );

  /**
   * 就地补丁一行（#33）：收藏切换这类"只改标记位"的动作，乐观更新本地这一条即可，
   * 不重取整表；失败由调用方再补丁回滚。`setData` 引用稳定（useApi 内 `useCallback`）。
   *
   * 组级分页下这条文件同时出现在 `units[].files` 与平铺的 `items` 里：两处都要补，
   * 否则组内那一行还显示旧的星标，而平铺用的那一份已经变了。
   *
   * **组头的聚合星标也要跟着变**（2026-12-04 用户反馈）：`unit.favorite_count` 是后端
   * 按**全量**文件算的，不能拿当前 `unit.files` 重数——搜索态下 `files` 只剩命中的那几份，
   * 重数会把"共 N 份中已收藏 M 份"数小。这里按**增量**调整：只在这一份的收藏位真的翻转时
   * ±1，其它字段的补丁不动聚合值。
   */
  const patchItem = useCallback(
    (id: number, patch: Partial<ExternalResumeItem>) => {
      const apply = (files: ExternalResumeItem[]) =>
        files.map((item) => (item.id === id ? { ...item, ...patch } : item));
      setData((prev) =>
        prev
          ? {
              ...prev,
              items: apply(prev.items),
              units: prev.units?.map((unit) => {
                const target = unit.files.find((item) => item.id === id);
                const nextFavorite = patch.favorite;
                const flipped =
                  target !== undefined &&
                  nextFavorite !== undefined &&
                  Boolean(target.favorite) !== Boolean(nextFavorite);
                const favoriteCount = Math.max(
                  0,
                  (unit.favorite_count ?? 0) + (flipped ? (nextFavorite ? 1 : -1) : 0),
                );
                return { ...unit, files: apply(unit.files), favorite_count: favoriteCount };
              }),
            }
          : prev,
      );
    },
    [setData],
  );

  return {
    items,
    units,
    total,
    topTotal,
    loading: listing.loading,
    error: listing.error,
    page,
    pageSize,
    setPage,
    setPageSize,
    reload,
    patchItem,
    uploading,
    upload,
    remove,
    removeMany,
  };
}
