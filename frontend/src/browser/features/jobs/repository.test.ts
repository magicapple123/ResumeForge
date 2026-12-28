// SPDX-License-Identifier: Apache-2.0
/** Repository tests against the real SQLite WASM engine with an in-memory job table. */
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { initSqlEngine, SqliteConnection, type SqlParam } from "../../core/sqlite";
import type { BrowserDatabasePort, DbSession } from "../../platform/contracts";
import {
  JOB_RECOGNITION_SOURCES,
  JOB_STATUS_CLOSED,
  JOB_STATUS_OPEN,
  JOB_TYPE_OPTIONS,
} from "../../../types/job";
import { emptyJobInput, type JobInput } from "./jobFields";
import {
  JOB_COLUMNS,
  JOB_LIST_LIMIT,
  createJob,
  createJobs,
  escapeLike,
  getJob,
  listJobs,
  restoreJob,
  setJobFavorite,
  softDeleteJob,
  updateJob,
} from "./repository";

const JOB_DDL = `CREATE TABLE job (
  id INTEGER NOT NULL,
  title VARCHAR(128) NOT NULL,
  company VARCHAR(128) NOT NULL,
  location VARCHAR(64) NOT NULL,
  salary VARCHAR(64) NOT NULL,
  job_type VARCHAR(32) NOT NULL,
  description TEXT NOT NULL,
  requirements TEXT NOT NULL,
  additional_info TEXT NOT NULL,
  keywords JSON NOT NULL,
  source VARCHAR(64) NOT NULL,
  source_url VARCHAR(512) NOT NULL,
  posted_at VARCHAR(32) NOT NULL,
  status VARCHAR(16) NOT NULL,
  note TEXT NOT NULL,
  note_images JSON DEFAULT '[]' NOT NULL,
  favorite BOOLEAN NOT NULL,
  recognition_source VARCHAR(32) DEFAULT '' NOT NULL,
  origin_source VARCHAR(64) DEFAULT '' NOT NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  deleted_at DATETIME,
  analysis_cache JSON DEFAULT '{}' NOT NULL,
  ghost_ignored BOOLEAN DEFAULT 0 NOT NULL,
  favorited_at DATETIME,
  favorited_at_estimated BOOLEAN DEFAULT 0 NOT NULL,
  queue_only BOOLEAN DEFAULT '0' NOT NULL,
  PRIMARY KEY (id)
)`;

const TIMESTAMP = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
const TYPE_VALUES = JOB_TYPE_OPTIONS.map((option) => option.value);

class MemoryDb {
  constructor(private readonly conn: SqliteConnection) {}
  all<T = Record<string, SqlParam>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    return Promise.resolve(this.conn.all<T>(sql, params));
  }
  get<T = Record<string, SqlParam>>(sql: string, params: SqlParam[] = []): Promise<T | undefined> {
    return Promise.resolve(this.conn.get<T>(sql, params));
  }
  run(sql: string, params: SqlParam[] = []) {
    return Promise.resolve(this.conn.run(sql, params));
  }
  async mutate<T>(work: (tx: DbSession) => Promise<T> | T): Promise<T> {
    this.conn.exec("BEGIN IMMEDIATE;");
    try {
      const tx: DbSession = {
        all: async <R = Record<string, SqlParam>>(sql: string, params: SqlParam[] = []) =>
          this.conn.all<R>(sql, params),
        get: async <R = Record<string, SqlParam>>(sql: string, params: SqlParam[] = []) =>
          this.conn.get<R>(sql, params),
        run: async (sql: string, params: SqlParam[] = []) => this.conn.run(sql, params),
        exec: async (sql: string) => {
          this.conn.exec(sql);
        },
      };
      const result = await work(tx);
      this.conn.exec("COMMIT;");
      return result;
    } catch (error) {
      this.conn.exec("ROLLBACK;");
      throw error;
    }
  }
}

let engine: Awaited<ReturnType<typeof initSqlEngine>>;
let conn: SqliteConnection;
let db: BrowserDatabasePort;

beforeAll(async () => {
  engine = await initSqlEngine();
});

beforeEach(() => {
  conn = new SqliteConnection(engine);
  conn.exec(JOB_DDL + ";");
  db = new MemoryDb(conn) as unknown as BrowserDatabasePort;
});

afterEach(() => {
  conn.close();
});

function input(overrides: Partial<JobInput> = {}): JobInput {
  return {
    ...emptyJobInput(),
    title: "Frontend Engineer",
    company: "Acme",
    location: "Remote",
    salary: "20k",
    description: "Build the UI",
    requirements: "React",
    additional_info: "Benefits",
    source_url: "https://example.com/jobs/1",
    origin_source: "Referral",
    note: "Follow up",
    ...overrides,
  };
}

function rawRow(id: number): Record<string, unknown> {
  return (conn.get<Record<string, unknown>>("SELECT * FROM job WHERE id = ?", [id]) ??
    {}) as Record<string, unknown>;
}

function rawCount(): number {
  return Number(conn.get<{ total: number }>("SELECT COUNT(*) AS total FROM job")?.total ?? 0);
}

async function create(overrides: Partial<JobInput> = {}) {
  const created = await createJob(db, input(overrides));
  if (!created) throw new Error();
  return created;
}

describe("job repository schema and inserts", () => {
  it("selects every column of the real job table", () => {
    const names = conn.all<{ name: string }>("PRAGMA table_info(job)").map((column) => column.name);
    expect([...JOB_COLUMNS].sort()).toEqual(names.sort());
    expect(JOB_COLUMNS).toHaveLength(27);
  });

  it("fills every NOT NULL column with desktop-compatible defaults on insert", async () => {
    const created = await create();
    const raw = rawRow(created.id);
    expect(raw.title).toBe("Frontend Engineer");
    expect(raw.company).toBe("Acme");
    expect(raw.location).toBe("Remote");
    expect(raw.salary).toBe("20k");
    expect(raw.job_type).toBe(TYPE_VALUES[0]);
    expect(raw.description).toBe("Build the UI");
    expect(raw.requirements).toBe("React");
    expect(raw.additional_info).toBe("Benefits");
    expect(raw.keywords).toBe("[]");
    expect(raw.source).toBe("");
    expect(raw.source_url).toBe("https://example.com/jobs/1");
    expect(raw.posted_at).toBe("");
    expect(raw.status).toBe(JOB_STATUS_OPEN);
    expect(raw.note).toBe("Follow up");
    expect(raw.note_images).toBe("[]");
    expect(raw.favorite).toBe(0);
    expect(raw.recognition_source).toBe(JOB_RECOGNITION_SOURCES[0]);
    expect(raw.origin_source).toBe("Referral");
    expect(raw.created_at).toMatch(TIMESTAMP);
    expect(raw.updated_at).toMatch(TIMESTAMP);
    expect(raw.created_at).toBe(raw.updated_at);
    expect(raw.deleted_at).toBeNull();
    expect(raw.analysis_cache).toBe("{}");
    expect(raw.ghost_ignored).toBe(0);
    expect(raw.favorited_at).toBeNull();
    expect(raw.favorited_at_estimated).toBe(0);
    expect(raw.queue_only).toBe(0);
    expect(created.keywords).toEqual([]);
    expect(created.note_images).toEqual([]);
    expect(created.favorite).toBe(false);
    expect(created.deleted_at).toBeNull();
  });

  it("stamps favorited_at at insert time when the new job is a favorite", async () => {
    const created = await create({ favorite: true });
    const raw = rawRow(created.id);
    expect(raw.favorite).toBe(1);
    expect(raw.favorited_at).toMatch(TIMESTAMP);
    expect(raw.favorited_at).toBe(raw.created_at);
    expect(raw.favorited_at_estimated).toBe(0);
  });

  it("inserts a JSON batch in one transaction and rolls the batch back on failure", async () => {
    const created = await createJobs(db, [input({ title: "One" }), input({ title: "Two" })]);
    expect(created.map((job) => job.title)).toEqual(["One", "Two"]);
    expect(rawCount()).toBe(2);
    conn.exec(
      "CREATE TRIGGER block_bad_job BEFORE INSERT ON job WHEN NEW.title = 'Blocked' " +
        "BEGIN SELECT RAISE(ABORT, 'blocked'); END;",
    );
    await expect(
      createJobs(db, [input({ title: "Good" }), input({ title: "Blocked" })]),
    ).rejects.toThrow();
    expect(rawCount()).toBe(2);
  });
});

describe("job repository listing and search", () => {
  it("separates active and trashed rows, sorts by updated_at desc and keeps queue-only rows visible", async () => {
    const alpha = await create({ title: "Alpha", favorite: true });
    const beta = await create({
      title: "Beta",
      status: JOB_STATUS_CLOSED,
      job_type: TYPE_VALUES[1],
    });
    const gamma = await create({ title: "Gamma" });
    await softDeleteJob(db, gamma.id);
    conn.run("UPDATE job SET queue_only = 1 WHERE id = ?", [beta.id]);
    const active = await listJobs(db);
    expect(active.total).toBe(2);
    expect(active.truncated).toBe(false);
    expect(active.items.map((job) => job.title)).toEqual(["Beta", "Alpha"]);
    expect(active.items[0].queue_only).toBe(true);
    expect(active.items[1].id).toBe(alpha.id);
    const trash = await listJobs(db, { view: "trash" });
    expect(trash.items.map((job) => job.title)).toEqual(["Gamma"]);
    expect(trash.items[0].deleted_at).toMatch(TIMESTAMP);
    expect(
      (await listJobs(db, { status: JOB_STATUS_CLOSED })).items.map((job) => job.title),
    ).toEqual(["Beta"]);
    expect((await listJobs(db, { jobType: TYPE_VALUES[1] })).items.map((job) => job.title)).toEqual(
      ["Beta"],
    );
    expect((await listJobs(db, { favoriteOnly: true })).items.map((job) => job.title)).toEqual([
      "Alpha",
    ]);
    expect(
      (
        await listJobs(db, { status: JOB_STATUS_OPEN, jobType: TYPE_VALUES[0], favoriteOnly: true })
      ).items.map((job) => job.title),
    ).toEqual(["Alpha"]);
    expect(
      (await listJobs(db, { view: "trash", status: JOB_STATUS_OPEN })).items.map(
        (job) => job.title,
      ),
    ).toEqual(["Gamma"]);
    expect((await listJobs(db, { view: "trash", favoriteOnly: true })).items).toEqual([]);
  });

  it("searches title, company, location, description, requirements and note with LIKE escaping", async () => {
    const bare = {
      company: "",
      location: "",
      salary: "",
      description: "",
      requirements: "",
      additional_info: "",
      source_url: "",
      origin_source: "",
      note: "",
    };
    await create({ ...bare, title: "100% Remote" });
    await create({ ...bare, title: "100X Remote" });
    await create({ ...bare, title: "a_b role" });
    await create({ ...bare, title: "axb role" });
    await create({ ...bare, title: "Back\\slash" });
    await create({ ...bare, title: "Company role", company: "compfinder" });
    await create({ ...bare, title: "Location role", location: "locfinder" });
    await create({ ...bare, title: "Description role", description: "descfinder" });
    await create({ ...bare, title: "Requirements role", requirements: "reqfinder" });
    await create({ ...bare, title: "Note role", note: "notefinder" });
    const titles = async (q: string) => (await listJobs(db, { q })).items.map((job) => job.title);
    expect(await titles("100%")).toEqual(["100% Remote"]);
    expect(await titles("a_b")).toEqual(["a_b role"]);
    expect(await titles("axb")).toEqual(["axb role"]);
    expect(await titles("\\")).toEqual(["Back\\slash"]);
    expect(await titles("compfinder")).toEqual(["Company role"]);
    expect(await titles("locfinder")).toEqual(["Location role"]);
    expect(await titles("descfinder")).toEqual(["Description role"]);
    expect(await titles("reqfinder")).toEqual(["Requirements role"]);
    expect(await titles("notefinder")).toEqual(["Note role"]);
    expect(await titles("remote")).toEqual(["100X Remote", "100% Remote"]);
    expect(await titles("missing-token")).toEqual([]);
  });

  it("escapes wildcard characters in LIKE patterns", () => {
    expect(escapeLike("100%_\\")).toBe("100\\%\\_\\\\");
    expect(escapeLike("plain")).toBe("plain");
  });

  it("caps the page size, reports truncation and clamps oversized limits", async () => {
    await create({ title: "One" });
    await create({ title: "Two" });
    await create({ title: "Three" });
    const page = await listJobs(db, { limit: 2 });
    expect(page.items.map((job) => job.title)).toEqual(["Three", "Two"]);
    expect(page.total).toBe(3);
    expect(page.truncated).toBe(true);
    expect(page.limit).toBe(2);
    expect((await listJobs(db, { limit: 10000 })).limit).toBe(JOB_LIST_LIMIT);
    expect((await listJobs(db, { limit: 0 })).limit).toBe(1);
    const full = await listJobs(db);
    expect(full.items).toHaveLength(3);
    expect(full.truncated).toBe(false);
  });
});

describe("job repository updates, favorites and soft delete", () => {
  it("updates editable fields while preserving created_at, keywords, note_images and analysis_cache", async () => {
    const job = await create({ title: "Old title" });
    conn.run(
      "UPDATE job SET created_at = '2020-01-01 00:00:00', updated_at = '2020-01-02 00:00:00', keywords = ?, note_images = ?, analysis_cache = ? WHERE id = ?",
      [
        JSON.stringify([{ name: "Python", category: "Lang" }]),
        JSON.stringify(["data:image/png;base64,AAA"]),
        JSON.stringify({ fingerprint: "abc" }),
        job.id,
      ],
    );
    const updated = await updateJob(db, job.id, {
      ...input(),
      title: "New title",
      description: "New JD",
      status: JOB_STATUS_CLOSED,
      job_type: TYPE_VALUES[1],
      recognition_source: JOB_RECOGNITION_SOURCES[2],
      favorite: true,
    });
    expect(updated).not.toBeNull();
    const raw = rawRow(job.id);
    expect(raw.title).toBe("New title");
    expect(raw.description).toBe("New JD");
    expect(raw.status).toBe(JOB_STATUS_CLOSED);
    expect(raw.job_type).toBe(TYPE_VALUES[1]);
    expect(raw.recognition_source).toBe(JOB_RECOGNITION_SOURCES[2]);
    expect(raw.created_at).toBe("2020-01-01 00:00:00");
    expect(raw.updated_at).toMatch(TIMESTAMP);
    expect(raw.updated_at).not.toBe("2020-01-02 00:00:00");
    expect(raw.keywords).toBe(JSON.stringify([{ name: "Python", category: "Lang" }]));
    expect(raw.note_images).toBe(JSON.stringify(["data:image/png;base64,AAA"]));
    expect(raw.analysis_cache).toBe(JSON.stringify({ fingerprint: "abc" }));
    expect(raw.favorite).toBe(1);
    expect(raw.favorited_at).toBe(raw.updated_at);
    expect(raw.favorited_at_estimated).toBe(0);
    const reread = await getJob(db, job.id);
    expect(reread?.keywords).toEqual([{ name: "Python", category: "Lang" }]);
    expect(reread?.note_images).toEqual(["data:image/png;base64,AAA"]);
    expect(reread?.favorite).toBe(true);
    expect(reread?.updated_at).toBe(raw.updated_at);
  });

  it("keeps an existing favorite timestamp when an edit leaves favorite on, and clears it when turned off", async () => {
    const job = await create({ favorite: true });
    const before = await getJob(db, job.id);
    conn.run("UPDATE job SET favorited_at = '2026-01-01 00:00:00' WHERE id = ?", [job.id]);
    await updateJob(db, job.id, { ...input(), title: "Renamed", favorite: true });
    let raw = rawRow(job.id);
    expect(raw.title).toBe("Renamed");
    expect(raw.favorited_at).toBe("2026-01-01 00:00:00");
    expect(before?.favorited_at).not.toBeNull();
    await updateJob(db, job.id, { ...input(), title: "Renamed", favorite: false });
    raw = rawRow(job.id);
    expect(raw.favorite).toBe(0);
    expect(raw.favorited_at).toBeNull();
    expect(raw.favorited_at_estimated).toBe(0);
  });

  it("returns null when updating or favoriting a missing row", async () => {
    expect(await updateJob(db, 999, input())).toBeNull();
    expect(await setJobFavorite(db, 999, true)).toBeNull();
    expect(await getJob(db, 999)).toBeNull();
  });

  it("toggles favorite state without touching updated_at", async () => {
    const job = await create();
    conn.run(
      "UPDATE job SET updated_at = '2024-02-03 04:05:06', created_at = '2024-01-01 00:00:00' WHERE id = ?",
      [job.id],
    );
    const on = await setJobFavorite(db, job.id, true);
    expect(on?.favorite).toBe(true);
    expect(on?.favorited_at).toMatch(TIMESTAMP);
    expect(on?.favorited_at_estimated).toBe(false);
    expect(on?.updated_at).toBe("2024-02-03 04:05:06");
    expect(on?.created_at).toBe("2024-01-01 00:00:00");
    const stamp = on?.favorited_at;
    const again = await setJobFavorite(db, job.id, true);
    expect(again?.favorited_at).toBe(stamp);
    expect(again?.updated_at).toBe("2024-02-03 04:05:06");
    const off = await setJobFavorite(db, job.id, false);
    expect(off?.favorite).toBe(false);
    expect(off?.favorited_at).toBeNull();
    expect(off?.updated_at).toBe("2024-02-03 04:05:06");
    const raw = rawRow(job.id);
    expect(raw.favorite).toBe(0);
    expect(raw.favorited_at).toBeNull();
  });

  it("soft deletes and restores rows with deleted_at and updated_at bookkeeping", async () => {
    const job = await create();
    conn.run("UPDATE job SET updated_at = '2020-01-01 00:00:00' WHERE id = ?", [job.id]);
    expect(await softDeleteJob(db, job.id)).toBe(true);
    expect(await softDeleteJob(db, 999)).toBe(false);
    let raw = rawRow(job.id);
    expect(raw.deleted_at).toMatch(TIMESTAMP);
    expect(raw.updated_at).toBe(raw.deleted_at);
    expect(raw.updated_at).not.toBe("2020-01-01 00:00:00");
    expect((await listJobs(db)).items).toEqual([]);
    expect((await listJobs(db, { view: "trash" })).items.map((item) => item.id)).toEqual([job.id]);
    expect(await restoreJob(db, job.id)).toBe(true);
    expect(await restoreJob(db, 999)).toBe(false);
    raw = rawRow(job.id);
    expect(raw.deleted_at).toBeNull();
    expect(raw.updated_at).toMatch(TIMESTAMP);
    expect((await listJobs(db)).items.map((item) => item.id)).toEqual([job.id]);
    expect((await listJobs(db, { view: "trash" })).items).toEqual([]);
  });

  it("survives malformed JSON columns without throwing", async () => {
    const job = await create();
    conn.run("UPDATE job SET keywords = 'not json', note_images = 'null' WHERE id = ?", [job.id]);
    const reread = await getJob(db, job.id);
    expect(reread?.keywords).toEqual([]);
    expect(reread?.note_images).toEqual([]);
    expect(reread?.analysis_cache).toBe("{}");
  });
});
