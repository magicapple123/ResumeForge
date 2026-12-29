// SPDX-License-Identifier: Apache-2.0
import "fake-indexeddb/auto";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { DESKTOP_CONTRACT } from "./contract";
import { extraKey } from "./datasetStore";
import { sha256Hex, utf8Bytes } from "./hash";
import {
  buildBasicDataset,
  JOB_INSERT_SQL,
  jobParams,
  queryAll,
  type BasicDataset,
} from "../test/desktopFixture";
import { buildCollectionPackage, buildSinglePackage } from "../test/backupPackages";
import {
  closeConnection,
  emptyTemplate,
  expectBrowserError,
  importBytes,
  openWorkspace,
  snapshotStore,
  testEngine,
  type Workspace,
} from "../test/env";
import type { ArchiveExtraRecord, AssetRecord } from "./model";
import type { SqlEngine } from "./sqlite";

let engine: SqlEngine;
let template: Uint8Array;
let root: BasicDataset;
let second: BasicDataset;
let replacementPackage: Uint8Array;
const opened: Workspace[] = [];
const REPLACE_NOW = new Date("2026-12-28T12:00:00.000Z");

beforeAll(async () => {
  engine = await testEngine();
  template = await emptyTemplate();
  root = await buildBasicDataset(engine, template, {
    jobCount: 2,
    assetNames: ["replacement.txt"],
  });
  second = await buildBasicDataset(engine, template, { jobCount: 1 });
  replacementPackage = await buildSinglePackage({
    dbBytes: root.dbBytes,
    tables: root.tables,
    assets: root.assets,
    format: 7,
    globals: {
      "global_llm.json": utf8Bytes(
        JSON.stringify({ format: 1, profiles: [{ name: "Demo", api_key: "" }] }),
      ),
    },
    extras: { "custom/replacement-extra.txt": "new extra\n" },
  });
});

afterEach(() => {
  while (opened.length > 0) closeConnection(opened.pop()!);
});

async function open(): Promise<Workspace> {
  const workspace = await openWorkspace({ engine, template });
  opened.push(workspace);
  return workspace;
}

function jobTitles(bytes: Uint8Array): string[] {
  return queryAll<{ title: string }>(engine, bytes, "SELECT title FROM job ORDER BY title").map(
    (row) => row.title,
  );
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  return (
    left.byteLength === right.byteLength && left.every((value, index) => value === right[index])
  );
}

async function makeRawAsset(datasetId: string, name: string, text: string): Promise<AssetRecord> {
  const bytes = utf8Bytes(text);
  return {
    key: `${datasetId}\u0000user_files\u0000${name}`,
    datasetId,
    category: "user_files",
    name,
    bytes: bytes.slice().buffer,
    size: bytes.byteLength,
    sha256: await sha256Hex(bytes),
  };
}

async function makeRawExtra(
  scope: string,
  path: string,
  text: string,
): Promise<ArchiveExtraRecord> {
  const bytes = utf8Bytes(text);
  return {
    key: extraKey(scope, path),
    scope,
    path,
    bytes: bytes.slice().buffer,
    size: bytes.byteLength,
    sha256: await sha256Hex(bytes),
  };
}

describe("import replace mode", () => {
  it("replaces only the target dataset, snapshots the previous state and restores it as a new dataset", async () => {
    const workspace = await open();
    await workspace.db.run(JOB_INSERT_SQL, jobParams("Old job", 0));
    const oldAsset = await makeRawAsset("main", "old-file.txt", "old attachment");
    const oldExtra = await makeRawExtra("main", "custom/old-extra.txt", "old extra");
    await workspace.store.rawPut("assets", oldAsset);
    await workspace.store.rawPut("extras", oldExtra);
    const other = await workspace.store.createDataset("Other workspace");
    const beforeMain = (await workspace.store.getRawRecord("main"))!;
    const beforeOther = (await workspace.store.getRawRecord(other.id))!;
    const oldGlobalCount = (await workspace.store.listGlobals()).length;

    const { result } = await importBytes(
      workspace,
      replacementPackage,
      { mode: "replace", replaceDatasetId: "main" },
      REPLACE_NOW,
    );
    expect(result.mode).toBe("replace");
    expect(result.replacedDatasetId).toBe("main");
    expect(result.recoveryPointId).toBeTruthy();
    expect(result.imported).toHaveLength(1);
    expect(result.imported[0]).toMatchObject({
      id: "main",
      sourceId: "__root__",
      rowCount: 4,
      assetCount: 1,
    });

    const datasets = await workspace.store.listDatasets();
    expect(datasets).toHaveLength(2);
    const mainSummary = datasets.find((item) => item.id === "main")!;
    expect(mainSummary).toMatchObject({
      name: beforeMain.name,
      isActive: true,
      source: "replaced",
      assetCount: 1,
      browserSchemaVersion: 2,
    });
    expect(workspace.store.activeIdSync()).toBe("main");
    const afterMain = (await workspace.store.getRawRecord("main"))!;
    expect(afterMain.createdAt).toBe(beforeMain.createdAt);
    expect(afterMain.updatedAt).toBe(REPLACE_NOW.toISOString());
    expect(afterMain.source).toBe("replaced");
    expect(afterMain.backupFormat).toBe(7);
    expect(jobTitles(new Uint8Array(afterMain.dbBytes))).toEqual(["Basic job 1", "Basic job 2"]);
    const afterOther = (await workspace.store.getRawRecord(other.id))!;
    expect(afterOther.updatedAt).toBe(beforeOther.updatedAt);
    expect(sameBytes(new Uint8Array(afterOther.dbBytes), new Uint8Array(beforeOther.dbBytes))).toBe(
      true,
    );

    const mainAssets = await workspace.store.listAssets("main");
    expect(mainAssets.map((item) => item.name)).toEqual(["replacement.txt"]);
    const mainExtras = (await workspace.store.listExtras()).filter((item) => item.scope === "main");
    expect(mainExtras.map((item) => item.path)).toEqual(["custom/replacement-extra.txt"]);
    expect((await workspace.store.listGlobals()).map((item) => item.name)).toEqual([
      "global_llm.json",
    ]);
    expect((await workspace.store.listGlobals()).length).toBe(oldGlobalCount + 1);

    const point = await workspace.store.getRecoveryPoint(result.recoveryPointId!);
    expect(point).toMatchObject({
      reason: "import-replace",
      kind: "snapshot",
      datasetId: "main",
      datasetName: beforeMain.name,
    });
    expect(point.snapshot?.dataset.updatedAt).toBe(beforeMain.updatedAt);
    expect(jobTitles(new Uint8Array(point.snapshot!.dataset.dbBytes))).toEqual(["Old job"]);
    expect(point.snapshot?.assets.map((item) => item.name)).toEqual(["old-file.txt"]);
    expect(point.snapshot?.extras.map((item) => item.path)).toEqual(["custom/old-extra.txt"]);

    const restored = await workspace.store.restoreRecoveryPoint(point.id);
    expect(restored.id).not.toBe("main");
    expect(restored.name).toBe(`${beforeMain.name} (restored ${point.createdAt.slice(0, 10)})`);
    const restoredRecord = (await workspace.store.getRawRecord(restored.id))!;
    expect(jobTitles(new Uint8Array(restoredRecord.dbBytes))).toEqual(["Old job"]);
    expect((await workspace.store.listAssets(restored.id)).map((item) => item.name)).toEqual([
      "old-file.txt",
    ]);

    workspace.idb.close();
    const reopened = await openWorkspace({ engine, template, factory: workspace.factory });
    opened.push(reopened);
    expect(reopened.store.activeIdSync()).toBe("main");
    const reopenedMain = (await reopened.store.getRawRecord("main"))!;
    expect(jobTitles(new Uint8Array(reopenedMain.dbBytes))).toEqual(["Basic job 1", "Basic job 2"]);
    expect((await reopened.store.listDatasets()).map((item) => item.name)).toEqual(
      expect.arrayContaining([beforeMain.name, other.name]),
    );
  });

  it("rejects replace for multi-dataset packages, missing targets or missing target ids without mutating data", async () => {
    const workspace = await open();
    await workspace.db.run(JOB_INSERT_SQL, jobParams("Existing baseline", 0));
    const before = await snapshotStore(workspace.store);

    const multi = await buildCollectionPackage({
      format: 4,
      datasets: [
        { id: "main", name: "Multi One", dbBytes: root.dbBytes, tables: root.tables },
        {
          id: "abcdef0123456789",
          name: "Multi Two",
          dbBytes: second.dbBytes,
          tables: second.tables,
        },
      ],
    });
    const multiError = await expectBrowserError(
      importBytes(workspace, multi, { mode: "replace", replaceDatasetId: "main" }),
      "backup.importFailed",
    );
    expect(multiError.detail).toContain("single-dataset");
    expect(await snapshotStore(workspace.store)).toEqual(before);

    await expectBrowserError(
      importBytes(workspace, replacementPackage, {
        mode: "replace",
        replaceDatasetId: "does-not-exist",
      }),
      "dataset.notFound",
    );
    expect(await snapshotStore(workspace.store)).toEqual(before);

    await expectBrowserError(
      importBytes(workspace, replacementPackage, { mode: "replace" }),
      "backup.importFailed",
    );
    expect(await snapshotStore(workspace.store)).toEqual(before);
    const record = (await workspace.store.getRawRecord("main"))!;
    expect(jobTitles(new Uint8Array(record.dbBytes))).toEqual(["Existing baseline"]);
    expect(await workspace.store.listRecoveryPoints()).toHaveLength(0);
  });
});

describe("import replace contract", () => {
  it("keeps the desktop identity contract used for replaced datasets", () => {
    expect(DESKTOP_CONTRACT.schemaEpoch).toBe(2);
  });
});
