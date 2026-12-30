// SPDX-License-Identifier: Apache-2.0
/**
 * Data access for resume_record / job / profile_entry through the browser platform DB port.
 * Components never touch SQL; they call these functions with platform.db.
 */
import type { BrowserDatabasePort, DbSession } from "../../platform/contracts";
import type { SqlParam } from "../../core/sqlite";
import {
  buildResumeDocumentFromProfile,
  parseResumeDocument,
  type BrowserResumeDocument,
} from "../../domain/resumeDocument";
import {
  loadHiddenProfileFieldIds,
  stripHiddenProfileFields,
  type ProfileEntryRow,
} from "../../domain/profileEntries";
import {
  normalizeResumeLanguage,
  normalizeTemplateForSave,
  type ResumeLanguage,
} from "./resumeTemplates";
import { sqlUtcNow } from "./resumeTime";

export type ResumeDb = Pick<BrowserDatabasePort, "all" | "get" | "mutate">;
export type ResumeListView = "active" | "trash";

export interface ResumeRecordRow {
  id: number;
  title: string;
  jobId: number | null;
  jobTitle: string;
  company: string;
  /** Raw content column text as stored. */
  contentRaw: string;
  /** Parsed JSON when valid, otherwise the raw text (for raw JSON export). */
  rawContent: unknown;
  /** Parsed v2 document, or null when the record uses an older/unknown shape. */
  document: BrowserResumeDocument | null;
  template: string;
  language: ResumeLanguage;
  note: string;
  revision: number;
  draft: boolean;
  documentVersion: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface JobOption {
  id: number;
  title: string;
  company: string;
}

export interface ListResumesOptions {
  view: ResumeListView;
  query?: string;
}

export interface CreateResumeInput {
  title: string;
  jobId?: number | null;
  template: string;
  language: string;
  note?: string;
}

export interface UpdateResumeChanges {
  title: string;
  jobId: number | null;
  template: string;
  language: string;
  note: string;
  /** Edited v2 document; omitted/null keeps the stored content (required for non-v2 records). */
  document?: BrowserResumeDocument | null;
}

interface RawResumeRow {
  id: number;
  title: string | null;
  job_id: number | null;
  job_title: string | null;
  company: string | null;
  content: unknown;
  template: string | null;
  language: string | null;
  note: string | null;
  draft: number | null;
  revision: number | null;
  document_version: number | null;
  created_at: string | null;
  updated_at: string | null;
  deleted_at: string | null;
}

interface RawJobRow {
  id: number;
  title: string | null;
  company: string | null;
}

interface RawProfileRow {
  id: number;
  entry_id: string | null;
  section_key: string | null;
  sort_order: number | null;
  values: unknown;
  revision: number | null;
}

interface JobSnapshot {
  jobId: number | null;
  jobTitle: string;
  company: string;
}

const RESUME_COLUMNS =
  "id, title, job_id, job_title, company, content, template, language, note, draft, revision, document_version, created_at, updated_at, deleted_at";

function parseContent(content: unknown): { contentRaw: string; rawContent: unknown } {
  if (typeof content === "string") {
    try {
      return { contentRaw: content, rawContent: JSON.parse(content) };
    } catch {
      return { contentRaw: content, rawContent: content };
    }
  }
  if (content === null || content === undefined) {
    return { contentRaw: "{}", rawContent: {} };
  }
  try {
    return { contentRaw: JSON.stringify(content), rawContent: content };
  } catch {
    return { contentRaw: String(content), rawContent: null };
  }
}

function mapResumeRow(row: RawResumeRow): ResumeRecordRow {
  const { contentRaw, rawContent } = parseContent(row.content);
  return {
    id: Number(row.id),
    title: String(row.title ?? ""),
    jobId: row.job_id === null || row.job_id === undefined ? null : Number(row.job_id),
    jobTitle: String(row.job_title ?? ""),
    company: String(row.company ?? ""),
    contentRaw,
    rawContent,
    document: parseResumeDocument(rawContent),
    template: String(row.template ?? "").trim() || "classic",
    language: normalizeResumeLanguage(row.language),
    note: String(row.note ?? ""),
    revision: Number(row.revision ?? 0),
    draft: Number(row.draft ?? 0) === 1,
    documentVersion: Number(row.document_version ?? 2),
    createdAt: String(row.created_at ?? ""),
    updatedAt: String(row.updated_at ?? row.created_at ?? ""),
    deletedAt:
      row.deleted_at === null || row.deleted_at === undefined ? null : String(row.deleted_at),
  };
}

function normalizeTitle(value: string): string {
  const title = value.trim().slice(0, 256);
  if (!title) throw new Error("resume.titleRequired");
  return title;
}

async function resolveJobSnapshot(
  tx: DbSession,
  jobId: number | null | undefined,
  fallback: JobSnapshot | null,
): Promise<JobSnapshot> {
  if (jobId === null || jobId === undefined) return { jobId: null, jobTitle: "", company: "" };
  const row = await tx.get<RawJobRow>("SELECT id, title, company FROM job WHERE id = ?", [jobId]);
  if (row) {
    return {
      jobId: Number(row.id),
      jobTitle: String(row.title ?? ""),
      company: String(row.company ?? ""),
    };
  }
  // A job removed after the resume was linked: keep the existing snapshot when the id is unchanged.
  if (fallback && fallback.jobId === jobId) return fallback;
  return { jobId: null, jobTitle: "", company: "" };
}

/** Active records (deleted_at IS NULL) or trash records (deleted_at IS NOT NULL); drafts are hidden. */
export async function listResumes(
  db: ResumeDb,
  options: ListResumesOptions,
): Promise<ResumeRecordRow[]> {
  const where: string[] = [
    options.view === "trash" ? "deleted_at IS NOT NULL" : "deleted_at IS NULL",
    "draft = 0",
  ];
  const params: SqlParam[] = [];
  const keyword = (options.query ?? "").trim();
  if (keyword) {
    // Literal substring search (case-insensitive for ASCII) on title / job / company / note;
    // instr() avoids LIKE wildcard escaping entirely, so % and _ match literally.
    where.push(
      "(instr(lower(COALESCE(title, '')), lower(?)) > 0 OR instr(lower(COALESCE(job_title, '')), lower(?)) > 0 OR instr(lower(COALESCE(company, '')), lower(?)) > 0 OR instr(lower(COALESCE(note, '')), lower(?)) > 0)",
    );
    params.push(keyword, keyword, keyword, keyword);
  }
  const order =
    options.view === "trash"
      ? "deleted_at DESC, id DESC"
      : "COALESCE(updated_at, created_at) DESC, id DESC";
  const rows = await db.all<RawResumeRow>(
    `SELECT ${RESUME_COLUMNS} FROM resume_record WHERE ${where.join(" AND ")} ORDER BY ${order}`,
    params,
  );
  return rows.map(mapResumeRow);
}

/**
 * Load one record by id for the `?resume_id=` deep link. Unlike the list it does not
 * filter by view or search text, so opening a specific resume works even while the
 * current URL also filters the list (view/q are left untouched by callers).
 */
export async function getResume(db: ResumeDb, id: number): Promise<ResumeRecordRow | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  const row = await db.get<RawResumeRow>(
    `SELECT ${RESUME_COLUMNS} FROM resume_record WHERE id = ?`,
    [id],
  );
  return row ? mapResumeRow(row) : null;
}

/** Live jobs for the "linked job" selector, newest first. */
export async function listJobOptions(db: ResumeDb): Promise<JobOption[]> {
  const rows = await db.all<RawJobRow>(
    "SELECT id, title, company FROM job WHERE deleted_at IS NULL ORDER BY COALESCE(updated_at, created_at) DESC, id DESC",
  );
  return rows.map((row) => ({
    id: Number(row.id),
    title: String(row.title ?? ""),
    company: String(row.company ?? ""),
  }));
}

/**
 * Create a record from the current profile library. The document is built in memory with
 * buildResumeDocumentFromProfile and inserted with every NOT NULL column populated in one mutate.
 */
export async function createResumeFromProfile(
  db: ResumeDb,
  input: CreateResumeInput,
): Promise<{ id: number; title: string }> {
  const title = normalizeTitle(input.title);
  const template = normalizeTemplateForSave(input.template, null);
  const language = normalizeResumeLanguage(input.language);
  const note = (input.note ?? "").trim();
  const jobId = input.jobId ?? null;
  return db.mutate(async (tx) => {
    const profileRows = await tx.all<RawProfileRow>(
      'SELECT id, entry_id, section_key, sort_order, "values" AS "values", revision, deleted_at FROM profile_entry WHERE deleted_at IS NULL ORDER BY section_key ASC, sort_order ASC, id ASC',
    );
    const hiddenIds = await loadHiddenProfileFieldIds(tx);
    const entries: ProfileEntryRow[] = stripHiddenProfileFields(
      profileRows.map((row) => ({
        id: Number(row.id),
        entry_id: String(row.entry_id ?? ""),
        section_key: String(row.section_key ?? ""),
        sort_order: Number(row.sort_order ?? 0),
        values: typeof row.values === "string" ? row.values : JSON.stringify(row.values ?? {}),
        revision: Number(row.revision ?? 1),
        deleted_at: null,
      })),
      hiddenIds,
    );
    const document = buildResumeDocumentFromProfile({ entries, language });
    const job = await resolveJobSnapshot(tx, jobId, null);
    const now = sqlUtcNow();
    const result = await tx.run(
      "INSERT INTO resume_record (title, job_id, job_title, company, content, warnings, source, favorite, favorited_at, favorited_at_estimated, draft, revision, document_mode, document_version, model, tone, enhancement_enabled, enhancement_level, template, format_name, format_config, page_limit, font_scale, language, custom_instruction, note, parse_error, coverage_notes, fact_annotations, rationale, created_at, updated_at, deleted_at, parent_revision_id, context_snapshot) VALUES (?, ?, ?, ?, ?, '[]', 'manual', 0, NULL, 0, 0, 0, 'resume', 2, '', 'standard', 0, 'balanced', ?, '', '{}', 1, 'standard', ?, '', ?, '', '[]', '[]', '', ?, ?, NULL, NULL, NULL)",
      [
        title,
        job.jobId,
        job.jobTitle,
        job.company,
        JSON.stringify(document),
        template,
        language,
        note,
        now,
        now,
      ],
    );
    return { id: Number(result.lastInsertRowid), title };
  });
}

/**
 * Save metadata and (for v2 records) the edited document in one mutate.
 * Bumps revision, clears draft, refreshes updated_at; non-v2 content is preserved byte-for-byte.
 */
export async function updateResume(
  db: ResumeDb,
  record: Pick<ResumeRecordRow, "id">,
  changes: UpdateResumeChanges,
): Promise<{ revision: number }> {
  const title = normalizeTitle(changes.title);
  const note = changes.note.trim();
  const language = normalizeResumeLanguage(changes.language);
  return db.mutate(async (tx) => {
    const current = await tx.get<RawResumeRow>(
      `SELECT ${RESUME_COLUMNS} FROM resume_record WHERE id = ?`,
      [record.id],
    );
    if (!current) throw new Error("resume.notFound");
    if (current.deleted_at !== null && current.deleted_at !== undefined) {
      throw new Error("resume.deleted");
    }
    const currentDoc = parseResumeDocument(current.content);
    const template = normalizeTemplateForSave(changes.template, current.template);
    const job = await resolveJobSnapshot(tx, changes.jobId, {
      jobId:
        current.job_id === null || current.job_id === undefined ? null : Number(current.job_id),
      jobTitle: String(current.job_title ?? ""),
      company: String(current.company ?? ""),
    });
    let content: string;
    if (currentDoc && changes.document) content = JSON.stringify(changes.document);
    else if (typeof current.content === "string") content = current.content;
    else content = JSON.stringify(current.content ?? {});
    const now = sqlUtcNow();
    const result = await tx.run(
      "UPDATE resume_record SET title = ?, job_id = ?, job_title = ?, company = ?, content = ?, template = ?, language = ?, note = ?, revision = COALESCE(revision, 0) + 1, draft = 0, updated_at = ? WHERE id = ? AND deleted_at IS NULL",
      [
        title,
        job.jobId,
        job.jobTitle,
        job.company,
        content,
        template,
        language,
        note,
        now,
        record.id,
      ],
    );
    if (result.changes === 0) throw new Error("resume.notFound");
    return { revision: Number(current.revision ?? 0) + 1 };
  });
}

/** Soft delete: sets deleted_at and updated_at; no row is removed. */
export async function softDeleteResume(db: ResumeDb, id: number): Promise<boolean> {
  const now = sqlUtcNow();
  return db.mutate(async (tx) => {
    const result = await tx.run(
      "UPDATE resume_record SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL",
      [now, now, id],
    );
    return result.changes > 0;
  });
}

/** Restore from trash: clears deleted_at and moves the record to the top of the active list. */
export async function restoreResume(db: ResumeDb, id: number): Promise<boolean> {
  const now = sqlUtcNow();
  return db.mutate(async (tx) => {
    const result = await tx.run(
      "UPDATE resume_record SET deleted_at = NULL, updated_at = ? WHERE id = ? AND deleted_at IS NOT NULL",
      [now, id],
    );
    return result.changes > 0;
  });
}
