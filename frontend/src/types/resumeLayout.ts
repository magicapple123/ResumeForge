// SPDX-License-Identifier: Apache-2.0
/** 版式诊断与「自动一页」的类型定义（从 `resume.ts` 纯搬出，字段与注释不变）。
 *
 *  单独成文件的理由：这一组只描述"排出来量到了什么"（诊断 + 候选版式 + 剩余空间），
 *  与简历内容 / 列表 / 生成选项无关；`resume.ts` 只 re-export，历史导入路径不变。 */
import type { ResumeFormatConfig } from "./resumeFormat";

/** 「自动一页」用的实测高度，单位随意、只要两者同单位（前端传的是 CSS 像素）。 */
export interface ResumeLayoutMeasure {
  used_height: number;
  page_content_height: number;
  page_limit: number;
}

export type ResumeLayoutStatus =
  "overflow" | "dense" | "healthy" | "sparse" | "too_sparse" | "unknown";

export interface ResumeLayoutSuggestion {
  kind: string;
  title: string;
  detail: string;
}

export interface ResumeLayoutPageFill {
  page: number;
  fill: number;
}

export interface ResumeLayoutDiagnosis {
  status: ResumeLayoutStatus;
  status_label: string;
  summary: string;
  /** 整体填充度（0~1 的小数，可能大于 1 表示溢出）。 */
  fill: number;
  pages_needed: number;
  page_limit: number;
  pages: ResumeLayoutPageFill[];
  suggestions: ResumeLayoutSuggestion[];
}

/** 一档候选版式：把 `css` 注入预览、量一次，够放下就用它。 */
export interface ResumeFitCandidate {
  key: string;
  label: string;
  config: ResumeFormatConfig;
  css: string;
}

export interface ResumeFitRoom {
  has_room: boolean;
  steps: number;
  font_floor_px: number;
  font_adjust_floor: number;
  font_floor_note: string;
}

export interface ResumeLayoutAnalysis {
  diagnosis: ResumeLayoutDiagnosis;
  fit_ladder: ResumeFitCandidate[];
  fit_room: ResumeFitRoom;
}

/** 「智能排版」的四个可动版式旋钮（与后端 resume_fill.KNOBS 逐字一致）。 */
export type ResumeFillKnob = "page_padding" | "section_gap" | "line_height" | "font_scale_adjust";

export type ResumeFillDirection = "tighten" | "expand";
export type ResumeFillTier = "regular" | "extreme";

/** 一档候选相对"点击前这一版"的旋钮增量（只含数值，不含正文）。 */
export interface ResumeFillChange {
  key: ResumeFillKnob;
  before: number;
  after: number;
}

/** 一档候选：`css` 由后端 `format_css` 同源生成，前端只负责注入预览探针。 */
export interface ResumeFillCandidate {
  key: string;
  label: string;
  direction: ResumeFillDirection;
  tier: ResumeFillTier;
  /** 合并回草稿的 format_config：四个旋钮的完整覆盖 + 非版式键原样保留。 */
  config: ResumeFormatConfig;
  css: string;
  changes: ResumeFillChange[];
}

/** 后端下发的判定阈值（前端不写死 0.82 / 0.96 / 0.70）。 */
export interface ResumeFillThresholds {
  sparse: number;
  dense: number;
  min_acceptable: number;
}

/** 极限排版的数值效果：事前确认与事后常驻警示共用。 */
export interface ResumeFillEffect {
  font_px: number;
  line_height: number;
  page_padding: number;
  section_gap: number;
}

export interface ResumeFillPlan {
  candidates: ResumeFillCandidate[];
  thresholds: ResumeFillThresholds;
  extreme_available: boolean;
  extreme_effect: ResumeFillEffect | null;
  exhausted: boolean;
}

/** `POST /resumes/{id}/layout/fill-plan` 的请求体（`extra="forbid"`，不传多余字段）。 */
export interface ResumeFillPlanRequest {
  template?: string;
  format_name?: string | null;
  font_scale?: string;
  format_config?: ResumeFormatConfig;
  page_limit: number;
  extreme?: boolean;
}

/** 喂给 AI 挑选的一档实测摘要（数值，不含正文/个人信息/CSS）。 */
export interface ResumeFillPickCandidate {
  key: string;
  label: string;
  direction: ResumeFillDirection;
  tier: ResumeFillTier;
  changes: ResumeFillChange[];
  pages_needed: number;
  last_fill: number;
  readability: string;
}

export interface ResumeFillPickRequest {
  candidates: ResumeFillPickCandidate[];
  summary?: { template?: string | null; page_limit?: number; pages_needed?: number };
}

export interface ResumeFillPickResult {
  choice: string;
  reason: string;
}
