// SPDX-License-Identifier: Apache-2.0
/** Job repository: explicit full-column reads, atomic writes and soft-delete/restore. */
import type { BrowserDatabasePort } from "../../platform/contracts";
import { sqlNow } from "../../ui/format";
import {
  JOB_RECOGNITION_SOURCES,
  JOB_STATUS_OPEN,
  type Job,
  type JobRecognitionSource,
} from "../../../types/job";
import type { SkillTag } from "../../../types/common";
import {
  normalizeJobInput,
  resolveFavoriteChange,
  type FavoriteState,
  type JobInput,
} from "./jobFields";

type SqlValue = string | number | null;

/** All 27 `job` columns in schema order; plus queue_only so queue-only rows stay readable. */
export const JOB_COLUMNS = [
  "id",
  "title",
  "company",
  "location",
  "salary",
  "job_type",
  "description",
  "requirements",
  "additional_info",
  "keywords",
  "source",
  "source_url",
  "posted_at",
  "status",
  "note",
  "note_images",
  "favorite",
  "recognition_source",
  "origin_source",
  "created_at",
  "updated_at",
  "deleted_at",
  "analysis_cache",
  "ghost_ignored",
  "favorited_at",
  "favorited_at_estimated",
  "queue_only",
] as const;

const COLUMN_SQL = JOB_COLUMNS.join(", ");
export const JOB_LIST_LIMIT = 500;

export type JobView = "active" | "trash";

export interface JobRecord extends Omit<Job, "favorited_at" | "favorited_at_estimated"> {
  favorited_at: string | null;
  favorited_at_estimated: boolean;
  deleted_at: string | null;
  ghost_ignored: boolean;
  queue_only: boolean;
  analysis_cache: string;
}

export interface JobListQuery {
  view?: JobView;
  q?: string;
  status?: string;
  jobType?: string;
  favoriteOnly?: boolean;
  limit?: number;
}

export interface JobListResult {
  items: JobRecord[];
  total: number;
  truncated: boolean;
  limit: number;
}

type RawJobRow = Record<string, unknown>;

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function asBoolean(value: unknown): boolean {
  return value === true || value === 1 || value === "1" || value === "true";
}

function parseJsonArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string") return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function parseKeywords(value: unknown): SkillTag[] {
  return parseJsonArray(value).flatMap((item) => {
    if (typeof item !== "object" || item === null) return [];
    const record = item as { name?: unknown; category?: unknown };
    if (typeof record.name !== "string" || !record.name) return [];
    return [
      { name: record.name, category: typeof record.category === "string" ? record.category : "" },
    ];
  });
}

function parseNoteImages(value: unknown): string[] {
  return parseJsonArray(value).filter((item): item is string => typeof item === "string");
}

function toJobRecord(row: RawJobRow): JobRecord {
  return {
    id: asNumber(row.id),
    title: asString(row.title),
    company: asString(row.company),
    location: asString(row.location),
    salary: asString(row.salary),
    job_type: asString(row.job_type),
    description: asString(row.description),
    requirements: asString(row.requirements),
    additional_info: asString(row.additional_info),
    keywords: parseKeywords(row.keywords),
    source: asString(row.source),
    source_url: asString(row.source_url),
    posted_at: asString(row.posted_at),
    status: asString(row.status),
    note: asString(row.note),
    note_images: parseNoteImages(row.note_images),
    favorite: asBoolean(row.favorite),
    recognition_source: asString(row.recognition_source) as JobRecognitionSource,
    origin_source: asString(row.origin_source),
    created_at: asString(row.created_at),
    updated_at: asString(row.updated_at),
    deleted_at: typeof row.deleted_at === "string" ? row.deleted_at : null,
    ghost_ignored: asBoolean(row.ghost_ignored),
    analysis_cache: asString(row.analysis_cache, "{}"),
    favorited_at: typeof row.favorited_at === "string" ? row.favorited_at : null,
    favorited_at_estimated: asBoolean(row.favorited_at_estimated),
    queue_only: asBoolean(row.queue_only),
  };
}

/** Escape LIKE wildcards so literal `%`, `_` and `\` in a query only match themselves. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

function buildListWhere(query: JobListQuery): { whereSql: string; params: SqlValue[] } {
  const clauses: string[] = [
    query.view === "trash" ? "deleted_at IS NOT NULL" : "deleted_at IS NULL",
  ];
  const params: SqlValue[] = [];
  if (query.favoriteOnly) clauses.push("favorite = 1");
  const status = (query.status ?? "").trim();
  if (status) {
    clauses.push("status = ?");
    params.push(status);
  }
  const jobType = (query.jobType ?? "").trim();
  if (jobType) {
    clauses.push("job_type = ?");
    params.push(jobType);
  }
  const keyword = (query.q ?? "").trim();
  if (keyword) {
    const pattern = `%${escapeLike(keyword)}%`;
    // keywords is the job's JSON tag list, so the search placeholder's "标签" promise holds.
    clauses.push(
      "(title LIKE ? ESCAPE '\\' OR company LIKE ? ESCAPE '\\' OR location LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' OR requirements LIKE ? ESCAPE '\\' OR note LIKE ? ESCAPE '\\' OR keywords LIKE ? ESCAPE '\\')",
    );
    params.push(pattern, pattern, pattern, pattern, pattern, pattern, pattern);
  }
  return { whereSql: `WHERE ${clauses.join(" AND ")}`, params };
}

function normalizeLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return JOB_LIST_LIMIT;
  return Math.min(Math.max(Math.trunc(limit), 1), JOB_LIST_LIMIT);
}

export async function listJobs(
  db: BrowserDatabasePort,
  query: JobListQuery = {},
): Promise<JobListResult> {
  const { whereSql, params } = buildListWhere(query);
  const limit = normalizeLimit(query.limit);
  const countRow = await db.get<{ total?: unknown }>(
    `SELECT COUNT(*) AS total FROM job ${whereSql}`,
    params,
  );
  const total = Number(countRow?.total ?? 0);
  const rows = await db.all<RawJobRow>(
    `SELECT ${COLUMN_SQL} FROM job ${whereSql} ORDER BY updated_at DESC, id DESC LIMIT ?`,
    [...params, limit],
  );
  const items = rows.map(toJobRecord);
  return { items, total, truncated: total > items.length, limit };
}

export async function getJob(db: BrowserDatabasePort, id: number): Promise<JobRecord | null> {
  const row = await db.get<RawJobRow>(`SELECT ${COLUMN_SQL} FROM job WHERE id = ?`, [id]);
  return row ? toJobRecord(row) : null;
}

const INSERT_JOB_SQL = `INSERT INTO job (
  title, company, location, salary, job_type, description, requirements, additional_info,
  keywords, source, source_url, posted_at, status, note, note_images, favorite,
  recognition_source, origin_source, created_at, updated_at, deleted_at, analysis_cache,
  ghost_ignored, favorited_at, favorited_at_estimated, queue_only
) VALUES (
  ?, ?, ?, ?, ?, ?, ?, ?,
  '[]', '', ?, '', ?, ?, '[]', ?,
  ?, ?, ?, ?, NULL, '{}',
  0, ?, 0, 0
)`;

function buildInsertParams(input: JobInput, now: string): SqlValue[] {
  const normalized = normalizeJobInput(input);
  const favoriteStamp = normalized.favorite ? now : null;
  return [
    normalized.title,
    normalized.company,
    normalized.location,
    normalized.salary,
    normalized.job_type,
    normalized.description,
    normalized.requirements,
    normalized.additional_info,
    normalized.source_url,
    normalized.status || JOB_STATUS_OPEN,
    normalized.note,
    normalized.favorite ? 1 : 0,
    normalized.recognition_source || JOB_RECOGNITION_SOURCES[0],
    normalized.origin_source,
    now,
    now,
    favoriteStamp,
  ];
}

/** Batch insert in one transaction; callers validate entries first and report skipped ones. */
export async function createJobs(
  db: BrowserDatabasePort,
  inputs: JobInput[],
): Promise<JobRecord[]> {
  if (inputs.length === 0) return [];
  const prepared = inputs.map((input) => normalizeJobInput(input));
  return db.mutate(async (tx) => {
    const now = sqlNow();
    const created: JobRecord[] = [];
    for (const input of prepared) {
      const result = await tx.run(INSERT_JOB_SQL, buildInsertParams(input, now));
      const row = await tx.get<RawJobRow>(`SELECT ${COLUMN_SQL} FROM job WHERE id = ?`, [
        result.lastInsertRowid,
      ]);
      if (row) created.push(toJobRecord(row));
    }
    return created;
  });
}

export async function createJob(
  db: BrowserDatabasePort,
  input: JobInput,
): Promise<JobRecord | null> {
  const [created] = await createJobs(db, [input]);
  return created ?? null;
}

const UPDATE_JOB_SQL = `UPDATE job SET
  title = ?, company = ?, location = ?, salary = ?, job_type = ?, status = ?,
  description = ?, requirements = ?, additional_info = ?, source_url = ?, origin_source = ?,
  note = ?, recognition_source = ?, favorite = ?, favorited_at = ?, favorited_at_estimated = ?,
  updated_at = ?
WHERE id = ?`;

/** Edit fields only: created_at, keywords, note_images, analysis_cache and queue_only stay put. */
export async function updateJob(
  db: BrowserDatabasePort,
  id: number,
  input: JobInput,
): Promise<JobRecord | null> {
  const normalized = normalizeJobInput(input);
  return db.mutate(async (tx) => {
    const existing = await tx.get<RawJobRow>(`SELECT ${COLUMN_SQL} FROM job WHERE id = ?`, [id]);
    if (!existing) return null;
    const current = toJobRecord(existing);
    const now = sqlNow();
    const favoriteCurrent: FavoriteState = {
      favorite: current.favorite,
      favorited_at: current.favorited_at,
      favorited_at_estimated: current.favorited_at_estimated,
    };
    const favoriteNext =
      resolveFavoriteChange(favoriteCurrent, normalized.favorite, now) ?? favoriteCurrent;
    await tx.run(UPDATE_JOB_SQL, [
      normalized.title,
      normalized.company,
      normalized.location,
      normalized.salary,
      normalized.job_type,
      normalized.status || JOB_STATUS_OPEN,
      normalized.description,
      normalized.requirements,
      normalized.additional_info,
      normalized.source_url,
      normalized.origin_source,
      normalized.note,
      normalized.recognition_source || JOB_RECOGNITION_SOURCES[0],
      favoriteNext.favorite ? 1 : 0,
      favoriteNext.favorited_at,
      favoriteNext.favorited_at_estimated ? 1 : 0,
      now,
      id,
    ]);
    const updated = await tx.get<RawJobRow>(`SELECT ${COLUMN_SQL} FROM job WHERE id = ?`, [id]);
    return updated ? toJobRecord(updated) : null;
  });
}

/** Desktop T15/R2: favorites are marks, not edits, so updated_at is intentionally kept. */
export async function setJobFavorite(
  db: BrowserDatabasePort,
  id: number,
  favorite: boolean,
): Promise<JobRecord | null> {
  return db.mutate(async (tx) => {
    const existing = await tx.get<RawJobRow>(`SELECT ${COLUMN_SQL} FROM job WHERE id = ?`, [id]);
    if (!existing) return null;
    const current = toJobRecord(existing);
    const next = resolveFavoriteChange(
      {
        favorite: current.favorite,
        favorited_at: current.favorited_at,
        favorited_at_estimated: current.favorited_at_estimated,
      },
      favorite,
      sqlNow(),
    );
    if (!next) return current;
    await tx.run(
      "UPDATE job SET favorite = ?, favorited_at = ?, favorited_at_estimated = ? WHERE id = ?",
      [next.favorite ? 1 : 0, next.favorited_at, next.favorited_at_estimated ? 1 : 0, id],
    );
    const updated = await tx.get<RawJobRow>(`SELECT ${COLUMN_SQL} FROM job WHERE id = ?`, [id]);
    return updated ? toJobRecord(updated) : null;
  });
}

/**
 * Lite hard delete (irreversible, confirmed by the caller). Foreign keys stay ON, so rows in
 * other tables that reference this job (interview sessions, question banks, resumes…) get
 * their `job_id` set to NULL instead of blocking the delete or leaving dangling ids.
 */
export async function hardDeleteJob(db: BrowserDatabasePort, id: number): Promise<boolean> {
  return db.mutate(async (tx) => {
    const result = await tx.run("DELETE FROM job WHERE id = ?", [id]);
    return result.changes > 0;
  });
}

export async function softDeleteJob(db: BrowserDatabasePort, id: number): Promise<boolean> {
  const now = sqlNow();
  return db.mutate(async (tx) => {
    const result = await tx.run("UPDATE job SET deleted_at = ?, updated_at = ? WHERE id = ?", [
      now,
      now,
      id,
    ]);
    return result.changes > 0;
  });
}

export async function restoreJob(db: BrowserDatabasePort, id: number): Promise<boolean> {
  const now = sqlNow();
  return db.mutate(async (tx) => {
    const result = await tx.run("UPDATE job SET deleted_at = NULL, updated_at = ? WHERE id = ?", [
      now,
      id,
    ]);
    return result.changes > 0;
  });
}
