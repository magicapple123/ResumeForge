// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Browser resume workbench: persistence (optimistic concurrency), versions and snapshots. */
import type { BrowserDatabasePort, DbSession } from "../../../platform/contracts";
import { parseResumeDocument } from "../../../domain/resumeDocument";
import { templateKeyFrom } from "../../ui/resumeLabels";
import { headerText } from "./workbenchDoc";
import { clone, sanitizeStyle, type TemplateKey, type Work } from "./workbenchTypes";

export interface LoadedResume {
  id: number | null;
  revision: number;
  updatedAt: string;
  formatConfig: Record<string, unknown>;
  work: Work;
  /** Raw content when the stored record is not a v2 document (legacy/unknown shape). */
  legacyRaw: string | null;
}

export interface StoredResumeRow {
  id: number;
  title: string;
  content: unknown;
  template: string;
  format_config: unknown;
  language: string;
  note: string;
  job_id: number | null;
  job_title: string;
  company: string;
  revision: number;
  updated_at: string | null;
  draft: number;
}

export function parseJsonObject(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      /* ignore invalid */
    }
  }
  return {};
}

export function workFromRow(row: StoredResumeRow): LoadedResume {
  const formatConfig = parseJsonObject(row.format_config);
  const doc = parseResumeDocument(row.content);
  const style = sanitizeStyle(formatConfig.style);
  const photo =
    typeof formatConfig.photo === "string" && formatConfig.photo.startsWith("data:image/")
      ? formatConfig.photo
      : "";
  const companyMeta = typeof formatConfig.company === "string" ? formatConfig.company : "";
  const base: Work = {
    title: String(row.title ?? ""),
    job: String(row.job_title ?? ""),
    company: companyMeta || String(row.company ?? ""),
    note: String(row.note ?? ""),
    template: templateKeyFrom(row.template),
    style,
    photo,
    doc: doc ?? {
      version: 2,
      language: "zh-CN",
      header: { items: [], contact_breaks: [] },
      sections: [],
    },
  };
  if (doc) {
    base.job = headerText(doc, "subtitle") || base.job;
    base.company =
      companyMeta ||
      (String(row.company ?? "") !== headerText(doc, "subtitle")
        ? String(row.company ?? "")
        : companyMeta);
  }
  return {
    id: row.id,
    revision: Number(row.revision ?? 0),
    updatedAt: String(row.updated_at ?? ""),
    formatConfig,
    work: base,
    legacyRaw: doc ? null : rawContentText(row.content),
  };
}

function rawContentText(content: unknown): string {
  if (typeof content === "string") return content;
  try {
    return JSON.stringify(content ?? {}, null, 2);
  } catch {
    return "{}";
  }
}

const RESUME_SELECT =
  "SELECT id, title, content, template, format_config, language, note, job_id, job_title, company, revision, updated_at, draft FROM resume_record WHERE id = ? AND deleted_at IS NULL";

export async function fetchResumeRow(
  db: BrowserDatabasePort,
  id: number,
): Promise<StoredResumeRow | null> {
  const row = await db.get<StoredResumeRow>(RESUME_SELECT, [id]);
  return row ?? null;
}

/** Load profile-based source document for "fill from profile" and source checks. */
export function serializeWork(
  work: Work,
  baseFormatConfig: Record<string, unknown> = {},
): {
  content: string;
  formatConfig: string;
  template: TemplateKey;
} {
  const baseStyle =
    baseFormatConfig.style &&
    typeof baseFormatConfig.style === "object" &&
    !Array.isArray(baseFormatConfig.style)
      ? (baseFormatConfig.style as Record<string, unknown>)
      : {};
  // Preserve unknown / future format_config keys and nested extensions (RF-06)
  // while replacing the fields the editor owns.
  const formatConfig: Record<string, unknown> = {
    ...baseFormatConfig,
    schema: "browser-v3",
    style: { ...baseStyle, ...work.style },
    company: work.company,
  };
  if (work.photo) formatConfig.photo = work.photo;
  else delete formatConfig.photo;
  return {
    content: JSON.stringify(work.doc),
    formatConfig: JSON.stringify(formatConfig),
    template: work.template,
  };
}

export interface SaveOutcome {
  ok: true;
  id: number;
  revision: number;
  savedAt: string;
}

export class SaveConflictError extends Error {
  constructor() {
    super("resume.conflict");
    this.name = "SaveConflictError";
  }
}

function utcNow(): string {
  return new Date().toISOString().slice(0, 19).replace("T", " ");
}

async function sha256Hex(text: string): Promise<string> {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const bytes = new TextEncoder().encode(text);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) | 0;
  return String(hash >>> 0);
}

async function jobSnapshot(
  tx: DbSession,
  jobId: number | null,
): Promise<{ jobId: number | null; jobTitle: string; company: string }> {
  if (jobId === null) return { jobId: null, jobTitle: "", company: "" };
  const row = await tx.get<{ id: number; title: string; company: string }>(
    "SELECT id, title, company FROM job WHERE id = ?",
    [jobId],
  );
  if (!row) return { jobId: null, jobTitle: "", company: "" };
  return {
    jobId: Number(row.id),
    jobTitle: String(row.title ?? ""),
    company: String(row.company ?? ""),
  };
}

async function insertVersion(
  tx: DbSession,
  resumeId: number,
  work: Work,
  revision: number,
  changeSummary: string,
): Promise<void> {
  const content = JSON.stringify(work.doc);
  const sha = await sha256Hex(content);
  const renderContext = JSON.stringify({
    template: work.template,
    style: work.style,
    company: work.company,
    job: work.job,
    ...(work.photo ? { photo: work.photo } : {}),
  });
  await tx.run(
    "INSERT INTO resume_version (resume_id, name, change_summary, job_id, job_title, company, content, render_context, content_sha256, params_sha256, source_revision, parent_version_id, frozen, source, created_at) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, '', ?, NULL, 0, 'manual', ?)",
    [
      resumeId,
      work.title,
      changeSummary,
      work.job,
      work.company,
      content,
      renderContext,
      sha,
      revision,
      utcNow(),
    ],
  );
}

/** Insert a brand new resume record with a v2 document. */
export async function createResume(
  db: BrowserDatabasePort,
  work: Work,
  jobId: number | null,
  baseFormatConfig: Record<string, unknown> = {},
): Promise<{ id: number; revision: number; savedAt: string }> {
  const serialized = serializeWork(work, baseFormatConfig);
  const saved = await db.mutate(async (tx) => {
    const job = await jobSnapshot(tx, jobId);
    const now = utcNow();
    const result = await tx.run(
      "INSERT INTO resume_record (title, job_id, job_title, company, content, warnings, source, favorite, favorited_at, favorited_at_estimated, draft, revision, document_mode, document_version, model, tone, enhancement_enabled, enhancement_level, template, format_name, format_config, page_limit, font_scale, language, custom_instruction, note, parse_error, coverage_notes, fact_annotations, rationale, created_at, updated_at, deleted_at, parent_revision_id, context_snapshot) VALUES (?, ?, ?, ?, ?, '[]', 'manual', 0, NULL, 0, 0, 1, 'resume', 2, '', 'standard', 0, 'balanced', ?, '', ?, 1, 'standard', ?, '', ?, '', '[]', '[]', '', ?, ?, NULL, NULL, NULL)",
      [
        work.title.trim(),
        job.jobId,
        job.jobTitle || work.job,
        job.company || work.company,
        serialized.content,
        serialized.template,
        serialized.formatConfig,
        work.doc.language,
        work.note.trim(),
        now,
        now,
      ],
    );
    const id = Number(result.lastInsertRowid);
    await insertVersion(tx, id, work, 1, V3.s_be1382c4);
    return { id, revision: 1, savedAt: now };
  });
  return saved;
}

/** Update with optimistic concurrency: the WHERE clause still carries the loaded revision. */
export async function saveResume(
  db: BrowserDatabasePort,
  id: number,
  work: Work,
  baseRevision: number,
  jobId: number | null,
  changeSummary: string,
  baseFormatConfig: Record<string, unknown> = {},
): Promise<{ revision: number; savedAt: string }> {
  const serialized = serializeWork(work, baseFormatConfig);
  return db.mutate(async (tx) => {
    const current = await tx.get<{ revision: number; deleted_at: string | null }>(
      "SELECT revision, deleted_at FROM resume_record WHERE id = ?",
      [id],
    );
    if (!current || current.deleted_at) throw new Error("resume.notFound");
    if (Number(current.revision ?? 0) !== baseRevision) throw new SaveConflictError();
    const job = await jobSnapshot(tx, jobId);
    const now = utcNow();
    const result = await tx.run(
      "UPDATE resume_record SET title = ?, job_id = ?, job_title = ?, company = ?, content = ?, template = ?, language = ?, note = ?, format_config = ?, revision = ?, draft = 0, updated_at = ? WHERE id = ? AND revision = ? AND deleted_at IS NULL",
      [
        work.title.trim(),
        job.jobId,
        job.jobTitle || work.job,
        job.company || work.company,
        serialized.content,
        serialized.template,
        work.doc.language,
        work.note.trim(),
        serialized.formatConfig,
        baseRevision + 1,
        now,
        id,
        baseRevision,
      ],
    );
    if (result.changes !== 1) throw new SaveConflictError();
    await insertVersion(tx, id, work, baseRevision + 1, changeSummary);
    return { revision: baseRevision + 1, savedAt: now };
  });
}

export interface ResumeVersionRow {
  id: number;
  resume_id: number;
  name: string;
  change_summary: string;
  job_title: string;
  company: string;
  content: unknown;
  render_context: unknown;
  source_revision: number;
  created_at: string;
}

export async function listVersions(
  db: BrowserDatabasePort,
  resumeId: number,
): Promise<ResumeVersionRow[]> {
  return db.all<ResumeVersionRow>(
    "SELECT id, resume_id, name, change_summary, job_title, company, content, render_context, source_revision, created_at FROM resume_version WHERE resume_id = ? ORDER BY created_at DESC, id DESC",
    [resumeId],
  );
}

export function workFromVersion(current: Work, version: ResumeVersionRow): Work {
  const doc = parseResumeDocument(version.content);
  const ctx = parseJsonObject(version.render_context);
  const style = sanitizeStyle(ctx.style);
  const photo =
    typeof ctx.photo === "string" && ctx.photo.startsWith("data:image/")
      ? ctx.photo
      : current.photo;
  return {
    ...current,
    title: version.name || current.title,
    job: typeof ctx.job === "string" ? ctx.job : current.job,
    company: typeof ctx.company === "string" ? ctx.company : current.company,
    template: templateKeyFrom(ctx.template),
    style,
    photo,
    doc: doc ?? current.doc,
  };
}

export { clone };
