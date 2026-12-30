// SPDX-License-Identifier: Apache-2.0
/**
 * R09: pure helpers for single-question five-dimension grading records.
 *
 * A grade record stores the score, the five dimensions (null when the model did not
 * score one), structured feedback and a snapshot (raw answer + stem/reference) of what
 * was graded. Comparing the snapshot hashes against the live question detects edits:
 * a stale record stays stored but is never presented as the current valid score.
 */
import type { AnswerGradeResult } from "../../../core/ai/types";
import { cloneGroups, flattenQuestions } from "./liteBankRepo";
import type { BankGroup, BankQuestion, Json } from "./liteRepoShared";

export const GRADE_DIM_KEYS = ["relevance", "structure", "evidence", "job", "delivery"] as const;
export type GradeDimKey = (typeof GRADE_DIM_KEYS)[number];

export interface GradeSnapshot {
  answer: string;
  /** Question stem + reference answer, joined so either edit invalidates the grade. */
  question: string;
}

export interface GradeMeta {
  model: string;
  mode: string;
}

export interface GradeView {
  /** null = unscored (absent/invalid), never a fabricated 0. */
  score: number | null;
  dimensions: Record<GradeDimKey, number | null>;
  summary: string;
  strengths: string[];
  weaknesses: string[];
  suggestions: string[];
  improved: string;
}

function normalizeText(value: string): string {
  return value.replace(/\r\n/g, "\n").trim();
}

/** Deterministic FNV-1a 32-bit hash used only to detect edits to the graded snapshot. */
export function snapshotHash(text: string): string {
  const input = normalizeText(text);
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${input.length.toString(16)}-${hash.toString(16)}`;
}

export function snapshotOf(
  question: Pick<BankQuestion, "question" | "reference_answer" | "user_answer">,
): GradeSnapshot {
  return {
    answer: String(question.user_answer ?? ""),
    question: `${String(question.question ?? "")}\n${String(question.reference_answer ?? "")}`,
  };
}

function validScore(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value < 0 || value > 100) return null;
  return Math.round(value);
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function listOf(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === "string" ? item : item == null ? "" : String(item)))
      .filter((item) => item !== "");
  }
  if (typeof value === "string" && value.trim() !== "") return [value];
  return [];
}

/** Tolerant view of a stored grade (new five-dimension shape or legacy flat shape). */
export function readGradeView(grade: Json | null | undefined): GradeView | null {
  if (!grade || typeof grade !== "object" || Array.isArray(grade)) return null;
  const rawDims =
    grade.dimensions && typeof grade.dimensions === "object" && !Array.isArray(grade.dimensions)
      ? (grade.dimensions as Json)
      : {};
  const dimensions = {} as Record<GradeDimKey, number | null>;
  for (const key of GRADE_DIM_KEYS) dimensions[key] = validScore(rawDims[key]);
  let suggestions = listOf(grade.suggestions);
  const suggestion = textOf(grade.suggestion);
  if (suggestions.length === 0 && suggestion) suggestions = [suggestion];
  return {
    score: validScore(grade.score),
    dimensions,
    summary: textOf(grade.summary),
    strengths: listOf(grade.strengths),
    weaknesses: listOf(grade.weaknesses),
    suggestions,
    improved: textOf(grade.improved_answer),
  };
}

/**
 * True when the stored grade no longer describes the live question.
 * Legacy grades never recorded a snapshot, so they cannot be proven current → stale.
 */
export function gradeIsStale(
  grade: Json | null | undefined,
  question: Pick<BankQuestion, "question" | "reference_answer" | "user_answer">,
): boolean {
  if (!grade || typeof grade !== "object") return false;
  const answerHash = textOf(grade.answer_hash);
  const questionHash = textOf(grade.question_hash);
  if (!answerHash || !questionHash) return true;
  const current = snapshotOf(question);
  return (
    answerHash !== snapshotHash(current.answer) || questionHash !== snapshotHash(current.question)
  );
}

/** Persisted grade record: five dimensions + structured text + the graded snapshot. */
export function buildGradeRecord(
  result: Partial<AnswerGradeResult>,
  meta: GradeMeta,
  snapshot: GradeSnapshot,
  at: string = new Date().toISOString(),
): Json {
  const dims =
    result.dimensions && typeof result.dimensions === "object" ? result.dimensions : undefined;
  const record: Json = {
    dimensions: {
      relevance: validScore(dims?.relevance),
      structure: validScore(dims?.structure),
      evidence: validScore(dims?.evidence),
      job: validScore(dims?.job),
      delivery: validScore(dims?.delivery),
    },
    summary: textOf(result.summary),
    strengths: listOf(result.strengths),
    weaknesses: listOf(result.weaknesses),
    improved_answer: textOf(result.improved_answer),
    model: meta.model,
    mode: meta.mode,
    graded_at: at,
    answer_snapshot: snapshot.answer,
    question_snapshot: snapshot.question,
    answer_hash: snapshotHash(snapshot.answer),
    question_hash: snapshotHash(snapshot.question),
  };
  const score = validScore(result.score);
  if (score !== null) record.score = score;
  const listed = listOf(result.suggestions);
  const suggestion = textOf(result.suggestion) || listed.join("\n");
  record.suggestion = suggestion;
  record.suggestions = listed.length > 0 ? listed : suggestion ? [suggestion] : [];
  return record;
}

/** One `answer_history` entry: kept alongside the grade so old attempts remain visible. */
export function gradeHistoryEntry(record: Json, answer: string, at: string): Json {
  const summary = textOf(record.summary);
  const suggestions = listOf(record.suggestions);
  return {
    score: validScore(record.score),
    answer,
    feedback: summary || textOf(record.suggestion) || suggestions[0] || "",
    summary,
    dimensions: record.dimensions ?? {},
    at,
  };
}

/**
 * Apply a grade result to one flattened question: replaces `grade` (refreshing the
 * snapshot) and appends to `answer_history` without touching earlier entries.
 */
export function applyGradeToGroups(
  groups: BankGroup[],
  index: number,
  result: Partial<AnswerGradeResult>,
  meta: GradeMeta,
  snapshot: GradeSnapshot,
  at: string = new Date().toISOString(),
): BankGroup[] {
  const next = cloneGroups(groups);
  const target = flattenQuestions(next)[index];
  if (!target) return next;
  const record = buildGradeRecord(result, meta, snapshot, at);
  const history = Array.isArray(target.answer_history) ? [...target.answer_history] : [];
  history.push(gradeHistoryEntry(record, snapshot.answer, at));
  target.grade = record;
  target.answer_history = history;
  return next;
}
