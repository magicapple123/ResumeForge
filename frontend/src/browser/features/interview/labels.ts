// SPDX-License-Identifier: Apache-2.0
/** Display labels, option lists and timestamp formatting for the browser interview feature. */
import type { MessageKey } from "../../../i18n";
import {
  INTERVIEW_DIFFICULTIES,
  QUESTION_BANK_TYPES,
  type InterviewDifficulty,
  type QuestionBankType,
} from "../../../types/interview";
import { EXPERIENCE_ROUND_TYPES } from "../../../types/interviewExperience";
import type { JobOption, PrepRecord, ResumeOption } from "./types";

export type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

const SEPARATOR = " \u00B7 ";

export const PREP_TYPE_LABEL_KEYS: Record<QuestionBankType, MessageKey> = {
  [QUESTION_BANK_TYPES[0]]: "browserInterview.prep.type.basic",
  [QUESTION_BANK_TYPES[1]]: "browserInterview.prep.type.project",
  [QUESTION_BANK_TYPES[2]]: "browserInterview.prep.type.hr",
};

export type RoundType = (typeof EXPERIENCE_ROUND_TYPES)[number];
export const ROUND_TYPE_LABEL_KEYS: Record<RoundType, MessageKey> = {
  [EXPERIENCE_ROUND_TYPES[0]]: "browserInterview.round.first",
  [EXPERIENCE_ROUND_TYPES[1]]: "browserInterview.round.second",
  [EXPERIENCE_ROUND_TYPES[2]]: "browserInterview.round.third",
  [EXPERIENCE_ROUND_TYPES[3]]: "browserInterview.round.hr",
  [EXPERIENCE_ROUND_TYPES[4]]: "browserInterview.round.written",
  [EXPERIENCE_ROUND_TYPES[5]]: "browserInterview.round.other",
};

export const DIFFICULTY_LABEL_KEYS: Record<InterviewDifficulty, MessageKey> = {
  [INTERVIEW_DIFFICULTIES[0]]: "browserInterview.difficulty.junior",
  [INTERVIEW_DIFFICULTIES[1]]: "browserInterview.difficulty.mid",
  [INTERVIEW_DIFFICULTIES[2]]: "browserInterview.difficulty.senior",
};

export const ROUND_TYPE_OPTIONS: readonly { value: string; labelKey: MessageKey }[] =
  EXPERIENCE_ROUND_TYPES.map((value) => ({ value, labelKey: ROUND_TYPE_LABEL_KEYS[value] }));

export const DIFFICULTY_OPTIONS: readonly { value: string; labelKey: MessageKey }[] =
  INTERVIEW_DIFFICULTIES.map((value) => ({ value, labelKey: DIFFICULTY_LABEL_KEYS[value] }));

function lookup<T extends string>(
  table: Record<T, MessageKey>,
  value: string,
): MessageKey | undefined {
  return Object.prototype.hasOwnProperty.call(table, value) ? table[value as T] : undefined;
}

export function prepTypeLabelKey(value: string): MessageKey | undefined {
  return lookup(PREP_TYPE_LABEL_KEYS, value);
}

export function roundTypeLabelKey(value: string): MessageKey | undefined {
  return lookup(ROUND_TYPE_LABEL_KEYS, value);
}

export function difficultyLabelKey(value: string): MessageKey | undefined {
  return lookup(DIFFICULTY_LABEL_KEYS, value);
}

export function prepTypeText(value: string, t: Translate): string {
  const key = prepTypeLabelKey(value);
  return key ? t(key) : value;
}

export function roundTypeText(value: string, t: Translate): string {
  const key = roundTypeLabelKey(value);
  return key ? t(key) : value;
}

export function difficultyText(value: string, t: Translate): string {
  const key = difficultyLabelKey(value);
  return key ? t(key) : value;
}

/** Desktop SQLAlchemy-compatible UTC timestamp: `YYYY-MM-DD HH:MM:SS` without T/Z. */
export function nowSqlUtc(now: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return [
    `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}-${pad(now.getUTCDate())}`,
    `${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}:${pad(now.getUTCSeconds())}`,
  ].join(" ");
}

/** Parse stored timestamps as UTC; timestamps that already carry an offset keep it. */
export function parseSqlUtc(value: string | null | undefined): Date | null {
  const text = (value ?? "").trim();
  if (!text) return null;
  let normalized = text;
  if (!/[zZ]$|[+-]\d{2}:?\d{2}$/.test(normalized)) {
    normalized = `${normalized.replace(" ", "T")}Z`;
  }
  normalized = normalized.replace(/(\.\d{3})\d+/, "$1");
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatSqlDateTime(value: string | null | undefined, locale: string): string {
  const text = (value ?? "").trim();
  if (!text) return "";
  const date = parseSqlUtc(text);
  if (!date) return text;
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function prepTitle(
  record: Pick<PrepRecord, "job_title" | "company">,
  fallback: string,
): string {
  return record.job_title.trim() || record.company.trim() || fallback;
}

export function recordTitle(
  record: { title?: string; company?: string; position?: string },
  fallback: string,
): string {
  return (
    (record.title ?? "").trim() ||
    (record.company ?? "").trim() ||
    (record.position ?? "").trim() ||
    fallback
  );
}

export function reviewTitle(
  record: { company?: string; job_title?: string },
  fallback: string,
): string {
  const parts = [(record.company ?? "").trim(), (record.job_title ?? "").trim()].filter(Boolean);
  return parts.join(SEPARATOR) || fallback;
}

export function formatJobLabel(job: Pick<JobOption, "id" | "title" | "company">): string {
  return [job.company.trim(), job.title.trim()].filter(Boolean).join(SEPARATOR) || `#${job.id}`;
}

export function formatResumeLabel(resume: Pick<ResumeOption, "id" | "title">): string {
  return resume.title.trim() || `#${resume.id}`;
}

export function relatedJobLabel(
  record: { job_id: number | null; company: string; job_title?: string; position?: string },
  jobs: readonly JobOption[],
): string {
  const linked = record.job_id == null ? undefined : jobs.find((job) => job.id === record.job_id);
  if (linked) return formatJobLabel(linked);
  return [(record.company ?? "").trim(), (record.job_title ?? record.position ?? "").trim()]
    .filter(Boolean)
    .join(SEPARATOR);
}

/** Adds a snapshot fallback option when the linked job is no longer in the live list. */
export function jobOptionsWithSnapshot(
  jobs: readonly JobOption[],
  record: { job_id: number | null; company?: string; job_title?: string; position?: string } | null,
): JobOption[] {
  if (!record || record.job_id == null || jobs.some((job) => job.id === record.job_id))
    return [...jobs];
  return [
    ...jobs,
    {
      id: record.job_id,
      title: (record.job_title ?? record.position ?? "").trim(),
      company: (record.company ?? "").trim(),
    },
  ];
}

export function resumeOptionsWithSnapshot(
  resumes: readonly ResumeOption[],
  record: { resume_id: number | null; resume_title?: string } | null,
): ResumeOption[] {
  if (
    !record ||
    record.resume_id == null ||
    resumes.some((resume) => resume.id === record.resume_id)
  ) {
    return [...resumes];
  }
  return [...resumes, { id: record.resume_id, title: (record.resume_title ?? "").trim() }];
}
