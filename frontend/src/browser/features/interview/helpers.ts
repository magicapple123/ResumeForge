// SPDX-License-Identifier: Apache-2.0
/** Pure parsing, validation and draft helpers for the browser interview feature. */
import type { MessageKey } from "../../../i18n";
import { QUESTION_BANK_TYPES, type QuestionBankGroup } from "../../../types/interview";
import type { InterviewTabKey, PrepFormValues } from "./types";

export function normalizeTab(value: string | null | undefined): InterviewTabKey {
  return value === "records" || value === "reviews" ? value : "prep";
}

export function parsePositiveInt(value: string | null | undefined): number | null {
  const text = (value ?? "").trim();
  if (!/^\d+$/.test(text)) return null;
  const parsed = Number(text);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

/** AI workbench deep link: workflow is always explicit; jobId is omitted when nothing is selected. */
export function buildAiPrepPath(jobId: number | null): string {
  const params = new URLSearchParams();
  params.set("workflow", "interview_prep");
  if (jobId != null && Number.isSafeInteger(jobId) && jobId > 0) params.set("jobId", String(jobId));
  return `/ai?${params.toString()}`;
}

export function isValidDateOnly(value: string | null | undefined): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((value ?? "").trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

export function splitLines(value: string | null | undefined): string[] {
  return (value ?? "")
    .split(/\r?\n|\r/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function joinLines(items: readonly string[]): string {
  return items.join("\n");
}

/** Tags accept commas (half/full width), semicolons and newlines; duplicates are dropped. */
export function parseTags(value: string | null | undefined): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const part of (value ?? "").split(/[,;\uFF0C\uFF1B\r\n]+/)) {
    const tag = part.trim();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
  }
  return tags;
}

export function joinTags(items: readonly string[]): string {
  return items.join(", ");
}

export function asText(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

export function toNullableId(value: unknown): number | null {
  if (typeof value === "number") return Number.isInteger(value) && value > 0 ? value : null;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

function parseJson(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const text = value.trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function parseStringArray(value: unknown): string[] {
  const parsed = parseJson(value);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function parseUnknownArray(value: unknown): unknown[] {
  const parsed = parseJson(value);
  return Array.isArray(parsed) ? parsed : [];
}

/** Always returns the three known groups in QUESTION_BANK_TYPES order. */
export function normalizePrepGroups(value: unknown): QuestionBankGroup[] {
  const parsed = parseJson(value);
  const rawGroups = Array.isArray(parsed) ? parsed : [];
  return QUESTION_BANK_TYPES.map((type) => {
    const questions: QuestionBankGroup["questions"] = [];
    for (const rawGroup of rawGroups) {
      if (!rawGroup || typeof rawGroup !== "object") continue;
      const group = rawGroup as { type?: unknown; questions?: unknown };
      if (asText(group.type) !== type || !Array.isArray(group.questions)) continue;
      for (const rawQuestion of group.questions) {
        if (!rawQuestion || typeof rawQuestion !== "object") continue;
        const item = rawQuestion as {
          question?: unknown;
          purpose?: unknown;
          answer_hint?: unknown;
        };
        const question = asText(item.question).trim();
        const purpose = asText(item.purpose).trim();
        const answer_hint = asText(item.answer_hint).trim();
        if (!question && !purpose && !answer_hint) continue;
        questions.push({ question, purpose, answer_hint });
      }
    }
    return { type, questions };
  });
}

export function prepGroupsToFormValue(groups: unknown): PrepFormValues["groups"] {
  return normalizePrepGroups(groups).map((group) => ({
    questions: group.questions.map((item) => ({
      question: item.question,
      purpose: item.purpose ?? "",
      answer_hint: item.answer_hint ?? "",
    })),
  }));
}

export function prepQuestionCount(groups: readonly QuestionBankGroup[]): number {
  return groups.reduce(
    (sum, group) => sum + (Array.isArray(group.questions) ? group.questions.length : 0),
    0,
  );
}

export type PrepGroupsResult =
  { ok: true; groups: QuestionBankGroup[] } | { ok: false; errorKey: MessageKey };

/** Trims rows, drops wholly empty rows, requires a question per non-empty row and at least one overall. */
export function collectPrepGroups(groups: PrepFormValues["groups"] | undefined): PrepGroupsResult {
  const result: QuestionBankGroup[] = [];
  let total = 0;
  for (let index = 0; index < QUESTION_BANK_TYPES.length; index += 1) {
    const type = QUESTION_BANK_TYPES[index];
    const rows = groups?.[index]?.questions ?? [];
    const items: QuestionBankGroup["questions"] = [];
    for (const row of rows) {
      const question = (row.question ?? "").trim();
      const purpose = (row.purpose ?? "").trim();
      const answerHint = (row.answer_hint ?? "").trim();
      if (!question && !purpose && !answerHint) continue;
      if (!question) return { ok: false, errorKey: "browserInterview.prep.itemNeedsQuestion" };
      items.push({ question, purpose, answer_hint: answerHint });
    }
    total += items.length;
    result.push({ type, questions: items });
  }
  if (total === 0) return { ok: false, errorKey: "browserInterview.prep.needQuestion" };
  return { ok: true, groups: result };
}

export function parseAnalysis(value: unknown): Record<string, unknown> {
  const parsed = parseJson(value);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? { ...(parsed as Record<string, unknown>) }
    : {};
}

export function analysisText(
  analysis: Record<string, unknown>,
  key: "question" | "framework",
): string {
  const value = analysis[key];
  return typeof value === "string" ? value.trim() : "";
}

export function analysisList(
  analysis: Record<string, unknown>,
  key: "key_points" | "follow_up" | "pitfalls",
): string[] {
  const value = analysis[key];
  if (Array.isArray(value)) {
    return value
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim())
      .filter(Boolean);
  }
  if (typeof value === "string") return splitLines(value);
  return [];
}

export function analysisFocusQuestion(analysis: Record<string, unknown>): string {
  return analysisText(analysis, "question");
}

export function analysisFramework(analysis: Record<string, unknown>): string {
  return analysisText(analysis, "framework");
}

export function analysisKeyPoints(analysis: Record<string, unknown>): string[] {
  return analysisList(analysis, "key_points");
}

export function analysisFollowUps(analysis: Record<string, unknown>): string[] {
  return analysisList(analysis, "follow_up");
}

export function analysisPitfalls(analysis: Record<string, unknown>): string[] {
  return analysisList(analysis, "pitfalls");
}

export interface AnalysisFormValues {
  question: string;
  framework: string;
  keyPoints: string;
  followUp: string;
  pitfalls: string;
}

export function analysisFormValues(analysis: Record<string, unknown>): AnalysisFormValues {
  return {
    question: analysisText(analysis, "question"),
    framework: analysisText(analysis, "framework"),
    keyPoints: joinLines(analysisList(analysis, "key_points")),
    followUp: joinLines(analysisList(analysis, "follow_up")),
    pitfalls: joinLines(analysisList(analysis, "pitfalls")),
  };
}

export interface AnalysisDraft {
  question?: string;
  framework?: string;
  keyPoints?: string;
  followUp?: string;
  pitfalls?: string;
}

/** Overwrites the five known fields and keeps any unknown keys from imported records. */
export function mergeAnalysis(existing: unknown, draft: AnalysisDraft): Record<string, unknown> {
  const base = parseAnalysis(existing);
  return {
    ...base,
    question: (draft.question ?? "").trim(),
    framework: (draft.framework ?? "").trim(),
    key_points: splitLines(draft.keyPoints),
    follow_up: splitLines(draft.followUp),
    pitfalls: splitLines(draft.pitfalls),
  };
}

export const ANALYSIS_KNOWN_KEYS = [
  "question",
  "framework",
  "key_points",
  "follow_up",
  "pitfalls",
] as const;

export function unknownAnalysisEntries(analysis: Record<string, unknown>): [string, unknown][] {
  const known = new Set<string>(ANALYSIS_KNOWN_KEYS);
  return Object.entries(analysis).filter(([key, value]) => !known.has(key) && value !== undefined);
}

export function analysisHasContent(analysis: Record<string, unknown>): boolean {
  return Boolean(
    analysisText(analysis, "question") ||
    analysisText(analysis, "framework") ||
    analysisList(analysis, "key_points").length ||
    analysisList(analysis, "follow_up").length ||
    analysisList(analysis, "pitfalls").length ||
    unknownAnalysisEntries(analysis).length,
  );
}

export function reviewHasContent(
  company: string,
  jobTitle: string,
  questions: readonly string[],
  analysis: Record<string, unknown>,
): boolean {
  return Boolean(
    company.trim() || jobTitle.trim() || questions.length || analysisHasContent(analysis),
  );
}
