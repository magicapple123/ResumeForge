// SPDX-License-Identifier: Apache-2.0
/** Browser interview feature models and form value shapes (local SQLite rows, not backend DTOs). */
import type { QuestionBankGroup } from "../../../types/interview";

export interface JobOption {
  id: number;
  title: string;
  company: string;
}

export interface ResumeOption {
  id: number;
  title: string;
}

export interface PrepRecord {
  id: number;
  job_id: number | null;
  job_title: string;
  company: string;
  resume_id: number | null;
  resume_title: string;
  groups: QuestionBankGroup[];
  model: string;
  created_at: string;
  updated_at: string;
}

export interface PrepWriteInput {
  job_id: number | null;
  job_title: string;
  company: string;
  resume_id: number | null;
  resume_title: string;
  groups: QuestionBankGroup[];
  /** Only used on update; inserts always store "manual". */
  model?: string;
}

export interface ExperienceRecord {
  id: number;
  title: string;
  company: string;
  position: string;
  job_id: number | null;
  content: string;
  questions: string[];
  tags: string[];
  source: string;
  difficulty: string;
  round_type: string;
  interview_date: string;
  created_at: string;
  updated_at: string;
}

export interface ExperienceWriteInput {
  title: string;
  company: string;
  position: string;
  job_id: number | null;
  content: string;
  questions: string[];
  tags: string[];
  difficulty: string;
  round_type: string;
  interview_date: string;
}

export interface ReviewRecord {
  id: number;
  job_id: number | null;
  job_title: string;
  company: string;
  resume_id: number | null;
  resume_title: string;
  questions: string[];
  /** Kept as a loose object so unknown keys from imported records survive a manual edit. */
  analysis: Record<string, unknown>;
  /** Stored verbatim; the manual editor never rewrites suggestions. */
  suggestions: unknown[];
  model: string;
  created_at: string;
  updated_at: string;
}

export interface ReviewWriteInput {
  job_id: number | null;
  job_title: string;
  company: string;
  resume_id: number | null;
  resume_title: string;
  questions: string[];
  analysis: Record<string, unknown>;
  suggestions?: unknown[];
}

export interface PrepQuestionDraft {
  question?: string;
  purpose?: string;
  answer_hint?: string;
}

export interface PrepGroupDraft {
  questions?: PrepQuestionDraft[];
}

export interface PrepFormValues {
  job_id?: number | null;
  resume_id?: number | null;
  title?: string;
  groups?: PrepGroupDraft[];
}

export interface RecordFormValues {
  title?: string;
  company?: string;
  position?: string;
  job_id?: number | null;
  interview_date?: string;
  round_type?: string;
  difficulty?: string;
  tags?: string;
  questions?: string;
  content?: string;
}

export interface ReviewFormValues {
  job_id?: number | null;
  resume_id?: number | null;
  company?: string;
  job_title?: string;
  questions?: string;
  analysis_question?: string;
  framework?: string;
  key_points?: string;
  follow_up?: string;
  pitfalls?: string;
}

export const INTERVIEW_TABS = ["prep", "records", "reviews"] as const;
export type InterviewTabKey = (typeof INTERVIEW_TABS)[number];
