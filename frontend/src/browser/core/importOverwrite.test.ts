// SPDX-License-Identifier: Apache-2.0
/** Lite full-overwrite restore (S2/RF-15): only single-library packages, atomic, no recovery points. */
import "fake-indexeddb/auto";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import JSZip from "jszip";
import { JOB_INSERT_SQL, jobParams } from "../test/desktopFixture";
import {
  closeConnection,
  emptyTemplate,
  expectBrowserError,
  openWorkspace,
  testEngine,
  type Workspace,
} from "../test/env";
import { buildBrowserBackup } from "./backup/export";
import { inspectBackupBytes } from "./backup/inspect";
import { overwriteActiveFromPrepared } from "./importOverwrite";
import type { SqlEngine } from "./sqlite";

let engine: SqlEngine;
let template: Uint8Array;
const opened: Workspace[] = [];

beforeAll(async () => {
  engine = await testEngine();
  template = await emptyTemplate();
});

afterEach(() => {
  while (opened.length > 0) closeConnection(opened.pop()!);
});

async function open(factory?: IDBFactory): Promise<Workspace> {
  const ws = await openWorkspace({ engine, template, factory });
  opened.push(ws);
  return ws;
}

async function exportBytes(ws: Workspace): Promise<Uint8Array> {
  const id = ws.store.activeIdSync();
  const source = {
    datasets: [
      {
        record: (await ws.store.getRawRecord(id))!,
        assets: await ws.store.listAssets(id),
      },
    ],
    activeDatasetId: id,
    globals: await ws.store.listGlobals(),
    extras: await ws.store.listExtras(),
  };
  const built = await buildBrowserBackup(source, engine, { now: new Date("2026-12-30T00:00:00Z") });
  return built.bytes;
}

async function restoreToken(ws: Workspace) {
  return {
    generation: await ws.store.readActiveDbGeneration(),
    assetRevision: await ws.store.readActiveAssetRevision(),
  };
}

async function titles(ws: Workspace): Promise<string[]> {
  return (await ws.db.all<{ title: string }>("SELECT title FROM job ORDER BY title")).map(
    (row) => row.title,
  );
}

describe("lite overwrite restore", () => {
  it("replaces the active library atomically and leaves no recovery point or extra datasets", async () => {
    const source = await open();
    await source.db.run(JOB_INSERT_SQL, jobParams("原岗位 A", 0)); // i18n-ok: 测试夹具中文数据
    await source.db.run(JOB_INSERT_SQL, jobParams("原岗位 B", 1)); // i18n-ok: 测试夹具中文数据
    const bytes = await exportBytes(source);

    const target = await open();
    await target.db.run(JOB_INSERT_SQL, jobParams("将被覆盖", 0)); // i18n-ok: 测试夹具中文数据

    const prepared = await inspectBackupBytes(bytes, engine);
    const expected = await restoreToken(target);
    const result = await overwriteActiveFromPrepared(target.store, prepared, expected);
    expect(result.assetCount).toBe(0);
    expect(result.replacedAt).toBeTruthy();
    await target.db.reload();
    expect(await titles(target)).toEqual(["原岗位 A", "原岗位 B"]); // i18n-ok: 测试夹具中文数据
    expect((await target.store.listDatasets()).length).toBe(1);
    expect(await target.store.listRecoveryPoints()).toEqual([]);

    // Generation rotated; a stale writer from before the restore is rejected.
    const stale = expected;
    await expectBrowserError(
      overwriteActiveFromPrepared(target.store, prepared, stale),
      "storage.concurrentWrite",
    );
    expect(await titles(target)).toEqual(["原岗位 A", "原岗位 B"]); // i18n-ok: 测试夹具中文数据
  });

  it("rejects corrupted packages before touching current data", async () => {
    const source = await open();
    await source.db.run(JOB_INSERT_SQL, jobParams("备份里的数据", 0)); // i18n-ok: 测试夹具中文数据
    const bytes = await exportBytes(source);

    const target = await open();
    await target.db.run(JOB_INSERT_SQL, jobParams("当前数据", 0)); // i18n-ok: 测试夹具中文数据

    const broken = bytes.slice();
    broken[Math.floor(broken.length / 2)] ^= 0xff;
    await expect(inspectBackupBytes(broken, engine)).rejects.toBeTruthy();
    expect(await titles(target)).toEqual(["当前数据"]); // i18n-ok: 测试夹具中文数据
  });

  it("rejects multi-dataset collection packages for lite overwrite", async () => {
    const target = await open();
    const fakePrepared = {
      shape: "collection",
      formatVersion: 7,
      sourceAppVersion: "2.6.6",
      activeSourceId: "a",
      datasets: [],
      globals: new Map(),
      globalExtras: [],
      extras: [],
      globalSummary: { llmProfiles: 0, servicesSections: 0, fonts: 0, files: [] },
      originalManifest: {},
      manifestExtras: {},
      credentialStripping: {
        apiKeyIncludedInSource: false,
        databaseSecretsStripped: 0,
        globalSecretsStripped: 0,
        mailCredentialsRemoved: 0,
        mailAccountsMarkedReauth: 0,
        apiKeysStripped: true,
      },
      warnings: [],
    } as unknown as Parameters<typeof overwriteActiveFromPrepared>[1];
    await expectBrowserError(
      overwriteActiveFromPrepared(target.store, fakePrepared, {
        generation: null,
        assetRevision: null,
      }),
      "backup.importFailed",
    );
  });

  it("export archive contains a single dataset manifest and no credentials marker", async () => {
    const source = await open();
    await source.db.run(JOB_INSERT_SQL, jobParams("导出岗位", 0)); // i18n-ok: 测试夹具中文数据
    const bytes = await exportBytes(source);
    const zip = await JSZip.loadAsync(bytes);
    const manifest = JSON.parse(await zip.file("manifest.json")!.async("string")) as Record<
      string,
      unknown
    >;
    expect(manifest.api_key_included).toBe(false);
    expect(manifest.type).toBe("dataset");
    expect(await zip.file("datasets/main.db")).toBeNull();
  });
});
