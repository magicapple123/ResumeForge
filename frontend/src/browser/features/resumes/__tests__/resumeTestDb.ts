// SPDX-License-Identifier: Apache-2.0
/** In-memory SQLite harness for resumes repository/page tests (no runtime fixtures). */
import {
  initSqlEngine,
  SqliteConnection,
  type SqlEngine,
  type SqlParam,
} from "../../../core/sqlite";
import type { DbSession } from "../../../platform/contracts";
import type { ResumeDb } from "../repository";

export interface ResumeTestDb {
  db: ResumeDb;
  raw: SqliteConnection;
  close: () => void;
}

const SCHEMA = [
  "CREATE TABLE job (",
  "  id INTEGER PRIMARY KEY,",
  "  title VARCHAR(128) NOT NULL DEFAULT '',",
  "  company VARCHAR(128) NOT NULL DEFAULT '',",
  "  created_at DATETIME NOT NULL,",
  "  updated_at DATETIME NOT NULL,",
  "  deleted_at DATETIME",
  ");",
  "CREATE TABLE profile_entry (",
  "  id INTEGER PRIMARY KEY,",
  "  entry_id VARCHAR(32) NOT NULL UNIQUE,",
  "  section_key VARCHAR(48) NOT NULL,",
  "  sort_order INTEGER NOT NULL DEFAULT 0,",
  "  \"values\" JSON NOT NULL DEFAULT '{}',",
  "  revision INTEGER NOT NULL DEFAULT 1,",
  "  deleted_at DATETIME,",
  "  created_at DATETIME NOT NULL",
  ");",
  "CREATE TABLE resume_record (",
  "  id INTEGER PRIMARY KEY,",
  "  title VARCHAR(256) NOT NULL,",
  "  job_id INTEGER,",
  "  job_title VARCHAR(128) NOT NULL,",
  "  company VARCHAR(128) NOT NULL,",
  "  content JSON NOT NULL,",
  "  warnings JSON NOT NULL,",
  "  source VARCHAR(16) NOT NULL,",
  "  favorite BOOLEAN NOT NULL,",
  "  favorited_at DATETIME,",
  "  favorited_at_estimated BOOLEAN NOT NULL DEFAULT 0,",
  "  draft BOOLEAN NOT NULL DEFAULT 0,",
  "  revision INTEGER NOT NULL DEFAULT 0,",
  "  document_mode VARCHAR(16) NOT NULL DEFAULT 'resume',",
  "  document_version INTEGER NOT NULL DEFAULT 2,",
  "  model VARCHAR(64) NOT NULL DEFAULT '',",
  "  tone VARCHAR(32) NOT NULL DEFAULT 'standard',",
  "  enhancement_enabled BOOLEAN NOT NULL DEFAULT 0,",
  "  enhancement_level VARCHAR(16) NOT NULL DEFAULT 'balanced',",
  "  template VARCHAR(32) NOT NULL DEFAULT 'classic',",
  "  format_name VARCHAR(64) NOT NULL DEFAULT '',",
  "  format_config JSON NOT NULL DEFAULT '{}',",
  "  page_limit INTEGER NOT NULL DEFAULT 1,",
  "  font_scale VARCHAR(16) NOT NULL DEFAULT 'standard',",
  "  language VARCHAR(16) NOT NULL DEFAULT 'zh-CN',",
  "  custom_instruction TEXT NOT NULL DEFAULT '',",
  "  note TEXT NOT NULL DEFAULT '',",
  "  parse_error TEXT NOT NULL DEFAULT '',",
  "  coverage_notes JSON NOT NULL DEFAULT '[]',",
  "  fact_annotations JSON NOT NULL DEFAULT '[]',",
  "  rationale TEXT NOT NULL DEFAULT '',",
  "  created_at DATETIME NOT NULL,",
  "  updated_at DATETIME,",
  "  deleted_at DATETIME,",
  "  parent_revision_id INTEGER,",
  "  context_snapshot JSON,",
  "  FOREIGN KEY(job_id) REFERENCES job(id) ON DELETE SET NULL",
  ");",
].join("\n");

export async function createResumeTestDb(): Promise<ResumeTestDb> {
  const engine: SqlEngine = await initSqlEngine();
  const raw = new SqliteConnection(engine);
  raw.exec(SCHEMA);
  raw.exec("PRAGMA foreign_keys = ON;");
  const session = (): DbSession => ({
    all: async <T = Record<string, SqlParam>>(sql: string, params: SqlParam[] = []) =>
      raw.all<T>(sql, params),
    get: async <T = Record<string, SqlParam>>(sql: string, params: SqlParam[] = []) =>
      raw.get<T>(sql, params),
    run: async (sql: string, params: SqlParam[] = []) => raw.run(sql, params),
    exec: async (sql: string) => {
      raw.exec(sql);
    },
  });
  const db: ResumeDb = {
    all: async <T = Record<string, SqlParam>>(sql: string, params: SqlParam[] = []) =>
      raw.all<T>(sql, params),
    get: async <T = Record<string, SqlParam>>(sql: string, params: SqlParam[] = []) =>
      raw.get<T>(sql, params),
    mutate: async <T>(work: (tx: DbSession) => Promise<T> | T): Promise<T> => {
      raw.exec("BEGIN IMMEDIATE;");
      try {
        const result = await work(session());
        raw.exec("COMMIT;");
        return result;
      } catch (error) {
        try {
          raw.exec("ROLLBACK;");
        } catch {
          // The test connection is discarded after a failed transaction.
        }
        throw error;
      }
    },
  };
  return { db, raw, close: () => raw.close() };
}

export function seedJob(
  harness: ResumeTestDb,
  job: {
    id: number;
    title: string;
    company?: string;
    updatedAt?: string;
    deletedAt?: string | null;
  },
): void {
  const stamp = job.updatedAt ?? "2026-12-28 12:00:00";
  harness.raw.run(
    "INSERT INTO job (id, title, company, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?)",
    [job.id, job.title, job.company ?? "", stamp, stamp, job.deletedAt ?? null],
  );
}

export function seedProfileEntry(
  harness: ResumeTestDb,
  entry: {
    entryId: string;
    sectionKey: string;
    sortOrder: number;
    values: Record<string, string>;
    deletedAt?: string | null;
  },
): void {
  harness.raw.run(
    'INSERT INTO profile_entry (entry_id, section_key, sort_order, "values", revision, deleted_at, created_at) VALUES (?, ?, ?, ?, 1, ?, ?)',
    [
      entry.entryId,
      entry.sectionKey,
      entry.sortOrder,
      JSON.stringify(entry.values),
      entry.deletedAt ?? null,
      "2026-12-28 09:00:00",
    ],
  );
}

/** A compact fictional profile with summary, one experience and two skills. */
export function seedDefaultProfile(harness: ResumeTestDb): void {
  seedProfileEntry(harness, {
    entryId: "entry-basic",
    sectionKey: "basic_info",
    sortOrder: 0,
    values: {
      "basic_info.name": "Ada Lovelace",
      "basic_info.job_intention": "Backend Engineer",
      "basic_info.email": "ada@example.com",
      "basic_info.phone": "138-0000-0000",
      "basic_info.photo": "data:image/png;base64,iVBORw0KGgo=",
    },
  });
  seedProfileEntry(harness, {
    entryId: "entry-summary",
    sectionKey: "summary",
    sortOrder: 0,
    values: { "summary.content": "Builds reliable services." },
  });
  seedProfileEntry(harness, {
    entryId: "entry-exp-1",
    sectionKey: "experiences",
    sortOrder: 0,
    values: {
      "experiences.company": "Analytical Engines",
      "experiences.title": "Senior Engineer",
      "experiences.start_date": "2022.01",
      "experiences.end_date": "2024.06",
      "experiences.description": "- Built the difference engine pipeline\n- Cut latency by half",
    },
  });
  seedProfileEntry(harness, {
    entryId: "entry-skill-1",
    sectionKey: "skills",
    sortOrder: 0,
    values: { "skills.name": "TypeScript", "skills.level": "Advanced" },
  });
  seedProfileEntry(harness, {
    entryId: "entry-skill-2",
    sectionKey: "skills",
    sortOrder: 1,
    values: { "skills.name": "SQL", "skills.level": "Advanced" },
  });
}

export function insertLegacyResume(
  harness: ResumeTestDb,
  input: {
    title: string;
    content: string;
    template?: string;
    language?: string;
    documentVersion?: number;
    documentMode?: string;
    draft?: boolean;
    deletedAt?: string | null;
    jobId?: number | null;
    jobTitle?: string;
    company?: string;
    note?: string;
    updatedAt?: string;
  },
): number {
  const stamp = input.updatedAt ?? "2026-12-28 12:00:00";
  const result = harness.raw.run(
    "INSERT INTO resume_record (title, job_id, job_title, company, content, warnings, source, favorite, draft, revision, document_mode, document_version, template, language, note, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, '[]', 'manual', 0, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)",
    [
      input.title,
      input.jobId ?? null,
      input.jobTitle ?? "",
      input.company ?? "",
      input.content,
      input.draft ? 1 : 0,
      input.documentMode ?? "resume",
      input.documentVersion ?? 2,
      input.template ?? "classic",
      input.language ?? "zh-CN",
      input.note ?? "",
      stamp,
      stamp,
      input.deletedAt ?? null,
    ],
  );
  return Number(result.lastInsertRowid);
}

export function readResume(harness: ResumeTestDb, id: number): Record<string, unknown> | undefined {
  return harness.raw.get<Record<string, unknown>>("SELECT * FROM resume_record WHERE id = ?", [id]);
}
