// SPDX-License-Identifier: Apache-2.0
/** Tolerant parsers for the ResumeForge Lite AI workflows (extracted to keep files small). */
import type {
  AnswerGradeDimensions,
  AnswerGradeResult,
  InterviewReviewDimensions,
  InterviewReviewResult,
  InterviewReviewRound,
  InterviewTurnResult,
  JobExtractResult,
} from "./types";

type JsonObject = Record<string, unknown>;
export type LiteParseOutcome<T> = { ok: true; value: T } | { ok: false; detail: string };

function pick(record: JsonObject, ...keys: string[]): unknown {
  for (const key of keys) {
    const value = record[key];
    if (value !== undefined && value !== null) return value;
  }
  return undefined;
}

function asText(value: unknown): string | null {
  if (typeof value === "string") {
    const text = value.trim();
    return text || null;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function list(value: unknown): string[] {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) {
    return value.flatMap((item) => list(item)).filter((item) => item !== "");
  }
  const text = asText(value) ?? "";
  if (!text) return [];
  return text
    .split(/\r?\n|[,\uFF0C;\uFF1B]/)
    .map((line) => line.replace(/^\s*(?:[-*\u2022\u00b7]|\d{1,2}[.)])\s*/, "").trim())
    .filter((line) => line !== "");
}

function text(value: unknown): string {
  if (Array.isArray(value)) return list(value).join("\n");
  return asText(value) ?? "";
}

function bool(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") return ["true", "1", "yes"].includes(value.trim().toLowerCase());
  return false;
}

function parseJobExtract(record: JsonObject): LiteParseOutcome<JobExtractResult> {
  const value: JobExtractResult = {
    title: "",
    company: "",
    location: "",
    salary: "",
    job_type: "",
    description: "",
    requirements: "",
    tags: [],
  };
  value.title = text(pick(record, "title", "job_title", "position", "name"));
  value.company = text(pick(record, "company", "company_name", "employer"));
  value.location = text(pick(record, "location", "city", "work_location"));
  value.salary = text(pick(record, "salary", "salary_range", "pay"));
  value.job_type = text(pick(record, "job_type", "type", "employment_type"));
  value.description = text(pick(record, "description", "responsibilities", "duties"));
  value.requirements = text(pick(record, "requirements", "qualifications", "requirement"));
  value.tags = list(pick(record, "tags", "keywords", "skills"));
  if (!value.title && !value.company && !value.description && !value.requirements) {
    return { ok: false, detail: "missing:content" };
  }
  return { ok: true, value };
}

function parseInterviewTurn(record: JsonObject): LiteParseOutcome<InterviewTurnResult> {
  const done = bool(pick(record, "done", "finished", "ended"));
  const reply = text(pick(record, "reply", "feedback", "comment", "response"));
  const question = done ? "" : text(pick(record, "question", "next_question", "nextQuestion"));
  if (!reply && !question && !done) return { ok: false, detail: "missing:reply" };
  return {
    ok: true,
    value: {
      reply,
      question,
      follow_up: bool(pick(record, "follow_up", "followUp", "is_follow_up")),
      done,
    },
  };
}

function numericOf(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim() !== "") return Number(value.trim());
  return NaN;
}

/** Overall 0-100 integer: tolerates "86分" via parseFloat and clamps out-of-range values. */
function clampedScore(value: unknown): number | undefined {
  let parsed = NaN;
  if (typeof value === "number") parsed = value;
  else if (typeof value === "string" && value.trim() !== "")
    parsed = Number.parseFloat(value.trim());
  if (!Number.isFinite(parsed)) return undefined;
  return Math.max(0, Math.min(100, Math.round(parsed)));
}

/**
 * Dimension sub-score: only a finite number inside 0-100 counts. Missing, non-numeric or
 * out-of-range values stay undefined so the UI shows "—" instead of a fabricated 0.
 */
function scoreInRange(value: unknown): number | undefined {
  const parsed = numericOf(value);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) return undefined;
  return Math.round(parsed);
}

function asRecord(value: unknown): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as JsonObject) : {};
}

/** Read a dimension from the nested `dimensions` object first, then from flat aliases. */
function dimensionOf(record: JsonObject, aliases: readonly string[]): number | undefined {
  const sources = [
    asRecord(pick(record, "dimensions", "dims", "dimension_scores", "dimensionScores", "scores")),
    record,
  ];
  for (const source of sources) {
    for (const alias of aliases) {
      const raw = source[alias];
      if (raw !== undefined && raw !== null) return scoreInRange(raw);
    }
  }
  return undefined;
}

function hasNumber(values: object): boolean {
  return Object.values(values).some((value) => typeof value === "number");
}

const GRADE_DIM_ALIASES: Record<keyof AnswerGradeDimensions, readonly string[]> = {
  relevance: ["relevance", "relevance_score", "dim_relevance", "on_topic", "content"],
  structure: ["structure", "structure_score", "dim_structure", "logic", "organization"],
  evidence: ["evidence", "evidence_score", "dim_evidence", "specificity", "concreteness"],
  job: ["job", "job_score", "dim_job", "job_relevance", "job_fit", "match"],
  delivery: ["delivery", "delivery_score", "dim_delivery", "expression", "delivery_sense"],
};

const REVIEW_DIM_ALIASES: Record<keyof InterviewReviewDimensions, readonly string[]> = {
  professional: [
    "professional",
    "professional_skill",
    "dim_professional",
    "professionalism",
    "expertise",
    "knowledge",
  ],
  delivery: ["delivery", "dim_delivery", "expression", "communication", "presentation"],
  match: ["match", "dim_match", "job_match", "job_fit", "fit", "relevance"],
  depth: ["depth", "dim_depth", "insight", "adaptability", "resilience", "thinking"],
};

function linesOf(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*\u2022\u00b7]|\d{1,2}[.)])\s*/, "").trim())
    .filter((line) => line !== "");
}

/** Scoring basis: accepts a newline string, string[] or [{ reason/text/point }] array. */
function basisList(value: unknown): string[] {
  const single = (item: unknown): string[] => {
    if (item && typeof item === "object" && !Array.isArray(item)) {
      const nested = text(
        pick(
          item as JsonObject,
          "text",
          "reason",
          "point",
          "evidence",
          "basis",
          "description",
          "detail",
          "note",
          "content",
        ),
      );
      return nested ? linesOf(nested) : [];
    }
    const raw = asText(item);
    return raw ? linesOf(raw) : [];
  };
  if (Array.isArray(value)) return value.flatMap(single);
  return single(value);
}

/** String list that also accepts objects carrying a `question`/`text` field. */
function plainList(value: unknown): string[] {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) {
    return value.flatMap((item) => {
      if (item && typeof item === "object" && !Array.isArray(item)) {
        const nested = text(pick(item as JsonObject, "question", "text", "content", "q"));
        return nested ? [nested] : [];
      }
      return list(item);
    });
  }
  return list(value);
}

function parseRounds(value: unknown): InterviewReviewRound[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const rounds: InterviewReviewRound[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const record = item as JsonObject;
    const question = text(pick(record, "question", "q", "text", "content"));
    const answer = text(
      pick(record, "answer", "user_answer", "candidate_answer", "response", "reply_answer"),
    );
    if (!question && !answer) continue;
    const feedback = text(pick(record, "feedback", "comment", "review", "note", "reply"));
    const rawIndex = pick(record, "index", "round", "order", "no");
    const parsedIndex = numericOf(rawIndex);
    const round: InterviewReviewRound = { question, answer };
    if (feedback) round.feedback = feedback;
    if (Number.isFinite(parsedIndex) && parsedIndex > 0) round.index = Math.trunc(parsedIndex);
    rounds.push(round);
  }
  return rounds.length > 0 ? rounds : undefined;
}

function parseAnswerGrade(record: JsonObject): LiteParseOutcome<AnswerGradeResult> {
  const score = clampedScore(pick(record, "score", "rating", "points"));
  const dimensions: AnswerGradeDimensions = {
    relevance: dimensionOf(record, GRADE_DIM_ALIASES.relevance),
    structure: dimensionOf(record, GRADE_DIM_ALIASES.structure),
    evidence: dimensionOf(record, GRADE_DIM_ALIASES.evidence),
    job: dimensionOf(record, GRADE_DIM_ALIASES.job),
    delivery: dimensionOf(record, GRADE_DIM_ALIASES.delivery),
  };
  const summary = text(pick(record, "summary", "overall", "overall_comment", "comment"));
  const strengths = list(pick(record, "strengths", "pros", "highlights", "advantages"));
  const weaknesses = list(pick(record, "weaknesses", "cons", "issues", "improvements"));
  const suggestionText = text(pick(record, "suggestion", "advice", "key_suggestion"));
  const listed = list(
    pick(record, "suggestions", "improvement_suggestions", "action_items", "actions"),
  );
  const suggestions = listed.length > 0 ? listed : suggestionText ? [suggestionText] : [];
  const suggestion = suggestionText || suggestions.join("\n");
  const improved = text(
    pick(
      record,
      "improved_answer",
      "improvedAnswer",
      "improved",
      "reference_answer",
      "sample_answer",
    ),
  );
  if (
    score === undefined &&
    !hasNumber(dimensions) &&
    !summary &&
    !suggestion &&
    !improved &&
    strengths.length === 0 &&
    weaknesses.length === 0 &&
    suggestions.length === 0
  ) {
    return { ok: false, detail: "empty:grade" };
  }
  return {
    ok: true,
    value: {
      score,
      dimensions,
      summary,
      strengths,
      weaknesses,
      suggestion,
      suggestions,
      improved_answer: improved,
    },
  };
}

function parseInterviewReview(record: JsonObject): LiteParseOutcome<InterviewReviewResult> {
  const summary = text(pick(record, "summary", "overview", "conclusion"));
  const score = clampedScore(pick(record, "score", "rating", "points"));
  const dimensions: InterviewReviewDimensions = {
    professional: dimensionOf(record, REVIEW_DIM_ALIASES.professional),
    delivery: dimensionOf(record, REVIEW_DIM_ALIASES.delivery),
    match: dimensionOf(record, REVIEW_DIM_ALIASES.match),
    depth: dimensionOf(record, REVIEW_DIM_ALIASES.depth),
  };
  const basis = basisList(
    pick(record, "basis", "basis_list", "scoring_basis", "evidence", "rationale"),
  );
  if (!summary && score === undefined && !hasNumber(dimensions) && basis.length === 0) {
    return { ok: false, detail: "missing:summary" };
  }
  const value: InterviewReviewResult = {
    score,
    dimensions,
    summary,
    basis,
    strengths: list(pick(record, "strengths", "highlights", "pros")),
    weaknesses: list(pick(record, "weaknesses", "issues", "cons")),
    suggestions: list(pick(record, "suggestions", "advice", "actions")),
    focus: list(
      pick(record, "focus", "focus_areas", "practice_focus", "directions", "improvements"),
    ),
    questions: plainList(pick(record, "questions", "followUps", "follow_ups")),
  };
  const rounds = parseRounds(pick(record, "rounds", "round_list", "turns"));
  if (rounds) value.rounds = rounds;
  return { ok: true, value };
}

export type LiteWorkflowData =
  JobExtractResult | InterviewTurnResult | AnswerGradeResult | InterviewReviewResult;

export function parseLiteRecord(
  workflow: string,
  record: JsonObject,
): LiteParseOutcome<LiteWorkflowData> | null {
  if (workflow === "job_extract") return parseJobExtract(record);
  if (workflow === "interview_turn") return parseInterviewTurn(record);
  if (workflow === "answer_grade") return parseAnswerGrade(record);
  if (workflow === "interview_review") return parseInterviewReview(record);
  return null;
}
