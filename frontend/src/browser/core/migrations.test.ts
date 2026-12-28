// SPDX-License-Identifier: Apache-2.0
import "fake-indexeddb/auto";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { DESKTOP_CONTRACT } from "./contract";
import { extraKey, PREF_ACTIVE_DATASET } from "./datasetStore";
import { BrowserError } from "./errors";
import { sha256Hex, utf8Bytes } from "./hash";
import { idbGetAll, openBrowserIdb } from "./idb";
import { migrateDatasetRecord, recordDataVersion } from "./migrations";
import {
  BROWSER_DATA_VERSION,
  type ArchiveExtraRecord,
  type AssetRecord,
  type DatasetRecord,
} from "./model";
import type { SqlEngine } from "./sqlite";
import { DatasetStore } from "./datasetStore";
import {
  buildBasicDataset,
  countContractTables,
  FIXTURE_SECRETS,
  insertAppSetting,
  insertJob,
  insertLlmConfigRecord,
  queryAll,
  withTemplateDb,
} from "../test/desktopFixture";
import { emptyTemplate, expectBrowserError, newIdbFactory, testEngine } from "../test/env";

const LEGACY_ID = "legacy-v1-workspace";
const FIXED_NOW = new Date("2026-12-28T12:00:00.000Z");
const FIXED_ISO = FIXED_NOW.toISOString();

let engine: SqlEngine;
let template: Uint8Array;
const connections: IDBDatabase[] = [];

beforeAll(async () => {
  engine = await testEngine();
  template = await emptyTemplate();
});

afterEach(() => {
  while (connections.length > 0) connections.pop()!.close();
});

interface LegacyInput {
  id?: string;
  name?: string;
  dbBytes: Uint8Array;
  browserSchemaVersion?: number;
}

/** Build a v1-shaped record: missing derived metadata and no updatedAt. */
function legacyRecord(input: LegacyInput): DatasetRecord {
  const record: Record<string, unknown> = {
    id: input.id ?? LEGACY_ID,
    name: input.name ?? "Legacy workspace",
    dbBytes: input.dbBytes.slice().buffer,
    byteSize: input.dbBytes.byteLength,
    assetCount: 0,
  };
  if (input.browserSchemaVersion !== undefined)
    record.browserSchemaVersion = input.browserSchemaVersion;
  return record as unknown as DatasetRecord;
}

async function openRawStore(
  factory = newIdbFactory(),
): Promise<{ factory: IDBFactory; idb: IDBDatabase; store: DatasetStore }> {
  const idb = await openBrowserIdb(factory);
  connections.push(idb);
  return { factory, idb, store: new DatasetStore(idb, engine, template, () => FIXED_NOW) };
}

async function legacyAsset(datasetId: string): Promise<AssetRecord> {
  const bytes = utf8Bytes("legacy attachment bytes");
  return {
    key: `${datasetId}\u0000user_files\u0000legacy-file.txt`,
    datasetId,
    category: "user_files",
    name: "legacy-file.txt",
    bytes: bytes.slice().buffer,
    size: bytes.byteLength,
    sha256: await sha256Hex(bytes),
  };
}

async function legacyExtra(datasetId: string): Promise<ArchiveExtraRecord> {
  const bytes = utf8Bytes("legacy preserved member");
  return {
    key: extraKey(datasetId, "custom/legacy-note.txt"),
    scope: datasetId,
    path: "custom/legacy-note.txt",
    bytes: bytes.slice().buffer,
    size: bytes.byteLength,
    sha256: await sha256Hex(bytes),
  };
}

function buildLegacyDb(jobTitle = "Legacy job", withSecrets = false): Uint8Array {
  return withTemplateDb(engine, template, (conn) => {
    insertJob(conn, jobTitle, 0);
    insertAppSetting(conn, "theme", "dark");
    if (withSecrets) {
      insertAppSetting(
        conn,
        "llm_config",
        JSON.stringify({ model: "demo-model", api_key: FIXTURE_SECRETS.settingLlmKey }),
      );
      insertLlmConfigRecord(conn, FIXTURE_SECRETS.recordKey);
    }
  });
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  return (
    left.byteLength === right.byteLength && left.every((value, index) => value === right[index])
  );
}

function containsText(bytes: Uint8Array, needle: string): boolean {
  return new TextDecoder("latin1").decode(bytes).includes(needle);
}

describe("legacy dataset migration", () => {
  it("migrates v1 to v2, sanitizes secrets, and writes a data-migration recovery point", async () => {
    const { factory, store } = await openRawStore();
    const dbBytes = buildLegacyDb("Legacy job", true);
    const legacy = legacyRecord({ dbBytes, browserSchemaVersion: 1 });
    const asset = await legacyAsset(LEGACY_ID);
    const extra = await legacyExtra(LEGACY_ID);
    await store.rawPut("datasets", legacy);
    await store.rawPut("assets", asset);
    await store.rawPut("extras", extra);
    const countsBefore = countContractTables(engine, dbBytes);

    await store.init();

    expect(store.activeIdSync()).toBe(LEGACY_ID);
    const migrated = await store.getRawRecord(LEGACY_ID);
    expect(migrated).toMatchObject({
      id: LEGACY_ID,
      name: "Legacy workspace",
      source: "desktop",
      schemaRevision: DESKTOP_CONTRACT.schemaRevision,
      schemaEpoch: DESKTOP_CONTRACT.schemaEpoch,
      backupFormat: 1,
      browserSchemaVersion: BROWSER_DATA_VERSION,
      assetCount: 1,
      createdAt: FIXED_ISO,
      updatedAt: FIXED_ISO,
    });
    expect(migrated?.byteSize).toBe(migrated?.dbBytes.byteLength);
    const migratedBytes = new Uint8Array(migrated!.dbBytes);
    expect(queryAll<{ title: string }>(engine, migratedBytes, "SELECT title FROM job")).toEqual([
      { title: "Legacy job" },
    ]);
    expect(
      queryAll<{ api_key: string }>(engine, migratedBytes, "SELECT api_key FROM llm_config_record"),
    ).toEqual([{ api_key: "" }]);
    const llmSetting = queryAll<{ value: string }>(
      engine,
      migratedBytes,
      "SELECT value FROM app_setting WHERE key = 'llm_config'",
    );
    expect(JSON.parse(llmSetting[0].value)).toMatchObject({ model: "demo-model", api_key: "" });
    expect(
      queryAll<{ value: string }>(
        engine,
        migratedBytes,
        "SELECT value FROM app_setting WHERE key = 'theme'",
      ),
    ).toEqual([{ value: "dark" }]);
    expect(containsText(migratedBytes, FIXTURE_SECRETS.recordKey)).toBe(false);
    expect(containsText(migratedBytes, FIXTURE_SECRETS.settingLlmKey)).toBe(false);
    expect(countContractTables(engine, migratedBytes)).toEqual(countsBefore);

    const points = await store.listRecoveryPoints();
    expect(points).toHaveLength(1);
    expect(points[0]).toMatchObject({
      reason: "data-migration",
      kind: "snapshot",
      datasetId: LEGACY_ID,
      datasetName: "Legacy workspace",
      label: "Legacy workspace",
      createdAt: FIXED_ISO,
    });
    expect(points[0].snapshot?.dataset.browserSchemaVersion).toBe(1);
    expect(sameBytes(new Uint8Array(points[0].snapshot!.dataset.dbBytes), dbBytes)).toBe(true);
    expect(points[0].snapshot?.assets).toHaveLength(1);
    expect(points[0].snapshot?.extras).toHaveLength(1);

    // A second open must not migrate again or add another recovery point.
    store.idb.close();
    const second = await openRawStore(factory);
    await second.store.init();
    expect((await second.store.getRawRecord(LEGACY_ID))?.updatedAt).toBe(FIXED_ISO);
    expect(await second.store.listRecoveryPoints()).toHaveLength(1);
    expect(await second.store.getPref(PREF_ACTIVE_DATASET, "")).toBe(LEGACY_ID);
  });

  it("treats a record with no browserSchemaVersion as v1 and migrates it", async () => {
    const { store } = await openRawStore();
    const dbBytes = buildLegacyDb("Untagged legacy job");
    await store.rawPut(
      "datasets",
      legacyRecord({ id: "legacy-untagged", name: "Untagged legacy", dbBytes }),
    );
    await store.init();
    const migrated = await store.getRawRecord("legacy-untagged");
    expect(migrated?.browserSchemaVersion).toBe(BROWSER_DATA_VERSION);
    expect(await store.listRecoveryPoints()).toHaveLength(1);
    expect(await store.getPref(PREF_ACTIVE_DATASET, "")).toBe("legacy-untagged");
  });

  it("keeps the original corrupt record, retains a recovery point and restores it as a new dataset", async () => {
    const { store } = await openRawStore();
    const corruptBytes = utf8Bytes("definitely not a sqlite database");
    const legacy = legacyRecord({
      id: "legacy-corrupt",
      name: "Corrupt workspace",
      dbBytes: corruptBytes,
      browserSchemaVersion: 1,
    });
    const asset = await legacyAsset("legacy-corrupt");
    await store.rawPut("datasets", legacy);
    await store.rawPut("assets", asset);

    await expectBrowserError(store.init(), "storage.migrationFailed");

    const raw = await store.getRawRecord("legacy-corrupt");
    expect(raw).toBeDefined();
    expect(raw?.browserSchemaVersion).toBe(1);
    expect(raw?.name).toBe("Corrupt workspace");
    expect(sameBytes(new Uint8Array(raw!.dbBytes), corruptBytes)).toBe(true);
    expect(await idbGetAll(store.idb, "datasets")).toHaveLength(1);
    const points = await store.listRecoveryPoints();
    expect(points).toHaveLength(1);
    expect(points[0]).toMatchObject({
      reason: "data-migration",
      datasetId: "legacy-corrupt",
      datasetName: "Corrupt workspace",
    });
    expect(points[0].snapshot?.dataset.browserSchemaVersion).toBe(1);
    expect(sameBytes(new Uint8Array(points[0].snapshot!.dataset.dbBytes), corruptBytes)).toBe(true);

    const restored = await store.restoreRecoveryPoint(points[0].id);
    expect(restored.id).not.toBe("legacy-corrupt");
    expect(restored.name).toBe("Corrupt workspace (restored 2026-12-28)");
    expect(restored.source).toBe("imported");
    const restoredRaw = await store.getRawRecord(restored.id);
    expect(restoredRaw?.sourceInfo).toMatchObject({
      sourceId: "legacy-corrupt",
      sourceFileName: "recovery-snapshot",
      importedAt: FIXED_ISO,
    });
    expect(sameBytes(new Uint8Array(restoredRaw!.dbBytes), corruptBytes)).toBe(true);
    expect((await store.getRawRecord("legacy-corrupt"))?.browserSchemaVersion).toBe(1);
    expect(await store.listAssets(restored.id)).toHaveLength(1);
    expect((await store.listAssets(restored.id))[0]).toMatchObject({
      datasetId: restored.id,
      name: "legacy-file.txt",
    });
    expect(await idbGetAll(store.idb, "datasets")).toHaveLength(2);
  });

  it("refuses a future data version without touching records or writing a recovery point", async () => {
    const { store } = await openRawStore();
    const dbBytes = buildLegacyDb("Future dataset job");
    const future = legacyRecord({
      id: "legacy-future",
      name: "Future workspace",
      dbBytes,
      browserSchemaVersion: 9,
    });
    await store.rawPut("datasets", future);

    await expectBrowserError(store.init(), "storage.futureVersion");

    const raw = await store.getRawRecord("legacy-future");
    expect(raw?.browserSchemaVersion).toBe(9);
    expect(raw?.name).toBe("Future workspace");
    expect(sameBytes(new Uint8Array(raw!.dbBytes), dbBytes)).toBe(true);
    expect(await store.listRecoveryPoints()).toHaveLength(0);
    expect(await idbGetAll(store.idb, "datasets")).toHaveLength(1);
    await expectBrowserError(store.init(), "storage.futureVersion");
    const rawAfterRetry = await store.getRawRecord("legacy-future");
    expect(sameBytes(new Uint8Array(rawAfterRetry!.dbBytes), dbBytes)).toBe(true);
    expect(rawAfterRetry?.browserSchemaVersion).toBe(9);
  });

  it("restores a v1 data-migration snapshot as a new readable dataset and deduplicates names", async () => {
    const { store } = await openRawStore();
    const dbBytes = buildLegacyDb("Recoverable job");
    const legacy = legacyRecord({
      id: LEGACY_ID,
      name: "Healthy legacy",
      dbBytes,
      browserSchemaVersion: 1,
    });
    const asset = await legacyAsset(LEGACY_ID);
    const extra = await legacyExtra(LEGACY_ID);
    await store.rawPut("datasets", legacy);
    await store.rawPut("assets", asset);
    await store.rawPut("extras", extra);
    await store.init();
    const point = (await store.listRecoveryPoints())[0];
    const migrated = await store.getRawRecord(LEGACY_ID);

    const first = await store.restoreRecoveryPoint(point.id);
    expect(first.id).not.toBe(LEGACY_ID);
    expect(first.name).toBe("Healthy legacy (restored 2026-12-28)");
    expect(first.source).toBe("imported");
    expect(first.isActive).toBe(false);
    const firstRaw = await store.getRawRecord(first.id);
    expect(sameBytes(new Uint8Array(firstRaw!.dbBytes), dbBytes)).toBe(true);
    const restoredRows = queryAll<{ title: string }>(
      engine,
      new Uint8Array(firstRaw!.dbBytes),
      "SELECT title FROM job",
    );
    expect(restoredRows).toEqual([{ title: "Recoverable job" }]);
    const restoredAssets = await store.listAssets(first.id);
    expect(restoredAssets).toHaveLength(1);
    expect(restoredAssets[0]).toMatchObject({
      datasetId: first.id,
      category: "user_files",
      name: "legacy-file.txt",
    });
    expect(restoredAssets[0].key).toContain(first.id);
    const restoredExtras = (await store.listExtras()).filter((item) => item.scope === first.id);
    expect(restoredExtras).toHaveLength(1);
    expect(restoredExtras[0]).toMatchObject({ path: "custom/legacy-note.txt", scope: first.id });
    expect(restoredExtras[0].key).toContain(first.id);
    expect((await store.getRawRecord(LEGACY_ID))?.browserSchemaVersion).toBe(BROWSER_DATA_VERSION);
    expect(
      sameBytes(
        new Uint8Array((await store.getRawRecord(LEGACY_ID))!.dbBytes),
        new Uint8Array(migrated!.dbBytes),
      ),
    ).toBe(true);

    const second = await store.restoreRecoveryPoint(point.id, "Custom restore name");
    expect(second.name).toBe("Custom restore name");
    const third = await store.restoreRecoveryPoint(point.id, "Custom restore name");
    expect(third.name).toBe("Custom restore name (2)");
    expect((await store.listDatasets()).map((item) => item.id)).toEqual(
      expect.arrayContaining([LEGACY_ID, first.id, second.id, third.id]),
    );
  });

  it("restored records from a healthy migration produce a readable database and can be reopened", async () => {
    const { factory, store } = await openRawStore();
    const dbBytes = buildLegacyDb("Reopenable job");
    await store.rawPut(
      "datasets",
      legacyRecord({ id: LEGACY_ID, name: "Healthy legacy", dbBytes, browserSchemaVersion: 1 }),
    );
    await store.init();
    const point = (await store.listRecoveryPoints())[0];
    const restored = await store.restoreRecoveryPoint(point.id);
    store.idb.close();
    const { store: second } = await openRawStore(factory);
    await second.init();
    expect(second.activeIdSync()).toBe(LEGACY_ID);
    const secondRaw = await second.getRawRecord(restored.id);
    expect(secondRaw?.browserSchemaVersion).toBe(BROWSER_DATA_VERSION);
    const rows = queryAll<{ title: string }>(
      engine,
      new Uint8Array(secondRaw!.dbBytes),
      "SELECT title FROM job",
    );
    expect(rows).toEqual([{ title: "Reopenable job" }]);
    expect(await second.listRecoveryPoints()).toHaveLength(2);
  });
});

describe("migration helpers", () => {
  it("normalizes missing or non-integer data versions to v1", () => {
    expect(recordDataVersion({})).toBe(1);
    expect(recordDataVersion({ browserSchemaVersion: 2 })).toBe(2);
    expect(recordDataVersion({ browserSchemaVersion: 1.5 })).toBe(1);
    expect(recordDataVersion({ browserSchemaVersion: "2" as unknown as number })).toBe(1);
  });

  it("returns current records unchanged and rejects future or unknown versions", async () => {
    const current = {
      id: "cur",
      name: "Current",
      browserSchemaVersion: 2,
      dbBytes: new ArrayBuffer(0),
    } as unknown as DatasetRecord;
    expect(await migrateDatasetRecord(current, engine, 0)).toBe(current);
    const future = { ...current, browserSchemaVersion: 3 } as DatasetRecord;
    const futureError = await expectBrowserError(
      migrateDatasetRecord(future, engine, 0),
      "storage.futureVersion",
    );
    expect(futureError).toBeInstanceOf(BrowserError);
    const zero = { ...current, browserSchemaVersion: 0 } as DatasetRecord;
    await expectBrowserError(migrateDatasetRecord(zero, engine, 0), "storage.migrationFailed");
    const validBytes = (await buildBasicDataset(engine, template, { jobCount: 1 })).dbBytes;
    const v1 = legacyRecord({
      id: "fresh",
      name: "Fresh",
      dbBytes: validBytes,
      browserSchemaVersion: 1,
    });
    const migrated = await migrateDatasetRecord(v1, engine, 3, FIXED_NOW);
    expect(migrated).toMatchObject({
      id: "fresh",
      browserSchemaVersion: 2,
      assetCount: 3,
      updatedAt: FIXED_ISO,
    });
  });
});

// Guard against accidental silent pass when schema constants move.
describe("schema expectations", () => {
  it("matches the frozen desktop schema contract", () => {
    expect(DESKTOP_CONTRACT.schemaEpoch).toBe(2);
    expect(BROWSER_DATA_VERSION).toBe(2);
  });
});
