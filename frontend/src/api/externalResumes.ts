// SPDX-License-Identifier: Apache-2.0
/** 外部简历接口：上传 / 列表 / 详情 / 改名与关联岗位 / 软删 / 原件 / 文本检查。 */
import { buildQuery, request } from "./client";
import type { AtsCheckResult } from "../types/ats";

/** 检查项 key 是**协议值**（与后端 schemas/external_resume.py 的 ANALYSIS_CHECK_KEYS 一致），
 * 前端按它取语言包文案；不随语言变。 */
export type ExternalResumeCheckKey =
  "placeholder" | "quantification" | "contact" | "length" | "weak_wording" | "keywords";

export interface ExternalResumeItem {
  id: number;
  file_id: number;
  name: string;
  /** 原件的 MIME（由 user_file 带出）：决定"原件"标签用 iframe 预览还是下载。 */
  mime: string;
  text_chars: number;
  /** 上传时是否提取到文字。false = 扫描件 / 无文字层：原件可预览，但不能做文本检查、
   * 也不能直接"用于面试"（面试材料正文要求非空）。 */
  has_text: boolean;
  job_id: number | null;
  job_title: string;
  /** 关联岗位公司名；老后端 / 夹具缺省时按空串处理，不显示分隔符。 */
  job_company?: string;
  /**
   * 是否收藏（T28，迁移 0031）。
   *
   * 三个收藏/备注字段是**后加的可选字段**：后端 `brief_of` 每次都会填（缺省 false /
   * null / ""），但仓库里有些"局部 DTO"与测试夹具是在这三列之前写的，它们描述的仍是
   * 合法的外部简历（只是没提收藏）。声明成必填会让那些夹具整片报类型错，而它们并不
   * 影响运行——所以读侧一律归一：`Boolean(item.favorite)`、`item.note ?? ""`。
   */
  favorite?: boolean;
  /** 收藏时刻；null / 缺省 = 从没收藏过（取消收藏时清回 null）。 */
  favorited_at?: string | null;
  /** 用户备注（"这份是给甲方的那版"）。空串 / 缺省 = 没写，界面据此不渲染备注行。 */
  note?: string;
  created_at: string;
  updated_at: string;
  /** 上传接口的警告（如"没有文字层"）；列表/详情默认为空数组。 */
  warnings: string[];
}

export interface ExternalResumeDetail extends ExternalResumeItem {
  text: string;
  /** 当前版本来源协议值（`upload`/`edit`/`restore`/`recognize`）；空串 = 取不到。 */
  current_source?: string;
  /** Q5：上传时的原件名（导出弹窗「原件名」选项的预览）；取不到为空串。 */
  original_name?: string;
}

/**
 * 组级分页的一条**顶层条目**（2026-12-04 #2）：同岗位组或独立文件。
 *
 * 两种形态共用同一组字段，`kind` 只决定渲染方式：
 * - `total_count`：该岗位**全部有效文件**的份数（不受关键词影响）；
 * - `matched_count`：当前筛选命中的份数（搜索时两者不同，界面用「N 份匹配」区分）；
 * - `favorite_count`：该岗位**全部有效文件**中已收藏的份数（同为全量口径）；独立文件取
 *   自身（0 / 1）。组头收藏列是只读聚合星标，靠它画三态，**不能从 `files` 数**——
 *   `files` 只是本次命中的那几份；
 * - `earliest_created_at`：该岗位**最早上传时间**（`min(created_at)`）；独立文件取自身。
 *   组头「上传时间」列用它，「最近更新」列用的是 `latest_updated_at`，两列不能同值；
 * - `files`：当前筛选命中、属于这一条的文件（组内最近更新倒序）。
 *
 * 最后两个字段是后加的（2026-12-04 002/003/006）：老后端 / 老夹具没有它们，读侧一律用
 * `?? 0` / `?? null` 归一，缺字段时组头退化成"暂无收藏 + 空时间"，而不是整表报错。
 */
export interface ExternalResumeUnit {
  key: string;
  kind: "group" | "file";
  job_id: number | null;
  job_title: string;
  /** 组头岗位公司名；缺省 = 空串。 */
  job_company?: string;
  total_count: number;
  matched_count: number;
  /** 组头摘要：最近更新的那一份（独立文件就是它自己）。 */
  latest_name: string;
  latest_updated_at: string | null;
  /** 组内已收藏份数（全量口径）；缺省 = 0。 */
  favorite_count?: number;
  /** 组内最早上传时间（全量口径）；缺省 = null。 */
  earliest_created_at?: string | null;
  files: ExternalResumeItem[];
}

export interface ExternalResumeList {
  items: ExternalResumeItem[];
  total: number;
  page: number;
  page_size: number;
  /** `group=job` 才填：本页的顶层条目（组 + 独立文件）。 */
  units?: ExternalResumeUnit[];
  /** 顶层条目总数（分页器用它翻页）；`total` 始终是命中文件数。 */
  top_total?: number | null;
}

/**
 * 列表可排序字段（与后端 `ExternalResumeSortKey` 逐字一致）。
 *
 * `text_chars` 没有独立的列头（字数在文件名副行里），只能由 URL 指定——保留它是为了
 * 让 `?sort=text_chars` 这类深链与将来的「哪份写得最多」入口不必再改协议。
 */
export type ExternalResumeSortKey =
  "name" | "job_title" | "created_at" | "updated_at" | "text_chars";

/** 排序方向（与后端 `ExternalResumeSortOrder` 逐字一致）。 */
export type ExternalResumeSortOrder = "asc" | "desc";

export interface ExternalResumeUpdateInput {
  name?: string;
  /** 传 null 表示取消关联（后端用 model_fields_set 区分"没传"与"传 null"）。 */
  job_id?: number | null;
}

export interface AnalysisHit {
  line: number;
  text: string;
}

export interface KeywordCoverage {
  target: string[];
  matched: string[];
  missing: string[];
  coverage_ratio: number;
}

export interface AnalysisCheck {
  key: ExternalResumeCheckKey;
  count: number;
  ratio: number | null;
  sample_size: number;
  items: AnalysisHit[];
  keywords: KeywordCoverage | null;
}

export interface ExternalResumeAnalysis {
  resume_id: number;
  text_chars: number;
  line_count: number;
  estimated_pages: number;
  has_text: boolean;
  checks: AnalysisCheck[];
  warnings: string[];
}

export function listExternalResumes(
  params: {
    keyword?: string;
    job_id?: number;
    /**
     * 与 `job_id` 组合时同时返回「本岗位的」与「通用的」（`job_id IS NULL`）外部简历。
     *
     * T6 起求职进度的「使用的简历」要这个范围：内部简历那一组走的是
     * `GET /api/resumes?include_general=true`（同一口径），两组范围不一致的话，
     * 同一个下拉里"为什么通用简历只出现在一组"就没法解释了。
     */
    include_general?: boolean;
    page?: number;
    page_size?: number;
    /** 服务端排序（T09）：字段 + 方向分开传，默认 `created_at desc`（不传即默认）。 */
    sort?: ExternalResumeSortKey;
    order?: ExternalResumeSortOrder;
    /**
     * 分页维度（2026-12-04 #2）：`job` = 组级分页（同岗位 ≥2 份合成一条组头，
     * 单份与未关联各自一条）；默认 `file` 保持既有按文件分页，其它调用方不受影响。
     */
    group?: "file" | "job";
  } = {},
): Promise<ExternalResumeList> {
  return request(`/external-resumes${buildQuery(params)}`);
}

export function getExternalResume(id: number): Promise<ExternalResumeDetail> {
  return request(`/external-resumes/${id}`);
}

/**
 * 上传一份外部简历（multipart）。
 *
 * 服务端**上传即本地提取**文本、不调视觉模型；扫描件会带 `has_text: false` 与警告。
 * 上传档预算（10 分钟）：解析 PDF/docx 是服务端 CPU 活，不是网络慢。
 */
export function uploadExternalResume(
  file: File,
  options: { name?: string; jobId?: number | null } = {},
): Promise<ExternalResumeDetail> {
  const form = new FormData();
  form.append("file", file);
  if (options.name) form.append("name", options.name);
  if (options.jobId != null) form.append("job_id", String(options.jobId));
  return request("/external-resumes", { method: "POST", body: form, budget: "upload" });
}

export function updateExternalResume(
  id: number,
  input: ExternalResumeUpdateInput,
): Promise<ExternalResumeDetail> {
  return request(`/external-resumes/${id}`, { method: "PATCH", body: JSON.stringify(input) });
}

/** 软删进回收站；原件与 user_file 登记都保留（恢复见 /api/trash）。 */
export function deleteExternalResume(id: number): Promise<void> {
  return request(`/external-resumes/${id}`, { method: "DELETE" });
}

/**
 * 收藏 / 取消收藏（T28）。
 *
 * 走服务端的唯一写入口（`services/favorites.update_favorite`）：那里用 Core UPDATE 把
 * `updated_at` 列自身写回 SET 子句，抑制 `onupdate`。前端**不能**把它当成"改一下字段"
 * 顺手塞进 `updateExternalResume`——那正是 R2「点星星跳行」的入口。
 */
export function setExternalResumeFavorite(
  id: number,
  favorite: boolean,
): Promise<ExternalResumeDetail> {
  return request(`/external-resumes/${id}/favorite`, {
    method: "PATCH",
    body: JSON.stringify({ favorite }),
  });
}

/** 写备注（空串 = 清空）。备注是编辑，服务端会正常刷新 `updated_at`。 */
export function setExternalResumeNote(id: number, note: string): Promise<ExternalResumeDetail> {
  return request(`/external-resumes/${id}/note`, {
    method: "PATCH",
    body: JSON.stringify({ note }),
  });
}

/** 文本级检查（纯规则、不调模型、没有总分）；关联岗位时附关键词覆盖。 */
export function getExternalResumeAnalysis(id: number): Promise<ExternalResumeAnalysis> {
  return request(`/external-resumes/${id}/analysis`, { budget: "task" });
}

/**
 * ATS 子集检测（Q3）：纯文本可证明的 `format` / `keyword` 两项，无 `position`。
 *
 * 无 JD 时后端返回 `score: null`（关键词分项没有分母），界面必须显示「—」；
 * 无正文时 422（`detail` 为"这份简历没有提取到文字，无法进行 ATS 检测"）。
 */
export function checkExternalResumeAts(id: number, jdText: string): Promise<AtsCheckResult> {
  return request(`/external-resumes/${id}/ats-check`, {
    method: "POST",
    body: JSON.stringify({ jd_text: jdText }),
    budget: "task",
  });
}

/**
 * 原件 raw 直链：PDF 用 pdf.js 取字节渲染，其余格式走下载。
 *
 * 给 `revisionId` 时返回**那一版**的原件（后端 `GET /{id}/file?revision_id=` 已支持），
 * 历史版本行的「预览 / 下载」都走同一个端点，不必为"看一版旧文件"再开接口。
 *
 * 给 `download` 时是「导出原件」（T28）：后端只改 `Content-Disposition: attachment`，
 * 字节原样。文件名三种模式（Q5）：`original` 用上传原件名、`current`（默认）用简历通内
 * 当前名称、`custom` 用 `customName`；不给模式就是历史行为（当前名称 + 原扩展名）。
 * 默认 `false` 保持既有预览链路不变（inline 才能喂给 pdf.js / img）。
 */
export type ExternalResumeFilenameMode = "original" | "current" | "custom";

export function externalResumeFileUrl(
  id: number,
  revisionId?: number,
  download = false,
  filename?: { mode: ExternalResumeFilenameMode; customName?: string },
): string {
  const base = `/api/external-resumes/${id}/file`;
  const params = new URLSearchParams();
  if (revisionId != null) params.set("revision_id", String(revisionId));
  if (download) {
    params.set("download", "true");
    if (filename) {
      params.set("filename_mode", filename.mode);
      if (filename.mode === "custom" && filename.customName) {
        params.set("custom_name", filename.customName);
      }
    }
  }
  const query = params.toString();
  return query ? `${base}?${query}` : base;
}

// 编辑 / 预算 / 历史版本在 `externalResumeEdits.ts`，岗位化建议与识别在
// `externalResumeAdvanced.ts`；这里统一再导出，调用方不必改 import 路径。
export * from "./externalResumeEdits";
export * from "./externalResumeAdvanced";
