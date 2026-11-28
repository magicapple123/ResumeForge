// SPDX-License-Identifier: Apache-2.0
/** 外部简历的岗位化建议（#22）与扫描件识别（#31）。拆自 `externalResumes.ts`。 */
import { request } from "./client";
import type { ExternalResumeDetail } from "./externalResumes";
import type { ExternalResumeRevision } from "./externalResumeEdits";

// ── 岗位化建议（#22）──────────────────────────────────────────────
//
// 只给条目化建议，不改字。每条建议带一段能在简历正文里逐字定位的 `fragment`；后端校验
// 定位不到的片段不下发。

/** 建议优先级（协议值，界面按它取文案 / 颜色）。 */
export type ExternalSuggestionPriority = "high" | "medium" | "low";

export interface ExternalResumeSuggestion {
  priority: ExternalSuggestionPriority;
  issue: string;
  suggestion: string;
  /** 简历正文中逐字出现的一段原文；前端据此跳到对应编辑块。 */
  fragment: string;
}

export interface ExternalResumeSuggestions {
  resume_id: number;
  job_id: number | null;
  job_title: string;
  company: string;
  items: ExternalResumeSuggestion[];
  warnings: string[];
}

/**
 * 对照关联岗位 JD 生成岗位化建议（不修改简历）。
 *
 * 预算用 `analysis`：非流式等完整 JSON，整段生成 10–60s 是常态。
 */
export function suggestExternalResumes(id: number): Promise<ExternalResumeSuggestions> {
  return request(`/external-resumes/${id}/suggestions`, { method: "POST", budget: "analysis" });
}

// ── 扫描件 / 图片识别文字（#31）────────────────────────────────────

/** 识别结果：刷新后的详情 + 新版本（`source=recognize`）+ 识别链路来源。 */
export interface ExternalResumeRecognizeResult {
  resume: ExternalResumeDetail;
  revision: ExternalResumeRevision;
  /** `ocr` / `vision`（与面试材料链路同口径，仅展示用）。 */
  parser: string;
  warnings: string[];
}

/**
 * 识别扫描件 / 图片原件的文字，写出 `source=recognize` 新版本；失败不落 0 字版本。
 * 预算用 `recognition`：多页扫描件 OCR / 视觉识别有长尾。
 */
export function recognizeExternalResume(id: number): Promise<ExternalResumeRecognizeResult> {
  return request(`/external-resumes/${id}/recognize-text`, {
    method: "POST",
    budget: "recognition",
  });
}
