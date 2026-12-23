// SPDX-License-Identifier: Apache-2.0
/** 求职进度接口：增删改查、概览/今日待办、分页、状态/快捷编辑与导出。 */
import { t } from "../i18n";
import type {
  Track,
  TrackList,
  TrackOverviewOut,
  TrackPayload,
  TrackSampleOut,
  TrackStats,
  TrackStatus,
} from "../types";
import type { Page } from "../types/common";
import { buildQuery, getFilenameFromDisposition, request, requestRaw } from "./client";

/** 进度记录的筛选条件（服务端 `_filtered_query` 同口径）。 */
export interface TrackQueryFilters {
  status?: string;
  keyword?: string;
  jobId?: number | null;
  /** 隐藏显式关联且在架的「岗位采集」记录；未勾不传（不要把 false 发出去）。 */
  hideCollectedJobs?: boolean;
}

/**
 * 把筛选条件拼成查询串。
 *
 * `hide_collected_jobs` 只在勾选时出现：后端按「有这个参数才过滤」判，传 `false`
 * 与不传语义不同，未勾必须省略。
 */
function trackQuery(filters: TrackQueryFilters = {}, extra: Record<string, unknown> = {}): string {
  const query = new URLSearchParams();
  if (filters.status) query.set("status", filters.status);
  if (filters.keyword) query.set("keyword", filters.keyword);
  if (filters.jobId != null) query.set("job_id", String(filters.jobId));
  if (filters.hideCollectedJobs) query.set("hide_collected_jobs", "true");
  for (const [key, value] of Object.entries(extra)) {
    if (value !== undefined && value !== null && value !== "") query.set(key, String(value));
  }
  const text = query.toString();
  return text ? `?${text}` : "";
}

/** 旧全量端点（ActionSpec 兼容路径；新页面不再调用，仅保留给既有调用/测试）。 */
export function listTracks(params: { status?: string; keyword?: string } = {}): Promise<TrackList> {
  return request(`/tracker${buildQuery(params)}`);
}

/**
 * 漏斗/统计摘要：只取统计字段，不整表拉回。
 * 与分页列表同口径（status/keyword/job_id/hide_collected_jobs）。
 */
export function listTrackStats(filters: TrackQueryFilters = {}): Promise<TrackStats> {
  return request(`/tracker/stats${trackQuery(filters)}`);
}

/**
 * 分页列出求职进度：过滤与排序与旧列表完全一致，不受旧端点 500 条兜底上限约束。
 * **响应不含漏斗/统计字段**——统计走 `listTrackStats` / `getTrackOverview`。
 * `sort`/`order`（R13）：排序字段与方向，必须由服务端排；缺省不传 = 阶段优先。
 */
export function listTracksPage(
  filters: TrackQueryFilters = {},
  page: number,
  pageSize: number,
  sort?: string,
  order?: string,
): Promise<Page<Track>> {
  return request(`/tracker/page${trackQuery(filters, { page, page_size: pageSize, sort, order })}`);
}

/**
 * 顶部概览（基础范围：keyword + job_id + hide_collected_jobs，**不带 status**）。
 * 顶部指标、状态计数、线路图五站样本、今日待办数量与预览都按这一份口径聚合。
 * `date` 为可选本地日期（YYYY-MM-DD），缺省服务端取本地今天。
 */
export function getTrackOverview(
  params: {
    keyword?: string;
    jobId?: number | null;
    hideCollectedJobs?: boolean;
    date?: string;
  } = {},
): Promise<TrackOverviewOut> {
  return request(`/tracker/overview${trackQuery(params, { date: params.date })}`);
}

/**
 * 今日待办分页（基础范围 + 状态非 rejected + `next_action_date == date`，忽略当前 status 筛选）。
 * 排序与线路图样本一致：截止日期升序 → `updated_at` 降序 → `id` 降序。
 */
export function listTodayTracks(
  params: {
    keyword?: string;
    jobId?: number | null;
    hideCollectedJobs?: boolean;
    date?: string;
  } = {},
  page: number,
  pageSize: number,
): Promise<Page<TrackSampleOut>> {
  return request(
    `/tracker/today${trackQuery(params, { date: params.date, page, page_size: pageSize })}`,
  );
}

export function getTrack(id: number): Promise<Track> {
  return request(`/tracker/${id}`);
}

export function createTrack(payload: TrackPayload): Promise<Track & { created: boolean }> {
  return request("/tracker", { method: "POST", body: JSON.stringify(payload) });
}

export function updateTrack(id: number, payload: TrackPayload): Promise<Track> {
  return request(`/tracker/${id}`, { method: "PUT", body: JSON.stringify(payload) });
}

/**
 * 就地改状态（整改 #15）：只带要改成的状态（+ 可选的状态日期）。
 *
 * 为什么不用 `updateTrack`（PUT）：那是**整份替换**，要求 job_id / resume_id / channel /
 * link / applied_at 全量回传——状态胶囊点一下就要把整条记录带上，既容易撞上"内外简历
 * 互斥"校验，也会用本地旧快照覆盖别人刚改的字段。这个端点只碰 status（+ status_date）。
 *
 * 同状态是幂等的：后端直接返回、不写事件（连点两次同一格不是一次真实变化）。
 */
export function patchTrackStatus(id: number, status: TrackStatus, statusDate = ""): Promise<Track> {
  return request(`/tracker/${id}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status, status_date: statusDate }),
  });
}

/**
 * 就地改「阶段说明 / 下一步 / 截止日期」（#13 快速编辑卡）。
 *
 * 请求体**只有这三个键**：整份 `PUT /tracker/{id}` 要求 job_id / resume_id / channel /
 * link / applied_at 全量回传，改一句话就会把别人刚改的字段覆盖成前端手里的旧快照。
 * 三个键都必填（后端 `extra="forbid"`）——漏传会被读成"清空"，所以这里不做可选字段。
 */
export interface TrackQuickFieldsPayload {
  stage_note: string;
  next_action: string;
  next_action_date: string;
}

export function patchTrackQuickFields(
  id: number,
  payload: TrackQuickFieldsPayload,
): Promise<Track> {
  return request(`/tracker/${id}/quick-fields`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteTrack(id: number): Promise<void> {
  return request(`/tracker/${id}`, { method: "DELETE" });
}

/** 导出当前日程筛选条件下的记录；返回 Blob 与文件名交给下载工具。 */
export async function exportTracks(
  format: "csv" | "json",
  filters: TrackQueryFilters = {},
): Promise<{ blob: Blob; filename: string }> {
  const resp = await requestRaw(`/tracker/export${trackQuery(filters, { format })}`, {
    // 导出响应是文件流；导出走 export 预算（10 分钟），不吃 15s 的默认超时。
    budget: "export",
  });
  const filename =
    getFilenameFromDisposition(resp.headers.get("Content-Disposition")) ??
    t("apiErrors.download.trackerFilename", { format });
  return { blob: await resp.blob(), filename };
}

// 申请状态回读（R-15 C）已整条移除：`probeTracks` / `probePage` / `probeDaily` /
// `getProbeSettings` / `saveProbeSettings` 与其类型一并删除，取代它的是记录自带的
// `Track.link`（见 `types/tracker.ts` 与 TrackFormModal 的「关联链接」字段）。
