// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历列表的排序契约（2026-12-04 从 `ExternalResumeFileTable` 抽出）。
 *
 * 抽出的原因只是行数：表格加上组头之后贴着 500 行硬线，而这几个纯函数与表格结构无关，
 * 单独一个文件既能被单测直接覆盖（`parseExternalSort`），也不拖累表格的阅读。
 *
 * 约定不变：排序**下推服务端**，列的默认方向决定第一次点击的升降（时间列默认降序，
 * 否则第一次点击会被 antd 当成"取消排序"，用户看到的是"点了没反应"）。
 */
import type { SortOrder } from "antd/es/table/interface";
import type { ExternalResumeSortKey, ExternalResumeSortOrder } from "../../api/externalResumes";

/** 当前排序：字段 + 方向 + "用户是否显式点过列头"。 */
export interface ExternalSortState {
  field: ExternalResumeSortKey;
  order: ExternalResumeSortOrder;
  /** false = 默认排序（列头不显示箭头）；URL 里没有合法 `sort` 时就是它。 */
  explicit: boolean;
}

/** 默认排序：最近上传在前（与后端缺省值逐字一致，不显示箭头）。 */
export const DEFAULT_EXTERNAL_SORT_STATE: ExternalSortState = Object.freeze({
  field: "created_at",
  order: "desc",
  explicit: false,
});

/** 可排序字段白名单（其余值一律回落默认：`?sort=xxx` 不该被原样发给后端换 422）。 */
const SORT_KEYS: readonly ExternalResumeSortKey[] = [
  "name",
  "job_title",
  "created_at",
  "updated_at",
  "text_chars",
];

/** 列 key → 排序字段 + 该列的默认方向（决定第一次点击是升还是降）。 */
export const SORT_COLUMNS = {
  file: { field: "name", defaultOrder: "asc" },
  job: { field: "job_title", defaultOrder: "asc" },
  created: { field: "created_at", defaultOrder: "desc" },
  // 「最近更新」（T28）：上传 / 改名 / 改正文 / 恢复会换它，**收藏不会**——这条排序
  // 正是"收藏不许刷新 updated_at"这条判据对用户可见的那一半（R2）。
  updated: { field: "updated_at", defaultOrder: "desc" },
} as const satisfies Record<
  string,
  { field: ExternalResumeSortKey; defaultOrder: ExternalResumeSortOrder }
>;

export type SortColumnKey = keyof typeof SORT_COLUMNS;

export function isSortColumn(key: string): key is SortColumnKey {
  return key in SORT_COLUMNS;
}

/** URL 的 `?sort=&order=` → 排序状态；缺失/非法一律回落默认。 */
export function parseExternalSort(
  sort: string | null | undefined,
  order: string | null | undefined,
): ExternalSortState {
  if (!sort || !SORT_KEYS.includes(sort as ExternalResumeSortKey)) {
    return DEFAULT_EXTERNAL_SORT_STATE;
  }
  if (order !== "asc" && order !== "desc") return DEFAULT_EXTERNAL_SORT_STATE;
  return { field: sort as ExternalResumeSortKey, order, explicit: true };
}

/**
 * 受控 `sortOrder`：只有"用户点过的、且命中的"那一列显示箭头。
 *
 * 默认态一律 `null`：默认排序是接口不带参数时的行为，不是用户的选择；给它加箭头会让
 * 表头永远带高亮，与"取消排序回到默认"这个第三次点击自相矛盾。
 * `text_chars` 没有独立列头，因此它只可能以 URL 深链的形式存在、不显示箭头。
 */
export function sortOrderFor(columnKey: string, state: ExternalSortState): SortOrder {
  if (!state.explicit || !isSortColumn(columnKey)) return null;
  if (SORT_COLUMNS[columnKey].field !== state.field) return null;
  return state.order === "asc" ? "ascend" : "descend";
}

/**
 * 该列的点击方向序列。
 *
 * 默认升序的列用 antd 的 `["ascend","descend"]`；默认降序的列（时间）必须反过来，
 * 否则第一次点击会被 antd 当成"取消排序"，而取消又回落到默认降序——用户看到的是
 * "点了没反应"（与内部简历表格同一处踩过的坑）。
 */
export function sortDirectionsFor(columnKey: SortColumnKey): SortOrder[] {
  return SORT_COLUMNS[columnKey].defaultOrder === "asc"
    ? ["ascend", "descend"]
    : ["descend", "ascend"];
}
