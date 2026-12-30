// SPDX-License-Identifier: Apache-2.0
/** Tolerant parsers for the ResumeForge Lite AI workflows (extracted to keep files small). */
import type {
  AnswerGradeResult,
  InterviewReviewResult,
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

function parseAnswerGrade(record: JsonObject): LiteParseOutcome<AnswerGradeResult> {
  const rawScore = pick(record, "score", "rating", "points");
  const score = typeof rawScore === "number" ? rawScore : Number.parseFloat(String(rawScore ?? ""));
  if (!Number.isFinite(score)) return { ok: false, detail: "missing:score" };
  const strengths = list(pick(record, "strengths", "pros", "highlights"));
  const weaknesses = list(pick(record, "weaknesses", "cons", "issues", "improvements"));
  const suggestion = text(pick(record, "suggestion", "advice", "summary"));
  const improved = text(
    pick(record, "improved_answer", "improvedAnswer", "improved", "reference_answer"),
  );
  if (!suggestion && strengths.length === 0 && weaknesses.length === 0 && !improved) {
    return { ok: false, detail: "empty:grade" };
  }
  return {
    ok: true,
    value: {
      score: Math.max(0, Math.min(100, Math.round(score))),
      strengths,
      weaknesses,
      suggestion,
      improved_answer: improved,
    },
  };
}

function parseInterviewReview(record: JsonObject): LiteParseOutcome<InterviewReviewResult> {
  const summary = text(pick(record, "summary", "overview", "conclusion"));
  if (!summary) return { ok: false, detail: "missing:summary" };
  const rawScore = pick(record, "score", "rating", "points");
  const parsedScore =
    typeof rawScore === "number" ? rawScore : Number.parseFloat(String(rawScore ?? ""));
  return {
    ok: true,
    value: {
      score: Number.isFinite(parsedScore) ? Math.max(0, Math.min(100, Math.round(parsedScore))) : 0,
      summary,
      strengths: list(pick(record, "strengths", "highlights", "pros")),
      weaknesses: list(pick(record, "weaknesses", "issues", "cons")),
      suggestions: list(pick(record, "suggestions", "advice", "actions")),
      questions: list(pick(record, "questions", "followUps", "follow_ups")),
    },
  };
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
