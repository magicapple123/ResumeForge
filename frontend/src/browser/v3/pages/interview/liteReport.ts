// SPDX-License-Identifier: Apache-2.0
/**
 * R09: pure helpers for the four-dimension interview report.
 *
 * The report view is read tolerantly from `interview_session.report` (new shape or legacy
 * shape): missing scores/dimensions stay null and render as "—"/未评分, never as 0.
 * Q&A pairs come from the session messages; report evidence entries (rounds / basis /
 * questions) carrying an index or the question text are located back onto those pairs.
 */
import type { InterviewReviewResult } from "../../../core/ai/types";
import type { InterviewMessage, Json } from "./liteRepoShared";

export const REPORT_DIM_KEYS = ["professional", "delivery", "match", "depth"] as const;
export type ReportDimKey = (typeof REPORT_DIM_KEYS)[number];

export interface ReportRound {
  question: string;
  answer: string;
  feedback: string;
  index: number | null;
}

export interface ReportView {
  graded: boolean;
  score: number | null;
  dimensions: Record<ReportDimKey, number | null>;
  summary: string;
  basis: string[];
  strengths: string[];
  weaknesses: string[];
  suggestions: string[];
  focus: string[];
  questions: string[];
  rounds: ReportRound[];
}

export interface QaPair {
  /** 1-based ordinal of the answer in the Q&A list (used for evidence matching). */
  order: number;
  question: string;
  answer: string;
  /** 0-based plan index stored on the question message, when present. */
  index: number | null;
}

export interface PairEvidence {
  evidence: boolean;
  feedback: string;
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

function roundsOf(value: unknown): ReportRound[] {
  if (!Array.isArray(value)) return [];
  const rounds: ReportRound[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const record = item as Json;
    const question = textOf(record.question);
    const answer = textOf(record.answer);
    const feedback = textOf(record.feedback);
    if (!question && !answer && !feedback) continue;
    const rawIndex = record.index;
    const index =
      typeof rawIndex === "number" && Number.isFinite(rawIndex) && rawIndex > 0
        ? Math.trunc(rawIndex)
        : null;
    rounds.push({ question, answer, feedback, index });
  }
  return rounds;
}

/** Tolerant view of `session.report` (four dimensions + evidence + legacy fields). */
export function readReportView(report: Json | null | undefined): ReportView {
  const source = report && typeof report === "object" && !Array.isArray(report) ? report : {};
  const rawDims =
    source.dimensions && typeof source.dimensions === "object" && !Array.isArray(source.dimensions)
      ? (source.dimensions as Json)
      : {};
  const dimensions = {} as Record<ReportDimKey, number | null>;
  for (const key of REPORT_DIM_KEYS) dimensions[key] = validScore(rawDims[key]);
  return {
    graded: source.graded === true,
    score: validScore(source.score),
    dimensions,
    summary: textOf(source.summary),
    basis: listOf(source.basis),
    strengths: listOf(source.strengths),
    weaknesses: listOf(source.weaknesses),
    suggestions: listOf(source.suggestions),
    focus: listOf(source.focus),
    questions: listOf(source.questions),
    rounds: roundsOf(source.rounds),
  };
}

/** Seconds → "mm:ss" (clamped at 0; malformed input renders "00:00"). */
export function formatDuration(value: unknown): string {
  const raw = Number(value);
  const total = Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/** Pair assistant questions with the following user answers, in order. */
export function qaPairsOf(messages: InterviewMessage[]): QaPair[] {
  const pairs: QaPair[] = [];
  let pending: { question: string; index: number | null } | null = null;
  for (const item of messages) {
    const content = typeof item.content === "string" ? item.content.trim() : "";
    if (!content) continue;
    if (item.role === "assistant") {
      const context = item.context && typeof item.context === "object" ? item.context : {};
      if (Boolean(context.done) || context.kind === "feedback") continue;
      const rawIndex = context.index;
      const parsed = typeof rawIndex === "number" ? rawIndex : Number(rawIndex);
      const index =
        rawIndex !== undefined && rawIndex !== null && Number.isFinite(parsed) && parsed >= 0
          ? Math.trunc(parsed)
          : null;
      pending = { question: content, index };
      continue;
    }
    if (item.role !== "user") continue;
    pairs.push({
      order: pairs.length + 1,
      question: pending?.question ?? "",
      answer: content,
      index: pending?.index ?? null,
    });
  }
  return pairs;
}

function normalize(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

function textMatch(question: string, candidate: string): boolean {
  if (!question || !candidate) return false;
  if (candidate.includes(question) || question.includes(candidate)) return true;
  const snippet = question.slice(0, Math.min(10, question.length));
  return snippet.length >= 4 && candidate.includes(snippet);
}

function mentionsOrdinal(text: string, order: number): boolean {
  const patterns = [
    new RegExp(`第\\s*${order}\\s*[轮题]`), // i18n-ok: 匹配用户回答中的轮次字样（内部逻辑）
    new RegExp(`第\\s*${order}\\s*个问题`), // i18n-ok: 匹配用户回答中的轮次字样（内部逻辑）
    new RegExp(`(^|[^a-z0-9])round\\s*${order}([^0-9]|$)`),
    new RegExp(`(^|[^a-z0-9])q\\s*${order}([^0-9]|$)`),
  ];
  return patterns.some((pattern) => pattern.test(text));
}

/**
 * Locate report evidence on one Q&A pair: a `rounds` entry matches by 1-based index or
 * by question text; `basis`/`questions` entries match by "第N轮/题" or question text.
 */
export function evidenceForPair(pair: QaPair, report: ReportView): PairEvidence {
  const question = normalize(pair.question);
  for (const round of report.rounds) {
    const byIndex = round.index !== null && round.index === pair.order;
    if (byIndex || textMatch(question, normalize(round.question))) {
      return { evidence: true, feedback: round.feedback };
    }
  }
  for (const entry of [...report.basis, ...report.questions]) {
    const candidate = normalize(entry);
    if (!candidate) continue;
    if (mentionsOrdinal(candidate, pair.order) || textMatch(question, candidate)) {
      return { evidence: true, feedback: "" };
    }
  }
  return { evidence: false, feedback: "" };
}

/**
 * Fields written into `session.report` from an `interview_review` result.
 * Without any valid user answer nothing is scored: score/dimensions become null and
 * `graded` stays false (the report then shows 未评分 / 无有效回答, never 0).
 */
export function reportPatchFromReview(
  review: Partial<InterviewReviewResult>,
  options: { hasAnswers: boolean; model: string; at?: string },
): Json {
  const at = options.at ?? new Date().toISOString();
  const rawScore = validScore(review.score);
  const scored = options.hasAnswers && rawScore !== null;
  const dims =
    review.dimensions && typeof review.dimensions === "object" ? review.dimensions : undefined;
  const dim = (value: unknown): number | null => (options.hasAnswers ? validScore(value) : null);
  const patch: Json = {
    score: scored ? rawScore : null,
    dimensions: {
      professional: dim(dims?.professional),
      delivery: dim(dims?.delivery),
      match: dim(dims?.match),
      depth: dim(dims?.depth),
    },
    summary: textOf(review.summary),
    basis: listOf(review.basis),
    strengths: listOf(review.strengths),
    weaknesses: listOf(review.weaknesses),
    suggestions: listOf(review.suggestions),
    focus: listOf(review.focus),
    questions: listOf(review.questions),
    graded: scored,
    no_answers: !options.hasAnswers,
    graded_at: at,
    model: options.model,
  };
  if (Array.isArray(review.rounds)) {
    patch.rounds = review.rounds.map((round) => ({
      question: textOf(round?.question),
      answer: textOf(round?.answer),
      ...(round?.feedback ? { feedback: textOf(round.feedback) } : {}),
      ...(typeof round?.index === "number" && round.index > 0
        ? { index: Math.trunc(round.index) }
        : {}),
    }));
  }
  return patch;
}
