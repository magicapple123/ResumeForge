// SPDX-License-Identifier: Apache-2.0
/** In-memory SQLite schema + adapter for browser tracker repository tests (no runtime files). */
import type { BrowserDatabasePort, DbSession } from "../../platform/contracts";
import { SqliteConnection, type SqlEngine, type SqlParam } from "../../core/sqlite";

type TrackerDb = Pick<BrowserDatabasePort, "all" | "get" | "run" | "mutate">;

const SCHEMA = `
CREATE TABLE job (id INTEGER PRIMARY KEY, title VARCHAR(128) NOT NULL, company VARCHAR(128) NOT NULL, updated_at DATETIME NOT NULL, deleted_at DATETIME);
CREATE TABLE resume_record (id INTEGER PRIMARY KEY, title VARCHAR(256) NOT NULL, company VARCHAR(128) NOT NULL, job_title VARCHAR(128) NOT NULL, updated_at DATETIME NOT NULL, deleted_at DATETIME, draft BOOLEAN NOT NULL DEFAULT 0);
CREATE TABLE application_track (
  id INTEGER PRIMARY KEY, company VARCHAR(128) NOT NULL, title VARCHAR(128) NOT NULL,
  company_key VARCHAR(128) NOT NULL, title_key VARCHAR(128) NOT NULL, status VARCHAR(24) NOT NULL,
  stage_note VARCHAR(64) NOT NULL, applied_at VARCHAR(16) NOT NULL, status_date VARCHAR(16) NOT NULL,
  next_action VARCHAR(255) NOT NULL, next_action_date VARCHAR(16) NOT NULL, note TEXT NOT NULL,
  evidence TEXT NOT NULL, job_id INTEGER, resume_id INTEGER, resume_title VARCHAR(256) NOT NULL,
  channel VARCHAR(24) NOT NULL, source VARCHAR(16) NOT NULL, created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL, deleted_at DATETIME, link VARCHAR(2048) NOT NULL DEFAULT '',
  external_resume_id INTEGER, source_mail_message_id INTEGER,
  CONSTRAINT uq_application_track_company_title UNIQUE (company_key, title_key),
  FOREIGN KEY(job_id) REFERENCES job (id) ON DELETE SET NULL,
  FOREIGN KEY(resume_id) REFERENCES resume_record (id) ON DELETE SET NULL
);
CREATE TABLE application_track_event (id INTEGER PRIMARY KEY, track_id INTEGER NOT NULL, event_at DATETIME NOT NULL, status_date VARCHAR(16) NOT NULL, source VARCHAR(16) NOT NULL, user_confirmed BOOLEAN NOT NULL, from_status VARCHAR(24) NOT NULL, to_status VARCHAR(24) NOT NULL, FOREIGN KEY(track_id) REFERENCES application_track (id) ON DELETE CASCADE);
CREATE TABLE reminder (id INTEGER PRIMARY KEY, title VARCHAR(200) NOT NULL, remind_at DATETIME NOT NULL, kind VARCHAR(32) NOT NULL, status VARCHAR(16) NOT NULL, track_id INTEGER, job_id INTEGER, resume_id INTEGER, note TEXT NOT NULL, created_at DATETIME NOT NULL, updated_at DATETIME NOT NULL, deleted_at DATETIME, last_notified_at DATETIME, recurrence VARCHAR(16) NOT NULL DEFAULT 'none', recurrence_until DATETIME, external_resume_id INTEGER, source_mail_message_id INTEGER, FOREIGN KEY(track_id) REFERENCES application_track (id) ON DELETE SET NULL, FOREIGN KEY(job_id) REFERENCES job (id) ON DELETE SET NULL, FOREIGN KEY(resume_id) REFERENCES resume_record (id) ON DELETE SET NULL);
CREATE TABLE reminder_occurrence (id INTEGER PRIMARY KEY, reminder_id INTEGER NOT NULL, due_at DATETIME NOT NULL, status VARCHAR(16) NOT NULL DEFAULT 'pending', notified_at DATETIME, snoozed_from DATETIME, created_at DATETIME NOT NULL, updated_at DATETIME NOT NULL, FOREIGN KEY(reminder_id) REFERENCES reminder (id) ON DELETE CASCADE);
`;

export class TestTrackerDb implements TrackerDb {
  private readonly conn: SqliteConnection;
  private readonly session: DbSession;

  constructor(engine: SqlEngine) {
    this.conn = new SqliteConnection(engine);
    this.conn.exec("PRAGMA foreign_keys = ON;");
    this.conn.exec(SCHEMA);
    this.session = {
      all: async <T>(sql: string, params?: SqlParam[]) =>
        this.conn.all(sql, params ?? []) as unknown as T[],
      get: async <T>(sql: string, params?: SqlParam[]) =>
        this.conn.get(sql, params ?? []) as unknown as T | undefined,
      run: async (sql: string, params?: SqlParam[]) => this.conn.run(sql, params ?? []),
      exec: async (sql: string) => this.conn.exec(sql),
    };
  }

  async all<T = Record<string, SqlParam>>(sql: string, params?: SqlParam[]): Promise<T[]> {
    return this.conn.all(sql, params ?? []) as unknown as T[];
  }

  async get<T = Record<string, SqlParam>>(
    sql: string,
    params?: SqlParam[],
  ): Promise<T | undefined> {
    return this.conn.get(sql, params ?? []) as unknown as T | undefined;
  }

  async run(sql: string, params?: SqlParam[]) {
    return this.conn.run(sql, params ?? []);
  }

  async mutate<T>(work: (tx: DbSession) => Promise<T> | T): Promise<T> {
    this.conn.exec("BEGIN IMMEDIATE");
    try {
      const result = await work(this.session);
      this.conn.exec("COMMIT");
      return result;
    } catch (error) {
      this.conn.exec("ROLLBACK");
      throw error;
    }
  }

  close(): void {
    this.conn.close();
  }
}

export function createTrackerTestDb(engine: SqlEngine): TestTrackerDb {
  return new TestTrackerDb(engine);
}

const SEED_STAMP = "2026-12-28 13:42:30";

/** Seed one live job/resume (plus a deleted job and a draft resume) for option/FK tests. */
export async function seedOptionRows(db: TestTrackerDb): Promise<void> {
  await db.run(
    "INSERT INTO job (id, title, company, updated_at, deleted_at) VALUES (1, ?, ?, ?, NULL)",
    ["Backend Intern", "Acme", SEED_STAMP],
  );
  await db.run(
    "INSERT INTO job (id, title, company, updated_at, deleted_at) VALUES (2, ?, ?, ?, ?)",
    ["Old Job", "Acme", SEED_STAMP, SEED_STAMP],
  );
  await db.run(
    "INSERT INTO resume_record (id, title, company, job_title, updated_at, deleted_at, draft) VALUES (1, ?, ?, ?, ?, NULL, 0)",
    ["Backend resume", "Acme", "Backend Intern", SEED_STAMP],
  );
  await db.run(
    "INSERT INTO resume_record (id, title, company, job_title, updated_at, deleted_at, draft) VALUES (2, ?, ?, ?, ?, NULL, 1)",
    ["Draft resume", "Acme", "Backend Intern", SEED_STAMP],
  );
  await db.run(
    "INSERT INTO resume_record (id, title, company, job_title, updated_at, deleted_at, draft) VALUES (3, ?, ?, ?, ?, ?, 0)",
    ["Deleted resume", "Acme", "Backend Intern", SEED_STAMP, SEED_STAMP],
  );
}
