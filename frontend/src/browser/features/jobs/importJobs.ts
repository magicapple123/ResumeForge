// SPDX-License-Identifier: Apache-2.0
/** Pure import parsing and validation for the jobs page (JSON batches and pasted JD text). */
import {
  JOB_RECOGNITION_SOURCES,
  JOB_STATUS_OPTIONS,
  JOB_TYPE_OPTIONS,
  type JobRecognitionSource,
} from "../../../types/job";
import { emptyJobInput, normalizeJobInput, JOB_FIELD_LIMITS, type JobInput } from "./jobFields";

export type JobImportField =
  | "title"
  | "company"
  | "location"
  | "salary"
  | "job_type"
  | "status"
  | "description"
  | "requirements"
  | "additional_info"
  | "source_url"
  | "origin_source"
  | "note"
  | "favorite"
  | "item";

export type JobImportIssueCode =
  "required" | "too-long" | "invalid-type" | "invalid-option" | "invalid-favorite" | "not-object";

export interface JobImportIssue {
  field: JobImportField;
  code: JobImportIssueCode;
  max?: number;
}

export interface JobImportSkipped {
  /** Zero-based position in the submitted array. */
  index: number;
  /** Best-effort raw title for the reason list; never used as data. */
  title: string;
  issues: JobImportIssue[];
}

export type JobImportErrorCode = "empty" | "invalid-json" | "unsupported-shape";

export interface JobImportParseResult {
  errorCode?: JobImportErrorCode;
  valid: JobInput[];
  skipped: JobImportSkipped[];
  total: number;
}

export const PASTED_RECOGNITION_SOURCE: JobRecognitionSource = JOB_RECOGNITION_SOURCES[1];
export const JSON_RECOGNITION_SOURCE: JobRecognitionSource = JOB_RECOGNITION_SOURCES[0];

const TEXT_FIELDS = [
  "title",
  "company",
  "location",
  "salary",
  "job_type",
  "status",
  "description",
  "requirements",
  "additional_info",
  "source_url",
  "origin_source",
  "note",
] as const;

type TextField = (typeof TEXT_FIELDS)[number];

const RAW_TEXT_FIELDS: ReadonlySet<TextField> = new Set<TextField>([
  "description",
  "requirements",
  "additional_info",
  "note",
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isJobType(value: string): boolean {
  return JOB_TYPE_OPTIONS.some((option) => option.value === value);
}

function isJobStatus(value: string): boolean {
  return JOB_STATUS_OPTIONS.some((option) => option.value === value);
}

type RawValidation = { value: JobInput } | { skipped: JobImportSkipped };

function validateRawJob(
  raw: Record<string, unknown>,
  recognitionSource: JobRecognitionSource,
  index: number,
): RawValidation {
  const candidate = emptyJobInput();
  candidate.recognition_source = recognitionSource;
  const issues: JobImportIssue[] = [];

  for (const field of TEXT_FIELDS) {
    const supplied = raw[field];
    if (supplied === undefined || supplied === null) {
      if (field === "title") issues.push({ field: "title", code: "required" });
      continue;
    }
    if (typeof supplied !== "string") {
      issues.push({ field, code: "invalid-type" });
      continue;
    }
    const limit = JOB_FIELD_LIMITS[field];
    if (field === "title") {
      const value = supplied.trim();
      if (!value) {
        issues.push({ field: "title", code: "required" });
        continue;
      }
      if (value.length > limit) {
        issues.push({ field: "title", code: "too-long", max: limit });
        continue;
      }
      candidate.title = value;
      continue;
    }
    if (field === "job_type") {
      const value = supplied.trim();
      if (!value) continue;
      if (!isJobType(value)) {
        issues.push({ field: "job_type", code: "invalid-option" });
        continue;
      }
      candidate.job_type = value;
      continue;
    }
    if (field === "status") {
      const value = supplied.trim();
      if (!value) continue;
      if (!isJobStatus(value)) {
        issues.push({ field: "status", code: "invalid-option" });
        continue;
      }
      candidate.status = value;
      continue;
    }
    const value = RAW_TEXT_FIELDS.has(field) ? supplied : supplied.trim();
    if (value.length > limit) {
      issues.push({ field, code: "too-long", max: limit });
      continue;
    }
    candidate[field] = value;
  }

  const favorite = raw.favorite;
  if (favorite !== undefined && favorite !== null) {
    if (typeof favorite !== "boolean") issues.push({ field: "favorite", code: "invalid-favorite" });
    else candidate.favorite = favorite;
  }

  if (issues.length > 0) {
    const rawTitle = raw.title;
    const safeTitle = typeof rawTitle === "string" ? rawTitle.trim() : "";
    return { skipped: { index, title: safeTitle, issues } };
  }
  return { value: normalizeJobInput(candidate) };
}

function emptyResult(errorCode: JobImportErrorCode): JobImportParseResult {
  return { errorCode, valid: [], skipped: [], total: 0 };
}

/** Parse pasted JSON: one job object or an array. Bad array entries are skipped with reasons. */
export function parseJobImportJson(text: string): JobImportParseResult {
  const trimmed = text.trim();
  if (!trimmed) return emptyResult("empty");
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return emptyResult("invalid-json");
  }
  let items: unknown[];
  if (Array.isArray(parsed)) items = parsed;
  else if (isPlainObject(parsed)) items = [parsed];
  else return emptyResult("unsupported-shape");
  if (items.length === 0) return emptyResult("empty");

  const valid: JobInput[] = [];
  const skipped: JobImportSkipped[] = [];
  items.forEach((item, index) => {
    if (!isPlainObject(item)) {
      skipped.push({ index, title: "", issues: [{ field: "item", code: "not-object" }] });
      return;
    }
    const outcome = validateRawJob(item, JSON_RECOGNITION_SOURCE, index);
    if ("value" in outcome) valid.push(outcome.value);
    else skipped.push(outcome.skipped);
  });
  return { valid, skipped, total: items.length };
}

export interface PastedJobDraft {
  title: string;
  company?: string;
  location?: string;
  salary?: string;
  job_type?: string;
  source_url?: string;
  origin_source?: string;
  note?: string;
  description?: string;
}

export interface PastedJobValidation {
  input?: JobInput;
  issues: JobImportIssue[];
}

/** Build the single job imported from the pasted-JD form, tagged with the pasted-text source. */
export function validatePastedJob(draft: PastedJobDraft): PastedJobValidation {
  const raw: Record<string, unknown> = {
    title: draft.title,
    company: draft.company ?? "",
    location: draft.location ?? "",
    salary: draft.salary ?? "",
    job_type: draft.job_type ?? "",
    source_url: draft.source_url ?? "",
    origin_source: draft.origin_source ?? "",
    note: draft.note ?? "",
    description: draft.description ?? "",
  };
  const outcome = validateRawJob(raw, PASTED_RECOGNITION_SOURCE, 0);
  return "value" in outcome
    ? { input: outcome.value, issues: [] }
    : { issues: outcome.skipped.issues };
}
