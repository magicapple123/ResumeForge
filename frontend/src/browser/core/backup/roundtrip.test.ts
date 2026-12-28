// SPDX-License-Identifier: Apache-2.0
import "fake-indexeddb/auto";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { DESKTOP_CONTRACT } from "../contract";
import { utf8Text } from "../hash";
import type { SqlEngine } from "../sqlite";
import { inspectBackupBytes } from "./inspect";
import { ROOT_SOURCE_ID } from "./types";
import { buildBrowserBackup } from "./export";
import {
  buildRichFixture,
  FIXTURE_SECRETS,
  ROOT_EXTRA_PATH,
  SECOND_DATASET_ID,
  SECOND_EXTRA_PATH,
  UNDECLARED_FONT_PATH,
  type RichFixture,
} from "../../test/desktopFixture";
import {
  closeConnection,
  emptyTemplate,
  importBytes,
  openWorkspace,
  testEngine,
  type Workspace,
} from "../../test/env";
import { readZipBytes, readZipJson, zipFileNames } from "../../test/zip";

let engine: SqlEngine;
let template: Uint8Array;
let fixture: RichFixture;
let exported: Awaited<ReturnType<typeof buildBrowserBackup>>;
const opened: Workspace[] = [];

interface ManifestEntry {
  id: string;
  name: string;
  file: string;
  metadata_file?: string;
  size_bytes: number;
  tables: Record<string, number>;
  future_second_entry?: string;
  [key: string]: unknown;
}
interface ManifestJson {
  format: number;
  type: string;
  api_key_included: boolean;
  tables: Record<string, number>;
  datasets?: ManifestEntry[];
  global_llm?: unknown;
  global_services?: unknown;
  global_assets?: unknown;
  future_root_flag?: string;
  future_root_object?: { nested: boolean };
  [key: string]: unknown;
}

const FIRST_NOW = new Date("2026-12-28T12:00:00.000Z");
const SECOND_NOW = new Date("2026-12-28T13:00:00.000Z");

beforeAll(async () => {
  engine = await testEngine();
  template = await emptyTemplate();
  fixture = await buildRichFixture(engine, template);
  exported = await buildBrowserBackup(fixture.source, engine, { now: FIRST_NOW });
});

afterEach(() => {
  while (opened.length > 0) closeConnection(opened.pop()!);
});

function expectedRootCounts(): Record<string, number> {
  return {
    app_schema_epoch: 1,
    app_setting: 2,
    job: 3,
    llm_config_record: 1,
    mail_account: 1,
    referral: 1,
    resume_export_artifact: 1,
    user_file: 1,
  };
}

function expectedSecondCounts(): Record<string, number> {
  return { app_schema_epoch: 1, job: 1, user_file: 1 };
}

function nonZero(counts: Record<string, number>): Record<string, number> {
  return Object.fromEntries(Object.entries(counts).filter(([, value]) => value > 0));
}

function reportCounts(counts: Record<string, number>): Record<string, number> {
  return nonZero(counts);
}

async function exportFromWorkspace(workspace: Workspace) {
  const records = await Promise.all(
    (await workspace.store.listDatasets()).map(async (summary) => ({
      record: (await workspace.store.getRawRecord(summary.id))!,
      assets: await workspace.store.listAssets(summary.id),
    })),
  );
  return buildBrowserBackup(
    {
      datasets: records,
      activeDatasetId: workspace.store.activeIdSync(),
      globals: await workspace.store.listGlobals(),
      extras: await workspace.store.listExtras(),
    },
    engine,
    { now: SECOND_NOW },
  );
}

describe("browser backup roundtrip", () => {
  it("builds a format 7 package with table counts, globals, extras and unknown fields", async () => {
    expect(exported.formatVersion).toBe(7);
    expect(exported.incomplete).toBe(false);
    const rootReport = exported.datasets.find(
      (item) => item.name === fixture.source.datasets[0].record.name,
    )!;
    const secondReport = exported.datasets.find((item) => item.id === SECOND_DATASET_ID)!;
    expect(rootReport.id).toBe("main");
    expect(reportCounts(rootReport.tableCounts)).toEqual(expectedRootCounts());
    expect(rootReport.rowCount).toBe(11);
    expect(rootReport.tableCounts.mail_credential).toBe(0);
    expect(reportCounts(secondReport.tableCounts)).toEqual(expectedSecondCounts());
    expect(secondReport.rowCount).toBe(3);
    expect(rootReport.assets.map((item) => item.name).sort()).toEqual([
      "demo-attachment.txt",
      "export-sample.pdf",
      "note-image.png",
      "unreferenced-reference.bin",
    ]);
    expect(secondReport.assets.map((item) => item.name)).toEqual(["second-only.txt"]);
    expect(exported.globals).toMatchObject({ llmProfiles: 1, servicesSections: 3, fonts: 1 });

    const names = await zipFileNames(exported.bytes);
    for (const expected of [
      "manifest.json",
      "resume_forge.db",
      "user_files/demo-attachment.txt",
      "user_files/unreferenced-reference.bin",
      "referral_images/note-image.png",
      "export_archive/export-sample.pdf",
      "datasets/0123456789abcdef.db",
      "datasets/0123456789abcdef.json",
      "datasets/0123456789abcdef/user_files/second-only.txt",
      "global_llm.json",
      "global_services.json",
      "global_assets.json",
      "fonts/active.json",
      "fonts/demo-font.woff2",
      ROOT_EXTRA_PATH,
      SECOND_EXTRA_PATH,
      UNDECLARED_FONT_PATH,
    ]) {
      expect(names).toContain(expected);
    }

    const manifest = await readZipJson<ManifestJson>(exported.bytes, "manifest.json");
    expect(manifest).toMatchObject({
      format: 7,
      type: "dataset",
      app_version: DESKTOP_CONTRACT.appVersion,
      alembic_revision: DESKTOP_CONTRACT.schemaRevision,
      api_key_included: false,
      future_root_flag: "keep-root",
      future_root_object: { nested: true },
      global_llm: { profiles: 1 },
      global_services: { version: 1, sections: 3 },
      global_assets: { version: 1, fonts: 1 },
    });
    expect(reportCounts(manifest.tables)).toEqual(expectedRootCounts());
    const entry = manifest.datasets!.find((item) => item.id === SECOND_DATASET_ID);
    if (!entry) throw new Error("second dataset entry missing");
    expect(entry).toMatchObject({
      id: SECOND_DATASET_ID,
      name: "Fixture Second",
      file: "datasets/0123456789abcdef.db",
      metadata_file: "datasets/0123456789abcdef.json",
      future_second_entry: "keep-entry",
    });
    expect(reportCounts(entry.tables)).toEqual(expectedSecondCounts());
    expect(entry.size_bytes).toBe(fixture.secondDbBytes.byteLength);
    const metadata = await readZipJson<Record<string, unknown>>(
      exported.bytes,
      "datasets/0123456789abcdef.json",
    );
    expect(metadata).toMatchObject({
      name: "Fixture Second",
      future_second_metadata: "keep-metadata",
      manifest: {
        format: 7,
        api_key_included: false,
        future_second_manifest: [1, 2, 3],
        alembic_revision: DESKTOP_CONTRACT.schemaRevision,
      },
    });
    expect(utf8Text(await readZipBytes(exported.bytes, ROOT_EXTRA_PATH))).toBe(
      "Root unknown member preserved.\n",
    );
    expect(utf8Text(await readZipBytes(exported.bytes, SECOND_EXTRA_PATH))).toBe(
      "Second dataset unknown member preserved.\n",
    );
    expect(utf8Text(await readZipBytes(exported.bytes, UNDECLARED_FONT_PATH))).toBe(
      "Undeclared font bytes preserved.\n",
    );
  });

  it("parses the exported package without side effects and reports its shape", async () => {
    const prepared = await inspectBackupBytes(exported.bytes, engine);
    expect(prepared.shape).toBe("single");
    expect(prepared.formatVersion).toBe(7);
    expect(prepared.activeSourceId).toBe(ROOT_SOURCE_ID);
    expect(prepared.datasets).toHaveLength(2);
    const root = prepared.datasets.find((item) => item.sourceId === ROOT_SOURCE_ID)!;
    const second = prepared.datasets.find((item) => item.sourceId === SECOND_DATASET_ID)!;
    expect(root.name).toBe(DESKTOP_CONTRACT.defaultDatasetName);
    expect(root.rowCount).toBe(11);
    expect(root.manifestExtras).toEqual({
      future_root_flag: "keep-root",
      future_root_object: { nested: true },
    });
    expect(second.name).toBe("Fixture Second");
    expect(second.rowCount).toBe(3);
    expect(second.manifestExtras).toEqual({ future_second_manifest: [1, 2, 3] });
    expect(second.entryExtras).toEqual({ future_second_entry: "keep-entry" });
    expect(second.extraMetadata).toMatchObject({
      future_second_metadata: "keep-metadata",
      name: "Fixture Second",
    });
    expect([...prepared.globals.keys()].sort()).toEqual([
      "fonts/active.json",
      "fonts/demo-font.woff2",
      "global_assets.json",
      "global_llm.json",
      "global_services.json",
    ]);
    const extras = prepared.extras.map((item) => ({ scope: item.scope, path: item.path }));
    expect(extras).toEqual(
      expect.arrayContaining([
        { scope: ROOT_SOURCE_ID, path: ROOT_EXTRA_PATH },
        { scope: SECOND_DATASET_ID, path: SECOND_EXTRA_PATH },
        { scope: "global", path: UNDECLARED_FONT_PATH },
      ]),
    );
    expect(extras).toHaveLength(3);
    for (const secret of Object.values(FIXTURE_SECRETS)) {
      expect(utf8Text(prepared.globals.get("global_llm.json")!)).not.toContain(secret);
      expect(utf8Text(prepared.globals.get("global_services.json")!)).not.toContain(secret);
    }
  });

  it("imports, re-exports and re-inspects without losing rows, assets, globals or unknown members", async () => {
    const workspace = await openWorkspace({ engine, template });
    opened.push(workspace);
    const { result } = await importBytes(workspace, exported.bytes, { mode: "new" }, FIRST_NOW);
    expect(result.imported).toHaveLength(2);
    expect(result.preview).toMatchObject({ shape: "single", datasetCount: 2, formatVersion: 7 });
    const rootImport = result.imported.find((item) => item.sourceId === ROOT_SOURCE_ID)!;
    const secondImport = result.imported.find((item) => item.sourceId === SECOND_DATASET_ID)!;
    expect(rootImport.rowCount).toBe(11);
    expect(secondImport.rowCount).toBe(3);
    expect(rootImport.name).not.toBe(secondImport.name);
    expect(secondImport.name).toBe("Fixture Second");

    const rootRecord = (await workspace.store.getRawRecord(rootImport.id))!;
    const secondRecord = (await workspace.store.getRawRecord(secondImport.id))!;
    expect(rootRecord).toMatchObject({
      source: "imported",
      backupFormat: 7,
      browserSchemaVersion: 2,
      assetCount: 4,
      sourceInfo: { sourceId: ROOT_SOURCE_ID },
      manifestExtras: { future_root_flag: "keep-root", future_root_object: { nested: true } },
    });
    expect(secondRecord).toMatchObject({
      source: "imported",
      name: "Fixture Second",
      backupFormat: 7,
      assetCount: 1,
      manifestExtras: { future_second_manifest: [1, 2, 3] },
      entryExtras: { future_second_entry: "keep-entry" },
      extraMetadata: { future_second_metadata: "keep-metadata" },
    });
    expect(
      (await workspace.store.listAssets(rootImport.id)).map((item) => item.name).sort(),
    ).toEqual([
      "demo-attachment.txt",
      "export-sample.pdf",
      "note-image.png",
      "unreferenced-reference.bin",
    ]);
    expect((await workspace.store.listAssets(secondImport.id)).map((item) => item.name)).toEqual([
      "second-only.txt",
    ]);
    expect((await workspace.store.listGlobals()).map((item) => item.name).sort()).toEqual([
      "fonts/active.json",
      "fonts/demo-font.woff2",
      "global_assets.json",
      "global_llm.json",
      "global_services.json",
    ]);
    const storedExtras = await workspace.store.listExtras();
    const extraFor = (path: string) => storedExtras.find((item) => item.path === path)!;
    expect(extraFor(ROOT_EXTRA_PATH)).toMatchObject({ scope: rootImport.id });
    expect(extraFor(SECOND_EXTRA_PATH)).toMatchObject({ scope: secondImport.id });
    expect(extraFor(UNDECLARED_FONT_PATH)).toMatchObject({ scope: "global" });

    // Remove the default blank workspace so the re-export has exactly the imported datasets.
    await workspace.store.activate(rootImport.id);
    await workspace.store.deleteDataset("main");
    expect(await workspace.store.listDatasets()).toHaveLength(2);
    expect(workspace.store.activeIdSync()).toBe(rootImport.id);

    const secondExport = await exportFromWorkspace(workspace);
    expect(secondExport.formatVersion).toBe(7);
    expect(secondExport.incomplete).toBe(false);
    expect(secondExport.datasets).toHaveLength(2);
    const secondRootReport = secondExport.datasets.find((item) => item.id === rootImport.id)!;
    const secondExtraReport = secondExport.datasets.find((item) => item.id === secondImport.id)!;
    expect(reportCounts(secondRootReport.tableCounts)).toEqual(expectedRootCounts());
    expect(secondRootReport.rowCount).toBe(11);
    expect(reportCounts(secondExtraReport.tableCounts)).toEqual(expectedSecondCounts());
    expect(secondExtraReport.rowCount).toBe(3);
    expect(secondExtraReport.name).toBe("Fixture Second");
    expect(secondExtraReport.assets.map((item) => item.name)).toEqual(["second-only.txt"]);
    expect(secondRootReport.assets).toHaveLength(4);

    const secondManifest = await readZipJson<ManifestJson>(secondExport.bytes, "manifest.json");
    expect(secondManifest).toMatchObject({
      format: 7,
      type: "dataset",
      api_key_included: false,
      future_root_flag: "keep-root",
      future_root_object: { nested: true },
      global_llm: { profiles: 1 },
      global_services: { version: 1, sections: 3 },
      global_assets: { version: 1, fonts: 1 },
    });
    expect(reportCounts(secondManifest.tables)).toEqual(expectedRootCounts());
    const secondEntry = secondManifest.datasets!.find((item) => item.id === secondImport.id);
    if (!secondEntry) throw new Error("re-exported second dataset entry missing");
    expect(secondEntry).toMatchObject({
      id: secondImport.id,
      name: "Fixture Second",
      file: `datasets/${secondImport.id}.db`,
      future_second_entry: "keep-entry",
    });
    expect(reportCounts(secondEntry.tables)).toEqual(expectedSecondCounts());
    const secondMetadata = await readZipJson<Record<string, unknown>>(
      secondExport.bytes,
      `datasets/${secondImport.id}.json`,
    );
    expect(secondMetadata).toMatchObject({
      name: "Fixture Second",
      future_second_metadata: "keep-metadata",
      manifest: {
        future_second_manifest: [1, 2, 3],
        api_key_included: false,
        tables: expect.any(Object),
      },
    });
    const secondNames = await zipFileNames(secondExport.bytes);
    for (const expected of [
      ROOT_EXTRA_PATH,
      SECOND_EXTRA_PATH,
      UNDECLARED_FONT_PATH,
      `datasets/${secondImport.id}.db`,
      `datasets/${secondImport.id}/user_files/second-only.txt`,
    ]) {
      expect(secondNames).toContain(expected);
    }
    expect(utf8Text(await readZipBytes(secondExport.bytes, ROOT_EXTRA_PATH))).toBe(
      "Root unknown member preserved.\n",
    );
    expect(utf8Text(await readZipBytes(secondExport.bytes, SECOND_EXTRA_PATH))).toBe(
      "Second dataset unknown member preserved.\n",
    );
    expect(utf8Text(await readZipBytes(secondExport.bytes, UNDECLARED_FONT_PATH))).toBe(
      "Undeclared font bytes preserved.\n",
    );

    const exportedRootDb = await readZipBytes(secondExport.bytes, "resume_forge.db");
    const titles = await import("../sqlite").then(({ openSqlite }) => {
      const conn = openSqlite(engine, exportedRootDb);
      try {
        return conn
          .all<{ title: string }>("SELECT title FROM job ORDER BY title")
          .map((row) => row.title);
      } finally {
        conn.close();
      }
    });
    expect(titles).toEqual(["Rich job 1", "Rich job 2", "Rich job 3"]);
    const exportedSecondDb = await readZipBytes(
      secondExport.bytes,
      `datasets/${secondImport.id}.db`,
    );
    const secondTitles = await import("../sqlite").then(({ openSqlite }) => {
      const conn = openSqlite(engine, exportedSecondDb);
      try {
        return conn
          .all<{ title: string }>("SELECT title FROM job ORDER BY title")
          .map((row) => row.title);
      } finally {
        conn.close();
      }
    });
    expect(secondTitles).toEqual(["Second dataset job"]);

    const preparedAgain = await inspectBackupBytes(secondExport.bytes, engine);
    expect(preparedAgain.datasets).toHaveLength(2);
    const rootAgain = preparedAgain.datasets.find((item) => item.sourceId === ROOT_SOURCE_ID)!;
    const secondAgain = preparedAgain.datasets.find((item) => item.sourceId === secondImport.id)!;
    expect(rootAgain.rowCount).toBe(11);
    expect(rootAgain.manifestExtras).toEqual({
      future_root_flag: "keep-root",
      future_root_object: { nested: true },
    });
    expect(secondAgain.name).toBe("Fixture Second");
    expect(secondAgain.rowCount).toBe(3);
    expect(secondAgain.entryExtras).toEqual({ future_second_entry: "keep-entry" });
    expect(secondAgain.extraMetadata).toMatchObject({ future_second_metadata: "keep-metadata" });
    expect(secondAgain.manifestExtras).toEqual({ future_second_manifest: [1, 2, 3] });
    expect(preparedAgain.extras.map((item) => item.path).sort()).toEqual(
      [ROOT_EXTRA_PATH, SECOND_EXTRA_PATH, UNDECLARED_FONT_PATH].sort(),
    );
    expect(await zipFileNames(secondExport.bytes)).toEqual(
      expect.arrayContaining(["global_llm.json", "fonts/demo-font.woff2"]),
    );
  });
});
