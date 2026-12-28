// SPDX-License-Identifier: Apache-2.0
/** In-memory BrowserDatabasePort stand-in for interview repository and page tests (no runtime files). */
import type { DatasetSummary, SaveStatus } from "../../../core/model";
import type { SqlParam } from "../../../core/sqlite";
import type {
  BrowserDatabasePort,
  BrowserPlatform,
  DbSession,
  RunResult,
} from "../../../platform/contracts";

export type FakeRow = Record<string, unknown>;
export interface FakeCall {
  sql: string;
  params: SqlParam[];
}

export interface FakeSeed {
  jobs?: FakeRow[];
  resumes?: FakeRow[];
  preps?: FakeRow[];
  experiences?: FakeRow[];
  reviews?: FakeRow[];
  failReadsOnce?: boolean;
  failWritesOnce?: boolean;
}

const DATASET: DatasetSummary = {
  id: "main",
  name: "main",
  createdAt: "2026-12-28 00:00:00",
  updatedAt: "2026-12-28 00:00:00",
  source: "blank",
  isActive: true,
  byteSize: 0,
  assetCount: 0,
  schemaRevision: "0042_job_queue_only",
  browserSchemaVersion: 2,
};

function nextId(rows: FakeRow[]): number {
  return rows.reduce((max, row) => Math.max(max, Number(row.id ?? 0)), 0) + 1;
}

function live(rows: FakeRow[]): FakeRow[] {
  return rows.filter((row) => row.deleted_at == null);
}

export class FakeInterviewDb implements BrowserDatabasePort {
  calls: FakeCall[] = [];
  writes: FakeCall[] = [];
  jobs: FakeRow[];
  resumes: FakeRow[];
  preps: FakeRow[];
  experiences: FakeRow[];
  reviews: FakeRow[];
  failReadsOnce: boolean;
  failWritesOnce: boolean;

  constructor(seed: FakeSeed = {}) {
    this.jobs = [...(seed.jobs ?? [])];
    this.resumes = [...(seed.resumes ?? [])];
    this.preps = [...(seed.preps ?? [])];
    this.experiences = [...(seed.experiences ?? [])];
    this.reviews = [...(seed.reviews ?? [])];
    this.failReadsOnce = seed.failReadsOnce ?? false;
    this.failWritesOnce = seed.failWritesOnce ?? false;
  }

  async all<T>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    if (this.failReadsOnce) {
      this.failReadsOnce = false;
      this.calls.push({ sql, params });
      throw new Error("simulated_interview_read_failure");
    }
    this.calls.push({ sql, params });
    if (sql.includes("FROM question_bank_record")) return live(this.preps) as T[];
    if (sql.includes("FROM interview_experience")) return live(this.experiences) as T[];
    if (sql.includes("FROM interview_review_record")) return live(this.reviews) as T[];
    if (sql.includes("FROM job")) return live(this.jobs) as T[];
    if (sql.includes("FROM resume_record")) return live(this.resumes) as T[];
    return [] as T[];
  }

  async get<T>(sql: string, params: SqlParam[] = []): Promise<T | undefined> {
    return (await this.all<T>(sql, params))[0];
  }

  async run(sql: string, params: SqlParam[] = []): Promise<RunResult> {
    return this.mutate((tx) => tx.run(sql, params));
  }

  async mutate<T>(work: (tx: DbSession) => Promise<T> | T): Promise<T> {
    if (this.failWritesOnce) {
      this.failWritesOnce = false;
      throw new Error("simulated_interview_write_failure");
    }
    const tx: DbSession = {
      all: async <R = Record<string, SqlParam>>(sql: string, params: SqlParam[] = []) =>
        this.all<R>(sql, params),
      get: async <R = Record<string, SqlParam>>(sql: string, params: SqlParam[] = []) =>
        this.get<R>(sql, params),
      run: async (sql: string, params: SqlParam[] = []) => this.runWrite(sql, params),
      exec: async () => undefined,
    };
    return work(tx);
  }

  private runWrite(sql: string, params: SqlParam[]): RunResult {
    this.writes.push({ sql, params });
    if (sql.startsWith("INSERT INTO question_bank_record")) {
      const [
        job_id,
        job_title,
        company,
        resume_id,
        resume_title,
        groups,
        model,
        created_at,
        updated_at,
      ] = params;
      const id = nextId(this.preps);
      this.preps.push({
        id,
        job_id,
        job_title,
        company,
        resume_id,
        resume_title,
        groups,
        model,
        created_at,
        updated_at,
        deleted_at: null,
      });
      return { changes: 1, lastInsertRowid: id };
    }
    if (sql.startsWith("UPDATE question_bank_record")) {
      const [job_id, job_title, company, resume_id, resume_title, groups, model, updated_at, id] =
        params;
      const row = this.preps.find((item) => item.id === id);
      if (!row) return { changes: 0, lastInsertRowid: 0 };
      Object.assign(row, {
        job_id,
        job_title,
        company,
        resume_id,
        resume_title,
        groups,
        model,
        updated_at,
        deleted_at: null,
      });
      return { changes: 1, lastInsertRowid: 0 };
    }
    if (sql.startsWith("DELETE FROM question_bank_record")) {
      const before = this.preps.length;
      this.preps = this.preps.filter((item) => item.id !== params[0]);
      return { changes: before - this.preps.length, lastInsertRowid: 0 };
    }
    if (sql.startsWith("INSERT INTO interview_experience")) {
      const [
        title,
        company,
        position,
        job_id,
        content,
        questions,
        tags,
        difficulty,
        round_type,
        interview_date,
        created_at,
        updated_at,
      ] = params;
      const id = nextId(this.experiences);
      this.experiences.push({
        id,
        title,
        company,
        position,
        job_id,
        content,
        questions,
        tags,
        source: "self",
        difficulty,
        round_type,
        interview_date,
        created_at,
        updated_at,
        deleted_at: null,
      });
      return { changes: 1, lastInsertRowid: id };
    }
    if (sql.startsWith("UPDATE interview_experience")) {
      const [
        title,
        company,
        position,
        job_id,
        content,
        questions,
        tags,
        difficulty,
        round_type,
        interview_date,
        updated_at,
        id,
      ] = params;
      const row = this.experiences.find((item) => item.id === id);
      if (!row) return { changes: 0, lastInsertRowid: 0 };
      Object.assign(row, {
        title,
        company,
        position,
        job_id,
        content,
        questions,
        tags,
        source: "self",
        difficulty,
        round_type,
        interview_date,
        updated_at,
        deleted_at: null,
      });
      return { changes: 1, lastInsertRowid: 0 };
    }
    if (sql.startsWith("DELETE FROM interview_experience")) {
      const before = this.experiences.length;
      this.experiences = this.experiences.filter((item) => item.id !== params[0]);
      return { changes: before - this.experiences.length, lastInsertRowid: 0 };
    }
    if (sql.startsWith("INSERT INTO interview_review_record")) {
      const [
        job_id,
        job_title,
        company,
        resume_id,
        resume_title,
        questions,
        analysis,
        suggestions,
        created_at,
        updated_at,
      ] = params;
      const id = nextId(this.reviews);
      this.reviews.push({
        id,
        job_id,
        job_title,
        company,
        resume_id,
        resume_title,
        questions,
        analysis,
        suggestions,
        model: "manual",
        created_at,
        updated_at,
        deleted_at: null,
      });
      return { changes: 1, lastInsertRowid: id };
    }
    if (sql.startsWith("UPDATE interview_review_record")) {
      const [
        job_id,
        job_title,
        company,
        resume_id,
        resume_title,
        questions,
        analysis,
        suggestions,
        updated_at,
        id,
      ] = params;
      const row = this.reviews.find((item) => item.id === id);
      if (!row) return { changes: 0, lastInsertRowid: 0 };
      Object.assign(row, {
        job_id,
        job_title,
        company,
        resume_id,
        resume_title,
        questions,
        analysis,
        suggestions,
        model: "manual",
        updated_at,
        deleted_at: null,
      });
      return { changes: 1, lastInsertRowid: 0 };
    }
    if (sql.startsWith("DELETE FROM interview_review_record")) {
      const before = this.reviews.length;
      this.reviews = this.reviews.filter((item) => item.id !== params[0]);
      return { changes: before - this.reviews.length, lastInsertRowid: 0 };
    }
    throw new Error("unexpected_interview_write");
  }

  getSaveStatus(): SaveStatus {
    return { status: "idle" };
  }

  subscribeSave(): () => void {
    return () => undefined;
  }

  activeDataset(): DatasetSummary {
    return DATASET;
  }

  async reload(): Promise<void> {}
}

export function createFakePlatform(db: FakeInterviewDb): BrowserPlatform {
  return { db } as unknown as BrowserPlatform;
}
