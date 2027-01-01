// SPDX-License-Identifier: Apache-2.0
/** SQLite access for the AI workspace: job/resume/profile option lists and apply actions. */
import { BrowserError } from "../../core/errors";
import type { BrowserDatabasePort } from "../../platform/contracts";
import {
  loadHiddenProfileFieldIds,
  stripHiddenProfileFields,
  type ProfileEntryRow,
} from "../../domain/profileEntries";
import {
  buildResumeDocumentFromProfile,
  collectResumeEditableFields,
  parseResumeDocument,
  updateResumeField,
  type BrowserResumeDocument,
  type ResumeFieldRef,
} from "../../domain/resumeDocument";
import type { InterviewPrepResult, ResumeGenerationResult } from "../../core/ai/types";
import { sqlUtcNow } from "./aiViewModel";

export type AiDb = Pick<BrowserDatabasePort, "all" | "get" | "mutate">;

type RawRow = Record<string, unknown>;

function asText(value: unknown): string {
  return typeof value === "string"
    ? value
    : value === null || value === undefined
      ? ""
      : String(value);
}

function asId(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export interface AiJobOption {
  id: number;
  title: string;
  company: string;
  description: string;
  requirements: string;
  additional_info: string;
}

export interface AiResumeOption {
  id: number;
  title: string;
  content: unknown;
  updatedAt: string;
}

/** Live jobs for AI selectors; only job fields are exposed (no note images/source URL). */
export async function listAiJobs(db: AiDb): Promise<AiJobOption[]> {
  const rows = await db.all<RawRow>(
    "SELECT id, title, company, description, requirements, additional_info FROM job WHERE deleted_at IS NULL ORDER BY COALESCE(updated_at, created_at) DESC, id DESC",
  );
  return rows.flatMap((row) => {
    const id = asId(row.id);
    if (id === null) return [];
    return [
      {
        id,
        title: asText(row.title).trim(),
        company: asText(row.company).trim(),
        description: asText(row.description).trim(),
        requirements: asText(row.requirements).trim(),
        additional_info: asText(row.additional_info).trim(),
      },
    ];
  });
}

function parseStoredContent(value: unknown): unknown {
  if (typeof value !== "string") return value ?? {};
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

/** Saved (non-draft) resumes; content stays local and is redacted by domain helpers later. */
export async function listAiResumes(db: AiDb): Promise<AiResumeOption[]> {
  const rows = await db.all<RawRow>(
    "SELECT id, title, content, updated_at, created_at FROM resume_record WHERE deleted_at IS NULL AND draft = 0 ORDER BY COALESCE(updated_at, created_at) DESC, id DESC",
  );
  return rows.flatMap((row) => {
    const id = asId(row.id);
    if (id === null) return [];
    return [
      {
        id,
        title: asText(row.title).trim(),
        content: parseStoredContent(row.content),
        updatedAt: asText(row.updated_at) || asText(row.created_at),
      },
    ];
  });
}

/** Profile rows used to build redacted AI context and generated-resume base documents. */
export async function listAiProfileRows(db: AiDb): Promise<ProfileEntryRow[]> {
  const [rows, hiddenIds] = await Promise.all([
    db.all<RawRow>(
      'SELECT id, entry_id, section_key, sort_order, "values" AS "values", revision, deleted_at FROM profile_entry WHERE deleted_at IS NULL ORDER BY section_key ASC, sort_order ASC, id ASC',
    ),
    loadHiddenProfileFieldIds(db),
  ]);
  const mapped = rows.flatMap((row) => {
    const id = asId(row.id);
    if (id === null) return [];
    const rawValues = row.values;
    return [
      {
        id,
        entry_id: asText(row.entry_id),
        section_key: asText(row.section_key),
        sort_order: Number(row.sort_order ?? 0) || 0,
        values: typeof rawValues === "string" ? rawValues : JSON.stringify(rawValues ?? {}),
        revision: Number(row.revision ?? 1) || 1,
        deleted_at: null,
      },
    ];
  });
  // Hidden profile fields stay out of model prompts and generated-resume base documents.
  return stripHiddenProfileFields(mapped, hiddenIds);
}

export interface CreateGeneratedResumeInput {
  title: string;
  jobId: number | null;
  generated: ResumeGenerationResult;
  profileRows: ProfileEntryRow[];
  language: "zh-CN" | "en-US";
  model: string;
  instructions?: string;
  now?: Date;
}

/**
 * Create a saved resume_record whose v2 document is the profile base document patched with
 * the structured AI generation result. Identity/contact data comes only from local profile rows;
 * it was never part of the prompt sent to the model.
 */
export async function createGeneratedResume(
  db: AiDb,
  input: CreateGeneratedResumeInput,
): Promise<{ id: number; title: string }> {
  const title = input.title.trim().slice(0, 256);
  if (!title) throw new BrowserError("ai.invalidResponse", { detail: "resume_title" });
  const document = buildResumeDocumentFromProfile({
    entries: input.profileRows,
    language: input.language,
    generated: input.generated,
  });
  const now = sqlUtcNow(input.now ?? new Date());
  const model = input.model.trim().slice(0, 64);
  const customInstruction = (input.instructions ?? "").trim();
  return db.mutate(async (tx) => {
    let jobId: number | null = null;
    let jobTitle = "";
    let company = "";
    if (input.jobId !== null) {
      const job = await tx.get<RawRow>(
        "SELECT id, title, company FROM job WHERE id = ? AND deleted_at IS NULL",
        [input.jobId],
      );
      if (job) {
        jobId = asId(job.id);
        jobTitle = asText(job.title).slice(0, 128);
        company = asText(job.company).slice(0, 128);
      }
    }
    const result = await tx.run(
      "INSERT INTO resume_record (title, job_id, job_title, company, content, warnings, source, favorite, favorited_at, favorited_at_estimated, draft, revision, document_mode, document_version, model, tone, enhancement_enabled, enhancement_level, template, format_name, format_config, page_limit, font_scale, language, custom_instruction, note, parse_error, coverage_notes, fact_annotations, rationale, created_at, updated_at, deleted_at, parent_revision_id, context_snapshot) VALUES (?, ?, ?, ?, ?, '[]', 'ai', 0, NULL, 0, 0, 0, 'resume', 2, ?, 'standard', 0, 'balanced', 'classic', '', '{}', 1, 'standard', ?, ?, '', '', '[]', '[]', '', ?, ?, NULL, NULL, NULL)",
      [
        title,
        jobId,
        jobTitle,
        company,
        JSON.stringify(document),
        model,
        input.language,
        customInstruction,
        now,
        now,
      ],
    );
    return { id: Number(result.lastInsertRowid), title };
  });
}

export type PolishWriteResult =
  | { ok: true; revision: number }
  | {
      ok: false;
      reason:
        | "ai.polish.notFound"
        | "ai.polish.invalidDocument"
        | "ai.polish.stale"
        | "ai.polish.changed";
    };

export interface PolishWriteInput {
  resumeId: number;
  ref: Pick<ResumeFieldRef, "sectionIndex" | "entryIndex" | "itemIndex">;
  expectedValue: string;
  polished: string;
  now?: Date;
}

/**
 * Replace one selected body item with the polished text. Refuses to write when the target
 * field no longer exists or its current value differs from what was sent for polishing.
 */
export async function updatePolishedField(
  db: AiDb,
  input: PolishWriteInput,
): Promise<PolishWriteResult> {
  const now = sqlUtcNow(input.now ?? new Date());
  return db.mutate(async (tx): Promise<PolishWriteResult> => {
    const row = await tx.get<RawRow>(
      "SELECT id, content, revision FROM resume_record WHERE id = ? AND deleted_at IS NULL AND draft = 0",
      [input.resumeId],
    );
    if (!row) return { ok: false, reason: "ai.polish.notFound" };
    const doc: BrowserResumeDocument | null = parseResumeDocument(row.content);
    if (!doc) return { ok: false, reason: "ai.polish.invalidDocument" };
    const fields = collectResumeEditableFields(doc);
    const target = fields.find(
      (field) =>
        field.sectionIndex === input.ref.sectionIndex &&
        field.entryIndex === input.ref.entryIndex &&
        field.itemIndex === input.ref.itemIndex,
    );
    if (!target) return { ok: false, reason: "ai.polish.stale" };
    if (target.value !== input.expectedValue) return { ok: false, reason: "ai.polish.changed" };
    const next = updateResumeField(doc, input.ref, input.polished);
    const result = await tx.run(
      "UPDATE resume_record SET content = ?, revision = COALESCE(revision, 0) + 1, updated_at = ?, draft = 0 WHERE id = ? AND deleted_at IS NULL",
      [JSON.stringify(next), now, input.resumeId],
    );
    if (result.changes === 0) return { ok: false, reason: "ai.polish.notFound" };
    return { ok: true, revision: Number(row.revision ?? 0) + 1 };
  });
}

export interface QuestionBankGroupRow {
  type: string;
  questions: { question: string; purpose: string; answer_hint: string }[];
}

export function toQuestionBankGroups(result: InterviewPrepResult): QuestionBankGroupRow[] {
  return result.groups.map((group) => ({
    type: group.type,
    questions: group.questions.map((question) => ({
      question: question.question,
      purpose: question.purpose,
      answer_hint: question.answerHint,
    })),
  }));
}

export interface SavePrepInput {
  jobId: number | null;
  jobTitle: string;
  company: string;
  resumeId: number | null;
  resumeTitle: string;
  result: InterviewPrepResult;
  model: string;
  now?: Date;
}

/** Save an interview_prep result as a question_bank_record with the actual model name. */
export async function saveInterviewPrepRecord(db: AiDb, input: SavePrepInput): Promise<number> {
  const now = sqlUtcNow(input.now ?? new Date());
  const groups = toQuestionBankGroups(input.result);
  const model = input.model.trim().slice(0, 64) || "manual";
  return db.mutate(async (tx) => {
    const result = await tx.run(
      "INSERT INTO question_bank_record (job_id, job_title, company, resume_id, resume_title, groups, model, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)",
      [
        input.jobId,
        input.jobTitle.slice(0, 128),
        input.company.slice(0, 128),
        input.resumeId,
        input.resumeTitle.slice(0, 256),
        JSON.stringify(groups),
        model,
        now,
        now,
      ],
    );
    return Number(result.lastInsertRowid);
  });
}
