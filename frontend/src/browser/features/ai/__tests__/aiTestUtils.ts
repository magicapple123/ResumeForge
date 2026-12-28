// SPDX-License-Identifier: Apache-2.0
/** Test doubles for /ai page tests: in-memory SQL-ish DB, real AI service, PWA stub. */
import { vi } from "vitest";
import type {
  BrowserDatabasePort,
  BrowserPlatform,
  DbSession,
  PwaPort,
} from "../../../platform/contracts";
import type { SqlParam } from "../../../core/sqlite";
import { createAiService } from "../../../core/ai/service";
import { MemoryPrefs, MemorySecrets } from "../../../core/ai/__tests__/testSupport";

export interface FakeJobSeed {
  id: number;
  title: string;
  company?: string;
  description?: string;
  requirements?: string;
  additional_info?: string;
}

export interface FakeResumeSeed {
  id: number;
  title: string;
  content: unknown;
  updatedAt?: string;
}

interface FakeResumeRow {
  id: number;
  title: string;
  content: unknown;
  revision: number;
  updatedAt: string;
  jobId: number | null;
  jobTitle: string;
  company: string;
  model: string;
  language: string;
  customInstruction: string;
  draft: number;
}

function fakeDbError(message: string): Error {
  return new Error(message);
}

function normalizeContent(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

export class FakeAiDb {
  jobs: FakeJobSeed[];
  resumes: FakeResumeRow[];
  profiles: Record<string, unknown>[];
  prepRows: Record<string, unknown>[] = [];
  private nextResumeId: number;
  private nextPrepId = 1;

  constructor(
    seed: {
      jobs?: FakeJobSeed[];
      resumes?: FakeResumeSeed[];
      profiles?: Record<string, unknown>[];
    } = {},
  ) {
    this.jobs = seed.jobs ?? [];
    this.profiles = seed.profiles ?? [];
    this.resumes = (seed.resumes ?? []).map((resume) => ({
      id: resume.id,
      title: resume.title,
      content: normalizeContent(resume.content),
      revision: 0,
      updatedAt: resume.updatedAt ?? "2026-01-01 00:00:00",
      jobId: null,
      jobTitle: "",
      company: "",
      model: "",
      language: "zh-CN",
      customInstruction: "",
      draft: 0,
    }));
    this.nextResumeId = Math.max(0, ...this.resumes.map((resume) => resume.id)) + 1;
  }

  async all<T>(sql: string): Promise<T[]> {
    if (sql.includes("FROM job WHERE deleted_at IS NULL") && sql.includes("description")) {
      return this.jobs.map((job) => ({
        id: job.id,
        title: job.title,
        company: job.company ?? "",
        description: job.description ?? "",
        requirements: job.requirements ?? "",
        additional_info: job.additional_info ?? "",
      })) as unknown as T[];
    }
    if (sql.includes("FROM resume_record WHERE deleted_at IS NULL AND draft = 0")) {
      return this.resumes
        .filter((resume) => resume.draft === 0)
        .map((resume) => ({
          id: resume.id,
          title: resume.title,
          content:
            typeof resume.content === "string" ? resume.content : JSON.stringify(resume.content),
          updated_at: resume.updatedAt,
          created_at: resume.updatedAt,
        })) as unknown as T[];
    }
    if (sql.includes("FROM profile_entry WHERE deleted_at IS NULL")) {
      return this.profiles as unknown as T[];
    }
    throw fakeDbError(`FakeAiDb unhandled all: ${sql}`);
  }

  async mutate<T>(work: (tx: DbSession) => Promise<T> | T): Promise<T> {
    const tx: DbSession = {
      all: async <R>() => [] as R[],
      get: async <R>(sql: string, params: SqlParam[] = []) => {
        if (sql.includes("FROM job WHERE id = ?")) {
          const job = this.jobs.find((item) => item.id === Number(params[0]));
          return (
            job ? { id: job.id, title: job.title, company: job.company ?? "" } : undefined
          ) as R | undefined;
        }
        if (sql.includes("FROM resume_record WHERE id = ?")) {
          const row = this.resumes.find(
            (item) => item.id === Number(params[0]) && item.draft === 0,
          );
          return (
            row
              ? { id: row.id, content: JSON.stringify(row.content), revision: row.revision }
              : undefined
          ) as R | undefined;
        }
        throw fakeDbError(`FakeAiDb unhandled get: ${sql}`);
      },
      run: async (sql: string, params: SqlParam[] = []) => {
        if (sql.startsWith("INSERT INTO resume_record")) {
          const id = this.nextResumeId;
          this.nextResumeId += 1;
          this.resumes.push({
            id,
            title: String(params[0] ?? ""),
            jobId: params[1] === null || params[1] === undefined ? null : Number(params[1]),
            jobTitle: String(params[2] ?? ""),
            company: String(params[3] ?? ""),
            content: JSON.parse(String(params[4] ?? "{}")) as unknown,
            model: String(params[5] ?? ""),
            language: String(params[6] ?? ""),
            customInstruction: String(params[7] ?? ""),
            revision: 0,
            updatedAt: String(params[8] ?? ""),
            draft: 0,
          });
          return { changes: 1, lastInsertRowid: id };
        }
        if (sql.startsWith("UPDATE resume_record SET content")) {
          const row = this.resumes.find(
            (item) => item.id === Number(params[2]) && item.draft === 0,
          );
          if (!row) return { changes: 0, lastInsertRowid: 0 };
          row.content = JSON.parse(String(params[0] ?? "{}")) as unknown;
          row.revision += 1;
          row.updatedAt = String(params[1] ?? "");
          return { changes: 1, lastInsertRowid: 0 };
        }
        if (sql.startsWith("INSERT INTO question_bank_record")) {
          const id = this.nextPrepId;
          this.nextPrepId += 1;
          this.prepRows.push({
            id,
            job_id: params[0],
            job_title: params[1],
            company: params[2],
            resume_id: params[3],
            resume_title: params[4],
            groups: JSON.parse(String(params[5] ?? "[]")) as unknown,
            model: params[6],
            created_at: params[7],
            updated_at: params[8],
          });
          return { changes: 1, lastInsertRowid: id };
        }
        throw fakeDbError(`FakeAiDb unhandled run: ${sql}`);
      },
      exec: async () => undefined,
    };
    return work(tx);
  }
}

export interface UiTestPlatform {
  platform: BrowserPlatform;
  prefs: MemoryPrefs;
  secrets: MemorySecrets;
  db: FakeAiDb;
  fetchImpl: ReturnType<typeof vi.fn>;
  setOffline: (value: boolean) => void;
}

export function createUiTestPlatform(
  seed: ConstructorParameters<typeof FakeAiDb>[0],
  options: { offline?: boolean; fetchImpl?: ReturnType<typeof vi.fn> } = {},
): UiTestPlatform {
  const prefs = new MemoryPrefs();
  const secrets = new MemorySecrets();
  const db = new FakeAiDb(seed);
  const fetchImpl = options.fetchImpl ?? vi.fn();
  const service = createAiService({
    store: secrets.asStore(),
    prefs,
    now: () => new Date("2026-01-02T03:04:05.000Z"),
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
  let offline = options.offline === true;
  // Stable snapshots: useSyncExternalStore requires getSnapshot to return cached values.
  const updateSnapshot = { registered: false, updateAvailable: false, activating: false };
  const pwa = {
    isOffline: () => offline,
    subscribeOffline: () => () => undefined,
    getUpdateState: () => updateSnapshot,
    subscribeUpdate: () => () => undefined,
    init: async () => undefined,
    checkForUpdate: async () => undefined,
    applyUpdate: async () => undefined,
    canInstall: () => false,
    promptInstall: async () => undefined,
    subscribeInstall: () => () => undefined,
  } as unknown as PwaPort;
  const platform = {
    db: db as unknown as BrowserDatabasePort,
    ai: service,
    pwa,
  } as unknown as BrowserPlatform;
  return {
    platform,
    prefs,
    secrets,
    db,
    fetchImpl,
    setOffline: (value: boolean) => {
      offline = value;
    },
  };
}
