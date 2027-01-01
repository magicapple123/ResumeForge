// SPDX-License-Identifier: Apache-2.0
/** Shared Lite interview types and JSON helpers (keeps repositories small and reusable). */

export type Json = Record<string, unknown>;

export interface BankQuestion extends Json {
  question: string;
  type?: string;
  purpose?: string;
  answer_hint?: string;
  reference_answer?: string;
  user_answer?: string;
  grade?: Json;
  answer_history?: unknown[];
  [key: string]: unknown;
}

export interface BankGroup extends Json {
  type: string;
  questions: BankQuestion[];
}

export interface BankRecord extends Json {
  id: number;
  job_id: number | null;
  job_title: string;
  company: string;
  resume_id: number | null;
  resume_title: string;
  groups: BankGroup[];
  model: string;
  created_at: string;
  updated_at: string;
}

export interface LiteJob {
  id: number;
  title: string;
  company: string;
  location: string;
  salary: string;
  job_type: string;
  description: string;
  requirements: string;
  additional_info: string;
  tags: string;
}

export interface LiteResume {
  id: number;
  title: string;
  content: unknown;
}

export interface InterviewSession extends Json {
  id: number;
  title: string;
  job_id: number | null;
  job_title: string;
  company: string;
  resume_id: number | null;
  resume_title: string;
  job_material_name: string;
  job_material_text: string;
  resume_material_name: string;
  resume_material_text: string;
  duration_seconds: number;
  interview_type: string;
  difficulty: string;
  interviewer_style: string;
  rounds: number;
  rounds_min: number | null;
  persona: string;
  focus: string;
  status: string;
  follow_up_closed_at: string | null;
  report: Json;
  model: string;
  created_at: string;
  updated_at: string;
}

export interface InterviewMessage extends Json {
  id: number;
  session_id: number;
  role: string;
  phase: string;
  content: string;
  context: Json;
  status: string;
  error: string;
  created_at: string;
}

export interface ReviewRecord extends Json {
  id: number;
  job_id: number | null;
  job_title: string;
  company: string;
  resume_id: number | null;
  resume_title: string;
  questions: string[];
  analysis: Json;
  suggestions: string[];
  model: string;
  created_at: string;
  updated_at: string;
  title?: string;
  material?: string;
}

export type RawRow = Record<string, unknown>;
export type Raw = RawRow;

export function sqlNow(now: Date = new Date()): string {
  return now.toISOString().slice(0, 19).replace("T", " ");
}

export function str(value: unknown): string {
  return typeof value === "string"
    ? value
    : value === null || value === undefined
      ? ""
      : String(value);
}

export function num(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function obj(value: unknown): Json {
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Json) : {};
    } catch {
      return {};
    }
  }
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {};
}

export function arr(value: unknown): unknown[] {
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return Array.isArray(value) ? value : [];
}

export function extraColumns(row: RawRow, known: readonly string[]): Json {
  const extra: Json = {};
  for (const key of Object.keys(row)) if (!known.includes(key)) extra[key] = row[key];
  return extra;
}
