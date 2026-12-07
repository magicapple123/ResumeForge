// SPDX-License-Identifier: Apache-2.0
/**
 * 建议生成历史接口（Q14-C）：只读拉取这份简历最近的建议批次，不触发模型。
 *
 * 从 `resumes.ts` 拆出（单文件 500 行预算）。历史条目只服务这一个端点，
 * 类型就近声明在此，不挤进贴近行数预算的共享 `types`。
 */
import type { ResumeSuggestion } from "../types";
import { buildQuery, request } from "./client";

/**
 * 一条历史建议记录（`GET /resumes/{id}/suggestions/history`）。
 *
 * `limit` 是 API 输出字段（后端库列为 `limit_count`，已在服务层映射）；`can_adopt` 旧数据
 * 可能为 `null`，按可采纳处理；历史视图只读，这个字段不参与前端采纳决策。
 */
export interface ResumeSuggestionHistoryItem {
  id: number;
  created_at: string;
  job_id: number | null;
  job_title: string;
  company: string | null;
  suggestions: ResumeSuggestion[];
  chars: number;
  limit: number;
  can_adopt: boolean | null;
  top_section: string | null;
}

export interface ResumeSuggestionHistoryResponse {
  items: ResumeSuggestionHistoryItem[];
}

/**
 * 读取这份简历最近的建议生成历史（只读，不触发模型）。
 *
 * 简历不存在或已在回收站时后端返回 404，前端按失败态处理。
 */
export function getResumeSuggestionHistory(
  resumeId: number,
  limit = 20,
): Promise<ResumeSuggestionHistoryResponse> {
  return request(`/resumes/${resumeId}/suggestions/history${buildQuery({ limit })}`);
}
