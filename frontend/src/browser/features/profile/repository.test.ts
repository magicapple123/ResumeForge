// SPDX-License-Identifier: Apache-2.0
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { initSqlEngine, SqliteConnection, type SqlParam } from "../../core/sqlite";
import type { BrowserDatabasePort, DbSession } from "../../platform/contracts";
import { deleteProfileEntry, listProfileEntries, saveProfileEntries } from "./repository";

// Matches the desktop profile_entry constraints that matter to browser writes:
// singleton sections only allow sort_order 0, and active (section_key, sort_order) is unique.
const PROFILE_ENTRY_DDL = [
  "CREATE TABLE profile_entry (",
  "  id INTEGER PRIMARY KEY AUTOINCREMENT,",
  "  entry_id VARCHAR(32) NOT NULL UNIQUE,",
  "  section_key VARCHAR(48) NOT NULL,",
  "  sort_order INTEGER NOT NULL DEFAULT 0,",
  "  \"values\" JSON NOT NULL DEFAULT '{}',",
  "  field_snapshot JSON NOT NULL DEFAULT '[]',",
  "  revision INTEGER NOT NULL DEFAULT 1,",
  "  values_schema INTEGER NOT NULL DEFAULT 1,",
  "  deleted_at DATETIME,",
  "  created_at DATETIME NOT NULL,",
  "  updated_at DATETIME,",
  "  CONSTRAINT ck_profile_entry_singleton_sort_order CHECK (section_key NOT IN ('basic_info', 'summary') OR sort_order = 0)",
  ");",
  "CREATE UNIQUE INDEX ux_profile_entry_active_section_sort ON profile_entry (section_key, sort_order) WHERE deleted_at IS NULL;",
].join("\n");

interface RawRow {
  id: number;
  entry_id: string;
  section_key: string;
  sort_order: number;
  values: string;
  field_snapshot: string;
  revision: number;
  values_schema: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string | null;
}

function createTestDatabase(connection: SqliteConnection): BrowserDatabasePort {
  let queue: Promise<unknown> = Promise.resolve();
  const exclusive = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work);
    queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };
  return {
    all: async <T = Record<string, SqlParam>>(sql: string, params: SqlParam[] = []) => {
      await queue;
      return connection.all<T>(sql, params);
    },
    get: async <T = Record<string, SqlParam>>(sql: string, params: SqlParam[] = []) => {
      await queue;
      return connection.get<T>(sql, params);
    },
    run: async (sql: string, params: SqlParam[] = []) =>
      exclusive(async () => connection.run(sql, params)),
    mutate: <T>(work: (tx: DbSession) => Promise<T> | T): Promise<T> =>
      exclusive(async () => {
        connection.exec("BEGIN IMMEDIATE;");
        try {
          const tx: DbSession = {
            all: async <R = Record<string, SqlParam>>(sql: string, params: SqlParam[] = []) =>
              connection.all<R>(sql, params),
            get: async <R = Record<string, SqlParam>>(sql: string, params: SqlParam[] = []) =>
              connection.get<R>(sql, params),
            run: async (sql: string, params: SqlParam[] = []) => connection.run(sql, params),
            exec: async (sql: string) => connection.exec(sql),
          };
          const result = await work(tx);
          connection.exec("COMMIT;");
          return result;
        } catch (error) {
          try {
            connection.exec("ROLLBACK;");
          } catch {
            /* surface the original error */
          }
          throw error;
        }
      }),
    getSaveStatus: () => ({ status: "idle" }),
    subscribeSave: () => () => undefined,
    activeDataset: () => ({
      id: "test",
      name: "Test",
      createdAt: "2026-12-28T00:00:00.000Z",
      updatedAt: "2026-12-28T00:00:00.000Z",
      source: "blank",
      isActive: true,
      byteSize: 0,
      assetCount: 0,
      schemaRevision: "0042_job_queue_only",
      browserSchemaVersion: 2,
    }),
    reload: async () => undefined,
  };
}

const TIMESTAMP = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
let connection!: SqliteConnection;
let database!: BrowserDatabasePort;

function rawRow(entryId: string): RawRow | undefined {
  return connection.get<RawRow>("SELECT * FROM profile_entry WHERE entry_id = ?", [entryId]);
}

function insertRaw(row: {
  entryId: string;
  sectionKey: string;
  sortOrder?: number;
  values?: Record<string, string>;
  revision?: number;
  deletedAt?: string | null;
  fieldSnapshot?: string;
  createdAt?: string;
  updatedAt?: string;
}): void {
  connection.run(
    'INSERT INTO profile_entry (entry_id, section_key, sort_order, "values", field_snapshot, revision, values_schema, deleted_at, created_at, updated_at) ' +
      "VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)",
    [
      row.entryId,
      row.sectionKey,
      row.sortOrder ?? 0,
      JSON.stringify(row.values ?? {}),
      row.fieldSnapshot ?? "[]",
      row.revision ?? 1,
      row.deletedAt ?? null,
      row.createdAt ?? "2026-12-28 10:00:00",
      row.updatedAt ?? "2026-12-28 10:00:00",
    ],
  );
}

describe("profile repository against SQLite", () => {
  beforeAll(async () => {
    const engine = await initSqlEngine();
    connection = new SqliteConnection(engine);
    connection.exec(PROFILE_ENTRY_DDL);
    database = createTestDatabase(connection);
  });

  beforeEach(() => {
    connection.exec(
      "DELETE FROM profile_entry; DELETE FROM sqlite_sequence WHERE name = 'profile_entry';",
    );
  });

  afterAll(() => {
    connection.close();
  });

  it("lists only active rows in section, sort_order, id order", async () => {
    insertRaw({
      entryId: "b1",
      sectionKey: "educations",
      sortOrder: 1,
      values: { "educations.school": "B" },
    });
    insertRaw({
      entryId: "a0",
      sectionKey: "educations",
      sortOrder: 0,
      values: { "educations.school": "A" },
      updatedAt: "2026-12-28 09:30:00",
    });
    insertRaw({
      entryId: "c2",
      sectionKey: "basic_info",
      sortOrder: 0,
      values: { "basic_info.name": "Ada" },
    });
    insertRaw({
      entryId: "deleted",
      sectionKey: "educations",
      sortOrder: 2,
      values: { "educations.school": "Gone" },
      deletedAt: "2026-12-28 11:00:00",
    });

    const rows = await listProfileEntries(database);
    expect(rows.map((row) => row.entryId)).toEqual(["c2", "a0", "b1"]);
    expect(rows[0]).toMatchObject({
      sectionKey: "basic_info",
      sortOrder: 0,
      revision: 1,
      updatedAt: "2026-12-28 10:00:00",
    });
    expect(rows[0].values).toEqual({ "basic_info.name": "Ada" });
    expect(rows[1].updatedAt).toBe("2026-12-28 09:30:00");
  });

  it("inserts multi entries with generated entry_id, desktop timestamps and schema markers", async () => {
    const saved = await saveProfileEntries(database, "educations", [
      {
        values: {
          "educations.school": "A",
          "educations.major": "CS",
          "custom.extra": "ignored on insert",
        },
      },
    ]);
    expect(saved).toHaveLength(1);
    const entry = saved[0];
    expect(entry.entryId).toMatch(/^[0-9a-f]{24}$/);
    expect(entry).toMatchObject({ sectionKey: "educations", sortOrder: 0, revision: 1 });
    expect(entry.updatedAt).toMatch(TIMESTAMP);
    expect(entry.values).toEqual({ "educations.school": "A", "educations.major": "CS" });

    const raw = rawRow(entry.entryId);
    expect(raw).toBeDefined();
    expect(raw?.field_snapshot).toBe("[]");
    expect(raw?.revision).toBe(1);
    expect(raw?.values_schema).toBe(1);
    expect(raw?.deleted_at).toBeNull();
    expect(raw?.sort_order).toBe(0);
    expect(raw?.created_at).toMatch(TIMESTAMP);
    expect(raw?.updated_at).toBe(raw?.created_at);
    expect(JSON.parse(raw?.values ?? "{}")).toEqual({
      "educations.school": "A",
      "educations.major": "CS",
    });
  });

  it("appends multi entries after the current highest sort_order, even after a delete", async () => {
    const first = await saveProfileEntries(database, "educations", [
      { values: { "educations.school": "A" } },
    ]);
    const second = await saveProfileEntries(database, "educations", [
      { values: { "educations.school": "B" } },
    ]);
    expect(first[0].sortOrder).toBe(0);
    expect(second[0].sortOrder).toBe(1);

    await deleteProfileEntry(database, "educations", first[0].entryId);
    const third = await saveProfileEntries(database, "educations", [
      { values: { "educations.school": "C" } },
    ]);
    expect(third[0].sortOrder).toBe(2);
    const rows = await database.all<{ sort_order: number }>(
      "SELECT sort_order FROM profile_entry WHERE section_key = 'educations' ORDER BY sort_order",
    );
    expect(rows.map((row) => Number(row.sort_order))).toEqual([1, 2]);
  });

  it("upserts the basic_info singleton, bumps revision and keeps the stored photo", async () => {
    const photo = "data:image/png;base64,iVBORw0KGgo=";
    const first = await saveProfileEntries(database, "basic_info", [
      { values: { "basic_info.name": "Ada", "basic_info.photo": photo } },
    ]);
    const created = rawRow(first[0].entryId);
    expect(first[0].sortOrder).toBe(0);
    expect(created?.created_at).toMatch(TIMESTAMP);

    const second = await saveProfileEntries(database, "basic_info", [
      { values: { "basic_info.name": "Ada Lovelace" } },
    ]);
    expect(second[0].entryId).toBe(first[0].entryId);
    expect(second[0].revision).toBe(2);
    expect(second[0].values["basic_info.name"]).toBe("Ada Lovelace");
    expect(second[0].values["basic_info.photo"]).toBe(photo);

    const countRow = await database.get<{ count: number }>(
      "SELECT COUNT(*) AS count FROM profile_entry WHERE section_key = 'basic_info'",
    );
    expect(Number(countRow?.count)).toBe(1);
    const raw = rawRow(first[0].entryId);
    expect(raw?.revision).toBe(2);
    expect(raw?.sort_order).toBe(0);
    expect(raw?.created_at).toBe(created?.created_at);
    expect(raw?.updated_at).toMatch(TIMESTAMP);

    const listed = await listProfileEntries(database);
    expect(listed[0].values["basic_info.photo"]).toBe(photo);
    expect(listed[0].updatedAt).toBe(second[0].updatedAt);
  });

  it("inserts the summary singleton at sort_order 0", async () => {
    const saved = await saveProfileEntries(database, "summary", [
      { values: { "summary.content": "Hello" } },
    ]);
    expect(saved[0].sortOrder).toBe(0);
    expect(rawRow(saved[0].entryId)?.sort_order).toBe(0);
  });

  it("updates an existing entry by entry_id, preserves imported extra keys and bumps revision", async () => {
    insertRaw({
      entryId: "keep-extra",
      sectionKey: "projects",
      sortOrder: 0,
      revision: 3,
      values: { "projects.name": "Old", "custom.note": "keep" },
      createdAt: "2020-01-01 00:00:00",
      updatedAt: "2020-01-01 00:00:00",
    });
    const saved = await saveProfileEntries(database, "projects", [
      { entryId: "keep-extra", values: { "projects.name": "New", "projects.role": "Lead" } },
    ]);
    expect(saved[0].entryId).toBe("keep-extra");
    expect(saved[0].revision).toBe(4);
    expect(saved[0].values).toEqual({
      "projects.name": "New",
      "custom.note": "keep",
      "projects.role": "Lead",
    });

    const raw = rawRow("keep-extra");
    expect(raw?.revision).toBe(4);
    expect(raw?.sort_order).toBe(0);
    expect(raw?.field_snapshot).toBe("[]");
    expect(raw?.created_at).toBe("2020-01-01 00:00:00");
    expect(raw?.updated_at).toMatch(TIMESTAMP);
    expect(raw?.updated_at).not.toBe("2020-01-01 00:00:00");
  });

  it("rolls back the whole section save when a later entry no longer exists", async () => {
    insertRaw({
      entryId: "existing-1",
      sectionKey: "awards",
      sortOrder: 0,
      values: { "awards.title": "Award" },
    });
    await expect(
      saveProfileEntries(database, "awards", [
        { entryId: null, values: { "awards.title": "New Award" } },
        { entryId: "missing-entry", values: { "awards.title": "Nope" } },
      ]),
    ).rejects.toThrow(/profile_entry_not_found/);

    const rows = await database.all<{ entry_id: string; revision: number; values: string }>(
      "SELECT entry_id, revision, \"values\" FROM profile_entry WHERE section_key = 'awards'",
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].entry_id).toBe("existing-1");
    expect(rows[0].revision).toBe(1);
    expect(JSON.parse(rows[0].values)).toEqual({ "awards.title": "Award" });
  });

  it("deletes only the targeted active entry and refuses missing or soft-deleted rows", async () => {
    insertRaw({ entryId: "keep", sectionKey: "skills", sortOrder: 0 });
    insertRaw({ entryId: "remove", sectionKey: "skills", sortOrder: 1 });
    insertRaw({
      entryId: "soft",
      sectionKey: "skills",
      sortOrder: 2,
      deletedAt: "2026-12-28 11:00:00",
    });

    await deleteProfileEntry(database, "skills", "remove");
    expect(rawRow("remove")).toBeUndefined();
    expect(rawRow("keep")).toBeDefined();
    await expect(deleteProfileEntry(database, "skills", "remove")).rejects.toThrow(
      /profile_entry_not_found/,
    );
    await expect(deleteProfileEntry(database, "skills", "soft")).rejects.toThrow(
      /profile_entry_not_found/,
    );
    expect(rawRow("soft")).toBeDefined();
    await expect(deleteProfileEntry(database, "awards", "keep")).rejects.toThrow(
      /profile_entry_not_found/,
    );
    expect(rawRow("keep")).toBeDefined();
  });

  it("rejects unknown sections and treats an empty change list as a no-op", async () => {
    await expect(saveProfileEntries(database, "custom:abc", [{ values: {} }])).rejects.toThrow(
      /profile_section_unknown/,
    );
    await expect(saveProfileEntries(database, "educations", [])).resolves.toEqual([]);
  });
});
