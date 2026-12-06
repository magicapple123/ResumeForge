// SPDX-License-Identifier: Apache-2.0
/**
 * 简历中心的「视图状态」：筛选 / 排序 / 分页 / 折叠切片 / URL 写回。
 *
 * ## 为什么单独成 hook
 *
 * `ResumesPage.tsx` 同时管着 6 个弹窗、批量选择、收藏防连点与深链，页面本体已经顶到
 * 500 行预算（零豁免）。这里搬出去的是**只描述"列表长什么样"**的那一半：URL 里的
 * keyword / page / page_size / has_job / sort，以及由它们拉回来的分组数据与两组切片
 * （折叠视图按组切片、平铺视图按条切片）。搬家是纯搬迁，行为与搬迁前逐字一致。
 *
 * 公司筛选（001）也住在这里：`company` / `company_empty` 两个 URL 参数 → 一个
 * `companyFilter` 合成值（页面原样丢给 `CompanyFilterSelect`）。`job_id` 只从 URL
 * 读（深链专用，筛选栏不再有岗位下拉），两者是互相独立的维度，同时存在时 AND。
 *
 * ## 两套排序状态并存（重要，别合并）
 *
 * - `sortState`（`utils/resumeSort`）：**服务端**排序，写 URL。平铺表格的列头用它，
 *   数据层 `useGroupedResumes` 的 fetch 也用它——平铺视图的 `flatPageItems` 与折叠
 *   视图的 `loadedItems` 是同一份数据，把 fetch 固定成 `updated_desc` 会顺手砍掉
 *   平铺表格的列头排序。
 * - `groupSortState`（`utils/groupSort`）：**本地**组级排序，只作用于折叠视图，不进 URL
 *   （刷新回默认）。它必须在已加载数据上再排一层：服务端只有"简历级"排序键，直接用
 *   服务端排在「最近更新升序」时会排成"组内最早版本"的顺序，与列上显示的组内最新
 *   时间自相矛盾。
 *
 * 两套状态的方向来源不同，界面各自表达：平铺表列头读 `sortState`，折叠表列头读
 * `groupSortState`。
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { useSearchParams } from "react-router-dom";
import {
  DEFAULT_PAGE_SIZE_OPTIONS,
  usePageSizePreference,
} from "../../hooks/usePageSizePreference";
import type { ResumeBrief } from "../../types";
import { useGroupedResumes } from "../../features/resume/list/useGroupedResumes";
import type { GroupedResumeData } from "../../features/resume/list/useGroupedResumes";
import type { ResumeGroup } from "../../features/resume/list/resumeGroups";
import { groupResumes } from "../../features/resume/list/resumeGroups";
import { useResumeListVersion } from "../../features/resume/resumeListEvents";
import {
  DEFAULT_GROUP_SORT_STATE,
  isDefaultGroupSort,
  sortGroups,
  type GroupSortState,
} from "../../utils/groupSort";
import {
  DEFAULT_RESUME_SORT_STATE,
  isDefaultResumeSort,
  parseResumeSort,
  toResumeSort,
  type ResumeSortState,
} from "../../utils/resumeSort";
import type { CompanyFilterValue } from "./CompanyFilterSelect";
import { buildVersionNumbers } from "./resumeVersionNumbers";

/** 每页默认条数（组页与条页共用同一个数字，与搬迁前一致）。 */
const DEFAULT_PAGE_SIZE = 10;

/** 简历中心的每页条数选项：三个视图共用（Q1 决策：卡片视图也补 100）。 */
export const RESUME_PAGE_SIZE_OPTIONS = DEFAULT_PAGE_SIZE_OPTIONS;

/**
 * 从 URL 读页码（R5）。
 *
 * 以前是 `Number(raw) || 1`：`?page=-5` 得到 -5（`Number(-5)` 是真值），`?page=abc`
 * 得到 NaN→1 但 `?page=1.5` 会原样喂给 antd，切片区间变成 [5, 15) 这种谁都算不清的
 * 东西。这里只接受"正整数"，其余一律回落到第 1 页——URL 是用户能随手改的输入，
 * 不是内部状态。
 */
function readPageParam(raw: string | null): number {
  if (raw === null) return 1;
  const value = Number(raw.trim());
  return Number.isSafeInteger(value) && value >= 1 ? value : 1;
}

/**
 * 从 URL 读每页条数（R5 / Q1）。这里只判「是否是正整数」，**是否在选项内**交给
 * `usePageSizePreference` 统一校验（选项外的值回落存储或默认，不会喂给 antd）。
 */
function readPageSizeParam(raw: string | null): number | null {
  if (raw === null) return null;
  const value = Number(raw.trim());
  return Number.isSafeInteger(value) && value >= 1 ? value : null;
}

/**
 * 就地改写一份简历的列表字段（不重拉列表）。
 *
 * 只允许这里列出的字段：`ResumeBrief` 与 PATCH 返回的 `ResumeOut` 形状并不完全一致
 * （后者多出 content 等），整对象替换会把列表侧字段丢掉。`favorited_at` 在类型里没有
 * 声明但列表接口确实返回，收藏乐观更新要把它一起合并。
 *
 * 用途（#04 / #05）：收藏、重命名、备注改完后不再 `reload()`——重拉会把整表打成
 * loading 态（模糊 + 遮罩），也会因为新数据引用让所有行重渲染。这里只改受影响的那一行，
 * 再重算分组（组内顺序、组级星标都跟着更新）。
 */
export type ResumeListPatch = Partial<
  Pick<ResumeBrief, "favorite" | "title" | "note" | "updated_at">
> & {
  favorited_at?: string | null;
};

export interface ResumesPageView {
  keyword: string;
  jobId: number | undefined;
  hasJobFilter: boolean | undefined;
  /**
   * 公司筛选的当前值（001）：`{ company }` / `{ empty: true }` / 「未筛选」。
   * 由 URL 的 `company` 与 `company_empty` 两个参数合成（见下），页面把它原样交给
   * `CompanyFilterSelect`，不需要自己再拆一次。
   */
  companyFilter: CompanyFilterValue | undefined;
  /** `?company=` 原值（公司名）；「未关联公司」时为 undefined。 */
  company: string | undefined;
  /** `?company_empty=1`：「未关联公司」哨兵（与真实公司名互不污染）。 */
  companyEmpty: boolean;
  page: number;
  pageSize: number;
  /** 服务端排序（平铺表列头 + 数据层 fetch）。 */
  sortState: ResumeSortState;
  /** 本地组级排序（折叠表列头），不进 URL。 */
  groupSortState: GroupSortState;
  /** 「恢复默认排序」是否该出现：谁在屏幕上就复位谁。 */
  sortChanged: boolean;
  /** 库里有「同岗位多版本」→ 走折叠视图。 */
  folded: boolean;
  /** 当前页的组（已按 `groupSortState` 排序）。 */
  pageGroups: ResumeGroup[];
  totalGroups: number;
  /** 已加载的扁平记录（≤2000 条）：对比、交付归档等入口按 resume_id 工作。 */
  loadedItems: ResumeBrief[];
  /**
   * 简历 id → 组内版号（#1）：在**分页前**的组上算，与 `ResumeVersionList` 同一规则。
   * 单份简历不在映射里（列表不展示版号，就不该在对比里制造「第 1 版」）。
   */
  versionNumbers: ReadonlyMap<number, number>;
  /** 当前页的扁平记录（平铺表格用）。 */
  flatPageItems: ResumeBrief[];
  grouped: GroupedResumeData | undefined;
  loading: boolean;
  error: string;
  reload: () => Promise<void>;
  /** 就地把一份简历的列表字段写回（收藏 / 重命名 / 备注），不触发重拉。 */
  patchResume: (id: number, patch: ResumeListPatch) => void;
  setPage: Dispatch<SetStateAction<number>>;
  setPageSize: (pageSize: number) => void;
  applyKeyword: (value: string) => void;
  applyJobFilter: (jobId: number | undefined) => void;
  /** 公司筛选（001）：写 URL 的 `company` / `company_empty`，undefined = 清空。 */
  applyCompanyFilter: (next: CompanyFilterValue | undefined) => void;
  applyHasJobFilter: (value: boolean | undefined) => void;
  applySort: (next: ResumeSortState) => void;
  applyGroupSort: (next: GroupSortState) => void;
  resetSort: () => void;
}

export function useResumesPageView(): ResumesPageView {
  const [searchParams, setSearchParams] = useSearchParams();

  /** `1` / `0` / 缺省三态：缺省表示"不限"（不写进 URL）。 */
  const readBoolParam = (key: string): boolean | undefined => {
    const raw = searchParams.get(key);
    if (raw === "1") return true;
    if (raw === "0") return false;
    return undefined;
  };

  const [keyword, setKeyword] = useState(searchParams.get("keyword") ?? "");
  const [page, setPage] = useState(() => readPageParam(searchParams.get("page")));
  // 每页条数：URL > 本地偏好 > 10（Q1）。三视图共用一份状态与同一个存储键。
  const [pageSize, setPageSize] = usePageSizePreference({
    scope: "resumes",
    options: RESUME_PAGE_SIZE_OPTIONS,
    fallback: DEFAULT_PAGE_SIZE,
    urlValue: readPageSizeParam(searchParams.get("page_size")),
  });
  const [hasJobFilter, setHasJobFilter] = useState<boolean | undefined>(() =>
    readBoolParam("has_job"),
  );
  /**
   * 公司筛选初值从 URL 读一次（001）：`?company=<公司名>` 与 `?company_empty=1` 是
   * **两个**参数——公司名是用户数据，不能拿特殊公司名当"空"的哨兵（会和真实公司撞）。
   * 两者同时出现时以 `company_empty` 为准（与后端口径一致）。之后 URL 只是输出。
   */
  const [company, setCompany] = useState<string | undefined>(() => {
    const raw = searchParams.get("company");
    const trimmed = raw?.trim() ?? "";
    return trimmed ? trimmed : undefined;
  });
  const [companyEmpty, setCompanyEmpty] = useState<boolean>(
    () => readBoolParam("company_empty") === true,
  );
  /**
   * 排序初值从 URL 读一次（深链 / 刷新保持），之后 URL 只是**输出**——每次排序都回读
   * URL 会让状态有两个真相。非法值（含旧下拉框留下的 `company_asc`）由
   * `parseResumeSort` 回落到默认。
   */
  const [sortState, setSortState] = useState<ResumeSortState>(() =>
    parseResumeSort(searchParams.get("sort")),
  );
  /** 组级排序只存组件 state：刷新回默认（已拍板"不写 URL"）。 */
  const [groupSortState, setGroupSortState] = useState<GroupSortState>(DEFAULT_GROUP_SORT_STATE);

  /** 排序变化：回到第 1 页（不然会停在一个"新排序下不存在的页"上）。 */
  const applySort = useCallback((next: ResumeSortState) => {
    setSortState(next);
    setPage(1);
  }, []);

  const applyGroupSort = useCallback((next: GroupSortState) => {
    setGroupSortState(next);
    setPage(1);
  }, []);

  const jobIdParam = searchParams.get("job_id");
  const jobId = jobIdParam && /^\d+$/.test(jobIdParam) ? Number(jobIdParam) : undefined;

  /**
   * 岗位筛选只改 `job_id`（选择时顺带回到第 1 页）。
   *
   * 刻意不用 `navigate("/resumes")`：那会把 keyword、has_job、page_size 一起清掉，
   * 而"按岗位筛选"与"有/无目标岗位""关键词"是互相独立的三维条件。清空同理，只删 job_id。
   *
   * `page` 由下面那个统一写回器维护（只在 page > 1 时保留参数），所以"回到第 1 页"
   * 表现为 URL 里没有 page、请求里的 page 是 1，与本页既有约定一致。
   */
  const applyJobFilter = useCallback(
    (nextJobId: number | undefined) => {
      setPage(1);
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          if (nextJobId === undefined) {
            next.delete("job_id");
          } else {
            next.set("job_id", String(nextJobId));
          }
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  /** 关键词提交（Enter / 防抖 / 清空共用）：回到第 1 页，不动岗位、排序等其它筛选。 */
  const applyKeyword = useCallback((value: string) => {
    setKeyword(value);
    setPage(1);
  }, []);

  /**
   * 公司筛选（001）：`undefined` = 清空，此时 `company` 与 `company_empty` **两个参数
   * 都删**（否则会留下一个"空哨兵"，URL 与界面互相矛盾）。
   *
   * URL 由下面那个统一写回器负责：公司进了 state，就不必像 `job_id` 那样在这里再写一次
   * URL——同一条状态只有一个写入者，才不会出现"两处各删一半参数"。
   */
  const applyCompanyFilter = useCallback((next: CompanyFilterValue | undefined) => {
    setCompany(next !== undefined && "company" in next ? next.company : undefined);
    setCompanyEmpty(next !== undefined && "empty" in next);
    setPage(1);
  }, []);

  /** 页面用的合成值：`{ empty: true }` 优先（与后端「哨兵优先」同一口径）。 */
  const companyFilter: CompanyFilterValue | undefined = companyEmpty
    ? { empty: true }
    : company !== undefined
      ? { company }
      : undefined;

  const applyHasJobFilter = useCallback((value: boolean | undefined) => {
    setHasJobFilter(value);
    setPage(1);
  }, []);

  // T12：手写简历保存成功后广播版本号，放进依赖里让列表自动重取。
  const resumeListVersion = useResumeListVersion();
  // CR-33：折叠视图按「组」分页。后端只能按简历条分页，所以 useGroupedResumes 先按
  // 100 条/页补齐（上限 2000 条）再本地分组；这里的 page/pageSize 都是**组页**。
  const {
    data: grouped,
    loading,
    reload,
    error,
    setData,
  } = useGroupedResumes(
    {
      keyword,
      jobId,
      hasJobFilter,
      // 公司（001）：与 job_id 是**互相独立的两个维度**，同时存在时 AND
      // （深链 `?job_id=N&company=X` 表示"这个岗位里这家公司的"）。
      company,
      companyEmpty,
      // 服务端排序只由 `sortState` 决定（见文件头「两套排序状态并存」）。
      sort: toResumeSort(sortState),
    },
    [keyword, jobId, hasJobFilter, company, companyEmpty, sortState, resumeListVersion],
  );

  /**
   * 就地把一条记录写回（#04 / #05）：`setData` 是 `useApi` 暴露的稳定引用，
   * 这里再 `useCallback` 一层，让页面上的 `toggleFavorite` / `confirmRename`
   * 保持稳定——它们会进 `columns` 的依赖链，引用一变就会重建整张表。
   */
  const patchResume = useCallback(
    (id: number, patch: ResumeListPatch) => {
      setData((previous) => {
        if (!previous) return previous;
        let hit = false;
        const items = previous.items.map((item) => {
          if (item.id !== id) return item;
          hit = true;
          return { ...item, ...patch };
        });
        // 不在已加载窗口里的条目（例如翻到别的页）不必重算分组。
        if (!hit) return previous;
        return { ...previous, items, groups: groupResumes(items) };
      });
    },
    [setData],
  );

  const allGroups = useMemo(() => grouped?.groups ?? [], [grouped]);
  /** 有「同岗位多版本」才进入折叠视图（与 `ResumeResultList` 的判定同源）。 */
  const folded = allGroups.some((group) => group.versionCount > 1);
  /**
   * 折叠视图：先按组级排序整体重排，再切当前页的组。
   * 已知上限：排序只在当前加载窗口（≤2000 条）内成立，窗口外无从比较——
   * 这个上限本来就存在（`useGroupedResumes` 的分页补齐），页面底部的 Alert 负责解释。
   */
  const sortedGroups = useMemo(
    () => sortGroups(allGroups, groupSortState),
    [allGroups, groupSortState],
  );
  const totalGroups = sortedGroups.length;
  const pageGroups = useMemo(
    () => sortedGroups.slice((page - 1) * pageSize, page * pageSize),
    [sortedGroups, page, pageSize],
  );
  const loadedItems = useMemo(() => grouped?.items ?? [], [grouped]);
  /**
   * 版号映射（#1）：从**分页前**的全部组算，页面只负责把它传给对比弹窗——
   * 两处都按"组内倒序、最新编号最大"口径，避免同一份简历在列表与对比里叫两个号。
   */
  const versionNumbers = useMemo(() => buildVersionNumbers(allGroups), [allGroups]);
  /** 平铺视图仍按条切当前页（与折叠视图同一份数据、同一个页码状态）。 */
  const flatPageItems = useMemo(
    () => loadedItems.slice((page - 1) * pageSize, page * pageSize),
    [loadedItems, page, pageSize],
  );

  /** 当前视图驱动分页控件的那一份总数：折叠视图数**组**，平铺视图数**条**。 */
  const visibleCount = folded ? totalGroups : loadedItems.length;
  const maxPage = Math.max(1, Math.ceil(visibleCount / pageSize));

  /**
   * R5：页码夹取。删掉最后一页仅剩的一条后 `total` 缩水，但 antd 的 `Pagination` 只在
   * **内部**把显示值夹到合法范围、不会回写受控 `current`——于是高亮停在上一页、点那一页
   * `onChange` 一次都不触发，表现为"空表且点不回去"。
   *
   * 两条守卫缺一不可：
   * - `loading`：重取期间 `items` 可能还是上一轮的（或首屏是空的），此时按 total=0
   *   夹取会把用户从第 3 页直接踢回第 1 页；
   * - `grouped === undefined`：首屏还没回来（或请求失败）时没有任何可信的 total。
   *
   * 单条删除与批量删除都只 `reload()`（不自己算新页码）：谁让 total 变了，这里就兜住谁，
   * 少一处"哪条路径忘了 setPage"的隐患。
   */
  useEffect(() => {
    if (loading || grouped === undefined) return;
    setPage((current) => (current > maxPage ? maxPage : current));
  }, [loading, grouped, maxPage]);

  // 筛选 / 分页写回 URL（replace 语义）。effect 只依赖这些状态，不依赖 searchParams，
  // 因此写回不会触发循环重渲染；job_id 参数通过 functional 更新原样保留。
  useEffect(() => {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        const values: [string, string][] = [
          ["keyword", keyword],
          ["has_job", hasJobFilter === undefined ? "" : hasJobFilter ? "1" : "0"],
          // 公司（001）：`company_empty` 与 `company` 互斥——写了哨兵就不写公司名，
          // 清空时两个都是空串（下面统一 delete），URL 里不会留下半个筛选条件。
          ["company", companyEmpty ? "" : (company ?? "")],
          ["company_empty", companyEmpty ? "1" : ""],
          ["page", page > 1 ? String(page) : ""],
          ["page_size", pageSize !== DEFAULT_PAGE_SIZE ? String(pageSize) : ""],
          // 默认排序不写回 URL：干净的链接比"默认值也显式写出来"更好读。
          ["sort", sortState.explicit ? toResumeSort(sortState) : ""],
        ];
        for (const [key, value] of values) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true },
    );
  }, [keyword, hasJobFilter, company, companyEmpty, page, pageSize, sortState, setSearchParams]);

  const sortChanged = folded
    ? !isDefaultGroupSort(groupSortState)
    : !isDefaultResumeSort(sortState);

  const resetSort = useCallback(() => {
    if (folded) {
      setGroupSortState(DEFAULT_GROUP_SORT_STATE);
      setPage(1);
      return;
    }
    setSortState(DEFAULT_RESUME_SORT_STATE);
    setPage(1);
  }, [folded]);

  return {
    keyword,
    jobId,
    hasJobFilter,
    companyFilter,
    company,
    companyEmpty,
    page,
    pageSize,
    sortState,
    groupSortState,
    sortChanged,
    folded,
    pageGroups,
    totalGroups,
    loadedItems,
    versionNumbers,
    flatPageItems,
    grouped,
    loading,
    error,
    reload,
    patchResume,
    setPage,
    setPageSize,
    applyKeyword,
    applyJobFilter,
    applyCompanyFilter,
    applyHasJobFilter,
    applySort,
    applyGroupSort,
    resetSort,
  };
}
