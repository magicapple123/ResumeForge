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
 */
import { useCallback, useEffect, useState } from "react";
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
} from "../../api/externalResumes";
import { useApi } from "../../hooks/useApi";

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

/** 每页条数种子：URL `?page_size=N`；非整数 / 小于 1 / 超过上限一律回落默认。 */
function pageSizeSeedFromUrl(): number {
  if (typeof window === "undefined") return DEFAULT_PAGE_SIZE;
  const parsed = Number(new URLSearchParams(window.location.search).get("page_size"));
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= MAX_PAGE_SIZE
    ? parsed
    : DEFAULT_PAGE_SIZE;
}

export interface ExternalResumesApi {
  items: ExternalResumeItem[];
  total: number;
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
  const [pageSize, setPageSizeState] = useState(pageSizeSeedFromUrl);

  /**
   * 改每页条数必须**同时回第 1 页**：否则"第 3 页 + 新条数"会落到一页空集上。
   * 非法值（非整数 / 越界）直接忽略，避免把 0 或 500 之类的值发给后端。
   */
  const setPageSize = useCallback((next: number) => {
    if (!Number.isInteger(next) || next < 1 || next > MAX_PAGE_SIZE) return;
    setPageSizeState(next);
    setPage(1);
  }, []);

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
      }),
    [keyword, jobId, page, pageSize, sort, order],
  );
  const { reload, setData } = listing;
  const [uploading, setUploading] = useState(false);

  const total = listing.data?.total ?? 0;
  const loaded = listing.data?.items.length ?? 0;

  /**
   * 页码夹取：把当前页删空之后停在「第 3 页 · 0 条」是最难解释的空态——用户会以为
   * 简历全没了。这里在"当页 0 条、但总数不为 0"时退回最后一页。
   *
   * 三个守卫都必要：`loading` 期间 `items` 一定是空的（会把正常翻页打回上一页）；
   * `total === 0` 是真的删光了（该走空态，不该翻页）；`page > lastPage` 才动手
   * （否则平局时会无限 setState）。
   */
  useEffect(() => {
    if (listing.loading || loaded > 0 || total === 0 || page === 1) return;
    const lastPage = Math.max(1, Math.ceil(total / pageSize));
    if (page > lastPage) setPage(lastPage);
  }, [listing.loading, loaded, total, page, pageSize]);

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
   */
  const patchItem = useCallback(
    (id: number, patch: Partial<ExternalResumeItem>) => {
      setData((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((item) => (item.id === id ? { ...item, ...patch } : item)),
            }
          : prev,
      );
    },
    [setData],
  );

  return {
    items: listing.data?.items ?? [],
    total,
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
