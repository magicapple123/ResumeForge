import { describe, expect, it } from "vitest";
import { BrowserError } from "../../core/errors";
import type { SqlParam } from "../../core/sqlite";
import type { BrowserPlatform, DbSession } from "../../platform/contracts";
import { MaterialFileError } from "./errors";
import { MATERIAL_SOURCES_JSON, USER_FILES_CATEGORY } from "./naming";
import {
  deleteMaterialRecord,
  loadMaterials,
  readMaterialBytes,
  removeMaterialAsset,
  uploadMaterialFile,
} from "./repository";

const SHA = "a".repeat(64);
const NOW = () => new Date("2026-12-28T13:42:30Z");

interface Config {
  getAll?: (sql: string, params: SqlParam[]) => unknown[];
  getOne?: (sql: string, params: SqlParam[]) => unknown;
  insertError?: unknown;
  putError?: unknown;
  deleteError?: unknown;
  filesList?: { category: string; name: string; size: number; sha256: string }[];
  readBytes?: Uint8Array | null;
}

function makePlatform(config: Config = {}) {
  const log = {
    all: [] as { sql: string; params: SqlParam[] }[],
    get: [] as { sql: string; params: SqlParam[] }[],
    put: [] as { datasetId: string; category: string; name: string; size: number }[],
    del: [] as { datasetId: string; category: string; name: string }[],
    run: [] as { sql: string; params: SqlParam[] }[],
    mutate: 0,
  };
  const tx: DbSession = {
    all: async () => [],
    get: async <T>(sql: string, params: SqlParam[] = []) =>
      config.getOne?.(sql, params) as T | undefined,
    run: async (sql: string, params: SqlParam[] = []) => {
      log.run.push({ sql, params });
      return { changes: 1, lastInsertRowid: 77 };
    },
    exec: async () => undefined,
  };
  const platform = {
    datasets: { activeId: () => "ds-1" },
    files: {
      sha256: async () => SHA,
      put: async (datasetId: string, category: string, name: string, bytes: Uint8Array) => {
        if (config.putError) throw config.putError;
        log.put.push({ datasetId, category, name, size: bytes.byteLength });
        return { name, size: bytes.byteLength, sha256: SHA };
      },
      read: async () => config.readBytes ?? null,
      list: async () => config.filesList ?? [],
      delete: async (datasetId: string, category: string, name: string) => {
        log.del.push({ datasetId, category, name });
        if (config.deleteError) throw config.deleteError;
      },
    },
    db: {
      all: async (sql: string, params: SqlParam[] = []) => {
        log.all.push({ sql, params });
        return config.getAll?.(sql, params) ?? [];
      },
      get: async (sql: string, params: SqlParam[] = []) => {
        log.get.push({ sql, params });
        return config.getOne?.(sql, params);
      },
      mutate: async <T>(work: (session: DbSession) => Promise<T> | T): Promise<T> => {
        log.mutate += 1;
        const result = await work(tx);
        if (config.insertError !== undefined) throw config.insertError;
        return result;
      },
    },
  } as unknown as BrowserPlatform;
  return { platform, log };
}

const existingRow = {
  id: 9,
  sha256: SHA,
  disk_name: "existing-disk.pdf",
  original_name: "已存在.pdf",
  mime: "application/pdf",
  size: 5,
  source_type: "photo",
  source_ref: "profile:photo",
  sources_json: "[]",
  created_at: "2026-12-01 08:00:00",
};

describe("loadMaterials / read / remove", () => {
  it("maps rows and reports only unreferenced user_files assets as pending cleanup", async () => {
    const { platform, log } = makePlatform({
      getAll: () => [
        {
          id: 2,
          sha256: SHA,
          disk_name: "disk-2",
          original_name: "b.pdf",
          mime: "application/pdf",
          size: 10,
          source_type: "photo",
          source_ref: "profile:photo",
          sources_json: "[]",
          created_at: "2026-12-28 12:00:00",
        },
      ],
      filesList: [
        { category: "user_files", name: "disk-2", size: 10, sha256: SHA },
        { category: "user_files", name: "orphan.bin", size: 3, sha256: "b".repeat(64) },
        { category: "referral_images", name: "x.png", size: 1, sha256: "c".repeat(64) },
      ],
    });
    const result = await loadMaterials(platform, "ds-1");
    expect(result.records).toEqual([
      {
        id: 2,
        sha256: SHA,
        diskName: "disk-2",
        originalName: "b.pdf",
        mime: "application/pdf",
        size: 10,
        sourceType: "photo",
        sourceRef: "profile:photo",
        sourcesJson: "[]",
        createdAt: "2026-12-28 12:00:00",
      },
    ]);
    expect(result.orphans).toEqual([{ name: "orphan.bin", size: 3, sha256: "b".repeat(64) }]);
    expect(log.all[0].sql).toContain("FROM user_file ORDER BY created_at DESC, id DESC");
  });

  it("delegates byte reads and asset removal to platform.files", async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const { platform, log } = makePlatform({ readBytes: bytes });
    expect(await readMaterialBytes(platform, "ds-1", "disk.pdf")).toEqual(bytes);
    await removeMaterialAsset(platform, "ds-1", "disk.pdf");
    expect(log.del).toEqual([
      { datasetId: "ds-1", category: USER_FILES_CATEGORY, name: "disk.pdf" },
    ]);
  });

  it("returns null when stored bytes are missing", async () => {
    const { platform } = makePlatform({ readBytes: null });
    expect(await readMaterialBytes(platform, "ds-1", "missing.pdf")).toBeNull();
  });
});

describe("uploadMaterialFile", () => {
  it("writes bytes first, then inserts a desktop-shaped user_file row with UTC timestamp", async () => {
    const { platform, log } = makePlatform();
    const bytes = new TextEncoder().encode("hello");
    const outcome = await uploadMaterialFile(
      platform,
      { name: "C:\\docs\\简历 2026?.pdf", mime: " application/pdf ", bytes },
      NOW,
    );
    expect(outcome).toEqual({
      status: "uploaded",
      record: {
        id: 77,
        sha256: SHA,
        diskName: "aaaaaaaaaaaaaaaa-简历_2026_.pdf",
        originalName: "简历_2026_.pdf",
        mime: "application/pdf",
        size: 5,
        sourceType: "material",
        sourceRef: "material:attachment",
        sourcesJson: MATERIAL_SOURCES_JSON,
        createdAt: "2026-12-28 13:42:30",
      },
    });
    expect(log.put).toEqual([
      {
        datasetId: "ds-1",
        category: USER_FILES_CATEGORY,
        name: "aaaaaaaaaaaaaaaa-简历_2026_.pdf",
        size: 5,
      },
    ]);
    expect(log.get[0].sql).toContain("WHERE sha256 = ?");
    expect(log.get[0].params).toEqual([SHA]);
    expect(log.mutate).toBe(1);
    expect(log.run).toHaveLength(1);
    expect(log.run[0].sql).toContain("INSERT INTO user_file");
    expect(log.run[0].params).toEqual([
      SHA,
      "aaaaaaaaaaaaaaaa-简历_2026_.pdf",
      "简历_2026_.pdf",
      "application/pdf",
      5,
      "material",
      "material:attachment",
      MATERIAL_SOURCES_JSON,
      "2026-12-28 13:42:30",
    ]);
  });

  it("reuses the existing row and writes nothing when sha256 already exists", async () => {
    const { platform, log } = makePlatform({
      getOne: (sql) => (sql.includes("WHERE sha256 = ?") ? existingRow : undefined),
    });
    const outcome = await uploadMaterialFile(
      platform,
      { name: "copy.pdf", mime: "application/pdf", bytes: new TextEncoder().encode("hello") },
      NOW,
    );
    expect(outcome).toEqual({
      status: "duplicate",
      record: {
        id: 9,
        sha256: SHA,
        diskName: "existing-disk.pdf",
        originalName: "已存在.pdf",
        mime: "application/pdf",
        size: 5,
        sourceType: "photo",
        sourceRef: "profile:photo",
        sourcesJson: "[]",
        createdAt: "2026-12-01 08:00:00",
      },
    });
    expect(log.put).toHaveLength(0);
    expect(log.mutate).toBe(0);
    expect(log.del).toHaveLength(0);
  });

  it("cleans up the just-written asset when a concurrent insert wins the sha race", async () => {
    let shaLookups = 0;
    const { platform, log } = makePlatform({
      getOne: (sql) => {
        if (sql.includes("WHERE sha256 = ?")) {
          shaLookups += 1;
          return shaLookups === 1 ? undefined : existingRow;
        }
        return undefined;
      },
    });
    const outcome = await uploadMaterialFile(
      platform,
      { name: "副本.pdf", mime: "application/pdf", bytes: new TextEncoder().encode("hello") },
      NOW,
    );
    expect(outcome.status).toBe("duplicate");
    expect(log.put).toHaveLength(1);
    expect(log.del).toEqual([
      { datasetId: "ds-1", category: USER_FILES_CATEGORY, name: "aaaaaaaaaaaaaaaa-副本.pdf" },
    ]);
  });

  it("removes the written asset and surfaces a storage error when the DB insert fails", async () => {
    const { platform, log } = makePlatform({
      insertError: new Error("boom"),
      deleteError: new Error("disk gone"),
    });
    const promise = uploadMaterialFile(
      platform,
      { name: "a.pdf", mime: "", bytes: new TextEncoder().encode("hello") },
      NOW,
    );
    await expect(promise).rejects.toMatchObject({ code: "storage.writeFailed" });
    expect(log.put).toHaveLength(1);
    expect(log.del).toEqual([
      { datasetId: "ds-1", category: USER_FILES_CATEGORY, name: "aaaaaaaaaaaaaaaa-a.pdf" },
    ]);
  });

  it("preserves a typed BrowserError from the DB layer after attempting cleanup", async () => {
    const failure = new BrowserError("storage.writeFailed");
    const { platform, log } = makePlatform({ insertError: failure });
    await expect(
      uploadMaterialFile(
        platform,
        { name: "a.pdf", mime: "", bytes: new TextEncoder().encode("hello") },
        NOW,
      ),
    ).rejects.toBe(failure);
    expect(log.del).toHaveLength(1);
  });

  it("rejects empty content before hashing or writing", async () => {
    const { platform, log } = makePlatform();
    const promise = uploadMaterialFile(
      platform,
      { name: "empty.txt", mime: "text/plain", bytes: new Uint8Array() },
      NOW,
    );
    await expect(promise).rejects.toBeInstanceOf(MaterialFileError);
    await expect(promise).rejects.toMatchObject({ code: "empty" });
    expect(log.put).toHaveLength(0);
    expect(log.mutate).toBe(0);
  });
});

describe("deleteMaterialRecord", () => {
  it("deletes only the row and reports how many rows still reference the same disk_name", async () => {
    const { platform, log } = makePlatform({
      getOne: (sql) =>
        sql.includes("COUNT(*)") ? { count: 1 } : { id: 5, disk_name: "shared.pdf" },
    });
    const outcome = await deleteMaterialRecord(platform, 5);
    expect(outcome).toEqual({ removed: true, diskName: "shared.pdf", referencesRemaining: 1 });
    expect(log.mutate).toBe(1);
    expect(log.run).toEqual([{ sql: "DELETE FROM user_file WHERE id = ?", params: [5] }]);
    expect(log.del).toHaveLength(0);
  });

  it("is a no-op when the row is already gone", async () => {
    const { platform, log } = makePlatform({ getOne: () => undefined });
    expect(await deleteMaterialRecord(platform, 5)).toEqual({
      removed: false,
      diskName: "",
      referencesRemaining: 0,
    });
    expect(log.run).toHaveLength(0);
  });
});
