// SPDX-License-Identifier: Apache-2.0
/**
 * Synchronous, tolerant parsing/validation for the five workflow JSON results.
 *
 * Tolerances: markdown fences, prose around the object, trailing commas, scalar fields
 * returned as arrays, list fields returned as strings, and a few common field aliases.
 * Required anchor fields, nested shapes and interview group protocol values are validated.
 */
import { QUESTION_BANK_TYPES } from "../../../types/interview";
import type {
  AiParseResult,
  AiWorkflowId,
  AiWorkflowResult,
  InterviewPrepGroup,
  InterviewPrepQuestion,
  InterviewPrepResult,
  JdAnalysisResult,
  JobMatchResult,
  ResumeGenerationResult,
  ResumePolishResult,
} from "./types";
import { parseLiteRecord } from "./parsingLite";
import { isAiWorkflowId } from "./workflows";

type JsonObject = Record<string, unknown>;
type ParseOutcome<T> = { ok: true; value: T } | { ok: false; detail: string };

function isRecord(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pick(record: JsonObject, ...keys: string[]): unknown {
  for (const key of keys) {
    const value = record[key];
    if (value !== undefined && value !== null) return value;
  }
  return undefined;
}

function stripTrailingCommas(source: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (inString) {
      out += char;
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      out += char;
      continue;
    }
    if (char === ",") {
      let lookahead = index + 1;
      while (lookahead < source.length && /\s/.test(source[lookahead])) lookahead += 1;
      if (source[lookahead] === "}" || source[lookahead] === "]") continue;
    }
    out += char;
  }
  return out;
}

function tryParse(candidate: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(candidate) as unknown };
  } catch {
    // Fall through to the conservative trailing-comma cleanup.
  }
  try {
    return { ok: true, value: JSON.parse(stripTrailingCommas(candidate)) as unknown };
  } catch {
    return { ok: false };
  }
}

function matchingBrace(text: string, start: number): number | null {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      continue;
    }
    if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return null;
}

interface CollectedJson {
  objects: JsonObject[];
  sawNonObject: boolean;
}

/**
 * Collect JSON objects in priority order: whole text, fenced blocks, then objects found
 * inside prose. Multiple objects are kept so a prose example cannot hide the real answer.
 */
function collectJsonObjects(rawText: unknown): CollectedJson {
  const text = typeof rawText === "string" ? rawText.replace(/^\uFEFF/, "").trim() : "";
  const objects: JsonObject[] = [];
  const seenObjects = new Set<string>();
  let sawNonObject = false;
  if (!text) return { objects, sawNonObject };
  const addValue = (value: unknown): void => {
    if (isRecord(value)) {
      const key = JSON.stringify(value);
      if (seenObjects.has(key)) return;
      seenObjects.add(key);
      objects.push(value);
      return;
    }
    sawNonObject = true;
  };
  const tryCandidate = (candidate: string): void => {
    const parsed = tryParse(candidate);
    if (parsed.ok) addValue(parsed.value);
  };
  tryCandidate(text);
  const fence = /```(?:json|JSON)?\s*([\s\S]*?)```/g;
  for (const match of text.matchAll(fence)) {
    const blockText = (match[1] ?? "").trim();
    if (blockText) tryCandidate(blockText);
  }
  let index = 0;
  let attempts = 0;
  while (index < text.length && attempts < 64 && objects.length < 8) {
    const start = text.indexOf("{", index);
    if (start < 0) break;
    attempts += 1;
    const end = matchingBrace(text, start);
    if (end === null) {
      index = start + 1;
      continue;
    }
    tryCandidate(text.slice(start, end + 1));
    index = end + 1;
  }
  return { objects, sawNonObject };
}

function asText(value: unknown): string | null {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (isRecord(value)) {
    for (const key of [
      "text",
      "value",
      "name",
      "title",
      "content",
      "label",
      "description",
      "question",
    ]) {
      const nested = value[key];
      if (typeof nested === "string" && nested.trim()) return nested.trim();
      if (typeof nested === "number" && Number.isFinite(nested)) return String(nested);
    }
  }
  return null;
}

function stripBullet(line: string): string {
  return line.replace(/^\s*(?:[-*\u2022\u00b7]|\d{1,2}[.)])\s*/, "").trim();
}

function splitInline(text: string): string[] {
  return text
    .split(/[,\uFF0C\u3001;\uFF1B]/)
    .map((part) => stripBullet(part))
    .filter((part) => part !== "");
}

function toTextList(value: unknown, inline = false): string[] {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) {
    const out: string[] = [];
    for (const item of value) {
      if (Array.isArray(item)) {
        out.push(...toTextList(item, inline));
        continue;
      }
      const text = asText(item);
      if (!text) continue;
      if (inline) out.push(...splitInline(text));
      else
        out.push(
          ...text
            .split(/\r?\n/)
            .map(stripBullet)
            .filter((line) => line !== ""),
        );
    }
    return out.filter((entry) => entry !== "");
  }
  const text = asText(value);
  if (!text) return [];
  if (inline) return splitInline(text);
  return text
    .split(/\r?\n/)
    .map(stripBullet)
    .filter((line) => line !== "");
}

function scalarText(value: unknown): string {
  if (Array.isArray(value)) return toTextList(value).join("\n");
  return asText(value) ?? "";
}

function parseJdAnalysis(record: JsonObject): ParseOutcome<JdAnalysisResult> {
  const summary = scalarText(pick(record, "summary", "overview", "conclusion"));
  if (!summary) return { ok: false, detail: "missing:summary" };
  return {
    ok: true,
    value: {
      summary,
      responsibilities: toTextList(pick(record, "responsibilities", "duties")),
      requirements: toTextList(pick(record, "requirements", "qualifications")),
      keywords: toTextList(pick(record, "keywords", "skills"), true),
      risks: toTextList(pick(record, "risks", "concerns")),
      questions: toTextList(pick(record, "questions", "interviewQuestions", "interview_questions")),
    },
  };
}

function parseJobMatch(record: JsonObject): ParseOutcome<JobMatchResult> {
  const overall = scalarText(pick(record, "overall", "summary", "conclusion", "match"));
  if (!overall) return { ok: false, detail: "missing:overall" };
  return {
    ok: true,
    value: {
      overall,
      matched: toTextList(pick(record, "matched", "strengths", "matches")),
      gaps: toTextList(pick(record, "gaps", "missing", "weaknesses")),
      suggestions: toTextList(pick(record, "suggestions", "advice", "recommendations")),
      keywords: toTextList(pick(record, "keywords", "skills"), true),
    },
  };
}

function asItemRecords(value: unknown): JsonObject[] {
  if (Array.isArray(value)) return value.filter(isRecord);
  if (isRecord(value)) return [value];
  return [];
}

function parseResumeGeneration(record: JsonObject): ParseOutcome<ResumeGenerationResult> {
  const title = scalarText(pick(record, "title", "resumeTitle", "resume_title"));
  const summary = scalarText(pick(record, "summary", "overview"));
  const experience: ResumeGenerationResult["experience"] = [];
  for (const item of asItemRecords(pick(record, "experience", "experiences"))) {
    const company = scalarText(pick(item, "company", "name", "employer", "organization"));
    if (!company) continue;
    experience.push({
      company,
      role: scalarText(pick(item, "role", "title", "position")),
      bullets: toTextList(pick(item, "bullets", "highlights", "description", "points")),
    });
  }
  const projects: ResumeGenerationResult["projects"] = [];
  for (const item of asItemRecords(pick(record, "projects"))) {
    const name = scalarText(pick(item, "name", "title", "project", "project_name"));
    if (!name) continue;
    projects.push({
      name,
      bullets: toTextList(pick(item, "bullets", "highlights", "description", "points")),
    });
  }
  const skills = toTextList(pick(record, "skills"), true);
  if (!summary && experience.length === 0 && projects.length === 0 && skills.length === 0) {
    return { ok: false, detail: "empty:resume" };
  }
  return { ok: true, value: { title, summary, experience, projects, skills } };
}

function parseResumePolish(record: JsonObject): ParseOutcome<ResumePolishResult> {
  const polished = scalarText(
    pick(record, "polished", "polishedText", "polished_text", "text", "content"),
  );
  if (!polished) return { ok: false, detail: "missing:polished" };
  return {
    ok: true,
    value: { polished, notes: toTextList(pick(record, "notes", "suggestions", "changes")) },
  };
}

const INTERVIEW_TYPES: ReadonlySet<string> = new Set(QUESTION_BANK_TYPES);
const INTERVIEW_TYPE_ORDER: ReadonlyMap<string, number> = new Map(
  QUESTION_BANK_TYPES.map((type, index): [string, number] => [type, index]),
);

function parseQuestions(value: unknown): InterviewPrepQuestion[] {
  const questions: InterviewPrepQuestion[] = [];
  if (typeof value === "string") {
    for (const question of toTextList(value)) {
      questions.push({ question, purpose: "", answerHint: "" });
    }
    return questions;
  }
  for (const item of asItemRecords(value)) {
    const question = scalarText(pick(item, "question", "q", "text", "content"));
    if (!question) continue;
    questions.push({
      question,
      purpose: scalarText(pick(item, "purpose", "goal", "intent", "why")),
      answerHint: scalarText(
        pick(
          item,
          "answer_hint",
          "answerHint",
          "hint",
          "answer",
          "suggestion",
          "suggested_answer",
          "suggestedAnswer",
        ),
      ),
    });
  }
  return questions;
}

function parseInterviewPrep(record: JsonObject): ParseOutcome<InterviewPrepResult> {
  const rawGroups = pick(record, "groups", "group");
  if (!Array.isArray(rawGroups)) return { ok: false, detail: "missing:groups" };
  const merged = new Map<string, InterviewPrepQuestion[]>();
  for (const item of rawGroups) {
    if (!isRecord(item)) return { ok: false, detail: "invalid:group" };
    const type = scalarText(pick(item, "type", "category", "name"));
    if (!type || !INTERVIEW_TYPES.has(type)) return { ok: false, detail: "invalid:group_type" };
    const questions = parseQuestions(pick(item, "questions", "items"));
    if (questions.length === 0) continue;
    merged.set(type, [...(merged.get(type) ?? []), ...questions]);
  }
  const groups: InterviewPrepGroup[] = [...merged.entries()]
    .sort(
      (left, right) =>
        (INTERVIEW_TYPE_ORDER.get(left[0]) ?? 0) - (INTERVIEW_TYPE_ORDER.get(right[0]) ?? 0),
    )
    .map(([type, questions]) => ({ type, questions }));
  if (groups.length === 0) return { ok: false, detail: "empty:groups" };
  return {
    ok: true,
    value: {
      groups,
      checklist: toTextList(pick(record, "checklist", "check_list", "checkList", "notes")),
    },
  };
}

function parseRecord(
  workflow: AiWorkflowId,
  record: JsonObject,
): ParseOutcome<
  | JdAnalysisResult
  | JobMatchResult
  | ResumeGenerationResult
  | ResumePolishResult
  | InterviewPrepResult
  | AiWorkflowResult
> {
  switch (workflow) {
    case "jd_analysis":
      return parseJdAnalysis(record);
    case "job_match":
      return parseJobMatch(record);
    case "resume_generate":
      return parseResumeGeneration(record);
    case "resume_polish":
      return parseResumePolish(record);
    case "interview_prep":
      return parseInterviewPrep(record);
    default: {
      const lite = parseLiteRecord(workflow, record);
      return lite ?? { ok: false, detail: "invalid:workflow" };
    }
  }
}

/** Parse and validate raw model text for a workflow; never throws and keeps rawText on failure. */
export function parseWorkflowResult(workflow: AiWorkflowId, rawText: string): AiParseResult {
  const text = typeof rawText === "string" ? rawText : "";
  if (!isAiWorkflowId(workflow)) {
    return { ok: false, errorCode: "ai.parseError", detail: "invalid:workflow", rawText: text };
  }
  if (text.trim() === "") {
    return { ok: false, errorCode: "ai.parseError", detail: "empty_output", rawText: text };
  }
  const collected = collectJsonObjects(text);
  if (collected.objects.length === 0) {
    return {
      ok: false,
      errorCode: "ai.parseError",
      detail: collected.sawNonObject ? "not_object" : "invalid_json",
      rawText: text,
    };
  }
  let firstDetail = "";
  for (const record of collected.objects) {
    const outcome = parseRecord(workflow, record);
    if (outcome.ok) return { ok: true, value: outcome.value };
    if (!firstDetail) firstDetail = outcome.detail;
  }
  return {
    ok: false,
    errorCode: "ai.parseError",
    detail: firstDetail || "invalid_json",
    rawText: text,
  };
}
