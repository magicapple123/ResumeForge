// SPDX-License-Identifier: Apache-2.0
import "fake-indexeddb/auto";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { DESKTOP_CONTRACT } from "../contract";
import { sha256Hex, utf8Bytes } from "../hash";
import { inspectBackupBytes } from "./inspect";
import { ROOT_SOURCE_ID } from "./types";
import { openSqlite, type SqlEngine } from "../sqlite";
import { buildCollectionPackage, buildSinglePackage } from "../../test/backupPackages";
import { buildBasicDataset, type BasicDataset } from "../../test/desktopFixture";
import {
  closeConnection,
  emptyTemplate,
  importBytes,
  openWorkspace,
  testEngine,
  type Workspace,
} from "../../test/env";

let engine: SqlEngine;
let template: Uint8Array;
let root: BasicDataset;
let second: BasicDataset;
let rootRowCount: number;
let secondRowCount: number;
const opened: Workspace[] = [];
const SECOND_ID = "abcdef0123456789";
const FONT_NAME = "bundle-font.woff2";
const FONT_BYTES = utf8Bytes("synthetic bundle font bytes");

beforeAll(async () => {
  engine = await testEngine();
  template = await emptyTemplate();
  root = await buildBasicDataset(engine, template, { jobCount: 2, assetNames: ["root-note.txt"] });
  second = await buildBasicDataset(engine, template, { jobCount: 1 });
  rootRowCount = Object.values(root.tables).reduce((sum, value) => sum + value, 0);
  secondRowCount = Object.values(second.tables).reduce((sum, value) => sum + value, 0);
});

afterEach(() => {
  while (opened.length > 0) closeConnection(opened.pop()!);
});

async function open(): Promise<Workspace> {
  const workspace = await openWorkspace({ engine, template });
  opened.push(workspace);
  return workspace;
}

async function globalsFor(format: number): Promise<Map<string, Uint8Array>> {
  const files = new Map<string, Uint8Array>();
  if (format >= 5) {
    files.set(
      "global_llm.json",
      utf8Bytes(
        JSON.stringify({
          format: 1,
          profiles: [{ name: "Alpha", provider: "demo", model: "demo-model", api_key: "" }],
        }),
      ),
    );
  }
  if (format >= 6) {
    files.set(
      "global_assets.json",
      utf8Bytes(
        JSON.stringify({
          version: 1,
          fonts: [
            {
              name: FONT_NAME,
              size_bytes: FONT_BYTES.byteLength,
              sha256: await sha256Hex(FONT_BYTES),
            },
          ],
        }),
      ),
    );
    files.set("fonts/active.json", utf8Bytes(JSON.stringify({ active: FONT_NAME })));
    files.set(`fonts/${FONT_NAME}`, FONT_BYTES);
  }
  if (format >= 7) {
    files.set(
      "global_services.json",
      utf8Bytes(
        JSON.stringify({
          format: 1,
          services: {
            web_search: { provider: "demo", deepseek_api_key: "" },
            network: { proxy_url: "http://127.0.0.1:7890" },
          },
        }),
      ),
    );
  }
  return files;
}

function titlesOf(bytes: Uint8Array): string[] {
  const conn = openSqlite(engine, bytes);
  try {
    return conn
      .all<{ title: string }>("SELECT title FROM job ORDER BY title")
      .map((row) => row.title);
  } finally {
    conn.close();
  }
}

describe("single package formats", () => {
  it("parses and imports single format 1 with a user_file asset", async () => {
    const bytes = await buildSinglePackage({
      dbBytes: root.dbBytes,
      tables: root.tables,
      assets: root.assets,
      format: 1,
    });
    const prepared = await inspectBackupBytes(bytes, engine);
    expect(prepared.shape).toBe("single");
    expect(prepared.formatVersion).toBe(1);
    expect(prepared.datasets).toHaveLength(1);
    expect(prepared.datasets[0]).toMatchObject({
      sourceId: ROOT_SOURCE_ID,
      rowCount: rootRowCount,
      assetCount: 1,
    });
    expect(prepared.extras).toHaveLength(0);
    expect(prepared.globals.size).toBe(0);

    const workspace = await open();
    const { result } = await importBytes(workspace, bytes, { mode: "new" });
    expect(result.preview).toMatchObject({ shape: "single", formatVersion: 1, datasetCount: 1 });
    expect(result.preview.minDesktopVersion).toBe("2.0.0");
    expect(result.imported).toHaveLength(1);
    expect(result.imported[0]).toMatchObject({
      sourceId: ROOT_SOURCE_ID,
      rowCount: rootRowCount,
      assetCount: 1,
    });
    const record = (await workspace.store.getRawRecord(result.imported[0].id))!;
    expect(record.backupFormat).toBe(1);
    expect(titlesOf(new Uint8Array(record.dbBytes))).toEqual(["Basic job 1", "Basic job 2"]);
    expect((await workspace.store.listAssets(record.id)).map((item) => item.name)).toEqual([
      "root-note.txt",
    ]);
    expect(await workspace.store.listGlobals()).toHaveLength(0);
    expect(await workspace.store.listExtras()).toHaveLength(0);
  });

  it("parses and imports single format 7 with globals, assets and an unknown member", async () => {
    const bytes = await buildSinglePackage({
      dbBytes: root.dbBytes,
      tables: root.tables,
      assets: root.assets,
      format: 7,
      globals: await globalsFor(7),
      extras: { "notes/custom.txt": "single package extra\n" },
      includeReadme: true,
    });
    const prepared = await inspectBackupBytes(bytes, engine);
    expect(prepared.shape).toBe("single");
    expect(prepared.formatVersion).toBe(7);
    expect(prepared.sourceAppVersion).toBe(DESKTOP_CONTRACT.appVersion);
    expect(prepared.globalSummary).toMatchObject({ llmProfiles: 1, servicesSections: 2, fonts: 1 });
    expect([...prepared.globals.keys()].sort()).toEqual([
      "fonts/active.json",
      `fonts/${FONT_NAME}`,
      "global_assets.json",
      "global_llm.json",
      "global_services.json",
    ]);
    expect(prepared.extras.map((item) => ({ scope: item.scope, path: item.path }))).toEqual([
      { scope: ROOT_SOURCE_ID, path: "notes/custom.txt" },
    ]);
    expect(prepared.warnings).toContain("unknown_members_preserved");

    const workspace = await open();
    const { result } = await importBytes(workspace, bytes, { mode: "new" });
    expect(result.preview).toMatchObject({ shape: "single", formatVersion: 7, datasetCount: 1 });
    expect(result.preview.minDesktopVersion).toBe(DESKTOP_CONTRACT.appVersion);
    expect(result.preview.globalSummary).toMatchObject({
      llmProfiles: 1,
      servicesSections: 2,
      fonts: 1,
    });
    expect(result.imported[0]).toMatchObject({
      sourceId: ROOT_SOURCE_ID,
      rowCount: rootRowCount,
      assetCount: 1,
    });
    expect(await workspace.store.listGlobals()).toHaveLength(5);
    const extras = await workspace.store.listExtras();
    expect(extras).toHaveLength(1);
    expect(extras[0]).toMatchObject({ path: "notes/custom.txt", scope: result.imported[0].id });
    const record = (await workspace.store.getRawRecord(result.imported[0].id))!;
    expect(titlesOf(new Uint8Array(record.dbBytes))).toEqual(["Basic job 1", "Basic job 2"]);
  });
});

describe("nested collection formats", () => {
  it.each([4, 5, 6, 7])("parses and imports collection format %i", async (format) => {
    const bytes = await buildCollectionPackage({
      format,
      datasets: [
        {
          id: "main",
          name: "Collection Main",
          dbBytes: root.dbBytes,
          tables: root.tables,
          assets: root.assets,
        },
        {
          id: SECOND_ID,
          name: "Collection Second",
          dbBytes: second.dbBytes,
          tables: second.tables,
        },
      ],
      globals: await globalsFor(format),
      activeId: "main",
      extras: { "notes/collection-extra.txt": "collection extra\n" },
    });
    const prepared = await inspectBackupBytes(bytes, engine);
    expect(prepared.shape).toBe("collection");
    expect(prepared.formatVersion).toBe(format);
    expect(prepared.activeSourceId).toBe("main");
    expect(prepared.datasets).toHaveLength(2);
    const main = prepared.datasets.find((item) => item.sourceId === "main")!;
    const extra = prepared.datasets.find((item) => item.sourceId === SECOND_ID)!;
    expect(main).toMatchObject({ name: "Collection Main", rowCount: rootRowCount, assetCount: 1 });
    expect(extra).toMatchObject({
      name: "Collection Second",
      rowCount: secondRowCount,
      assetCount: 0,
    });
    expect(prepared.extras.map((item) => item.scope)).toEqual(["global"]);
    expect(prepared.warnings).toContain("unknown_members_preserved");
    if (format === 4) {
      expect(prepared.globalSummary).toMatchObject({
        llmProfiles: 0,
        servicesSections: 0,
        fonts: 0,
      });
      expect(prepared.globals.size).toBe(0);
    } else if (format === 5) {
      expect(prepared.globalSummary).toMatchObject({
        llmProfiles: 1,
        servicesSections: 0,
        fonts: 0,
      });
      expect([...prepared.globals.keys()]).toEqual(["global_llm.json"]);
    } else if (format === 6) {
      expect(prepared.globalSummary).toMatchObject({
        llmProfiles: 1,
        servicesSections: 0,
        fonts: 1,
      });
      expect([...prepared.globals.keys()].sort()).toEqual([
        "fonts/active.json",
        `fonts/${FONT_NAME}`,
        "global_assets.json",
        "global_llm.json",
      ]);
    } else {
      expect(prepared.globalSummary).toMatchObject({
        llmProfiles: 1,
        servicesSections: 2,
        fonts: 1,
      });
      expect(prepared.globals.size).toBe(5);
    }

    const workspace = await open();
    const { result } = await importBytes(workspace, bytes, { mode: "new" });
    expect(result.preview).toMatchObject({
      shape: "collection",
      formatVersion: format,
      datasetCount: 2,
    });
    expect(result.preview.activeSourceId).toBe("main");
    expect(result.preview.minDesktopVersion).toBe(
      format >= 7 ? DESKTOP_CONTRACT.appVersion : "2.0.0",
    );
    expect(result.imported).toHaveLength(2);
    expect(result.imported.map((item) => item.sourceId).sort()).toEqual(["main", SECOND_ID].sort());
    expect(result.imported.map((item) => item.rowCount).sort((a, b) => a - b)).toEqual(
      [rootRowCount, secondRowCount].sort((a, b) => a - b),
    );
    expect(result.imported.find((item) => item.sourceId === "main")?.name).toBe("Collection Main");
    expect(result.imported.find((item) => item.sourceId === SECOND_ID)?.name).toBe(
      "Collection Second",
    );
    const mainRecord = (await workspace.store.getRawRecord(
      result.imported.find((item) => item.sourceId === "main")!.id,
    ))!;
    const extraRecord = (await workspace.store.getRawRecord(
      result.imported.find((item) => item.sourceId === SECOND_ID)!.id,
    ))!;
    expect(titlesOf(new Uint8Array(mainRecord.dbBytes))).toEqual(["Basic job 1", "Basic job 2"]);
    expect(titlesOf(new Uint8Array(extraRecord.dbBytes))).toEqual(["Basic job 1"]);
    expect(await workspace.store.listGlobals()).toHaveLength(
      format === 4 ? 0 : format === 5 ? 1 : format === 6 ? 4 : 5,
    );
    expect((await workspace.store.listExtras()).map((item) => item.path)).toEqual([
      "notes/collection-extra.txt",
    ]);
  });

  it("accepts a collection without entry sha256 and reports a warning", async () => {
    const bytes = await buildCollectionPackage({
      format: 4,
      datasets: [
        { id: "main", name: "No Digest Main", dbBytes: root.dbBytes, tables: root.tables },
      ],
      omitEntrySha: true,
    });
    const prepared = await inspectBackupBytes(bytes, engine);
    expect(prepared.shape).toBe("collection");
    expect(prepared.warnings).toContain("collection_without_sha256");
    expect(prepared.datasets).toHaveLength(1);
    expect(prepared.activeSourceId).toBe("main");
  });

  it("uses active_id when it names a known dataset and falls back to main", async () => {
    const datasets = [
      { id: "main", name: "Collection Main", dbBytes: root.dbBytes, tables: root.tables },
      { id: SECOND_ID, name: "Collection Second", dbBytes: second.dbBytes, tables: second.tables },
    ];
    const preferred = await inspectBackupBytes(
      await buildCollectionPackage({ format: 4, datasets, activeId: SECOND_ID }),
      engine,
    );
    expect(preferred.activeSourceId).toBe(SECOND_ID);
    const fallback = await inspectBackupBytes(
      await buildCollectionPackage({ format: 4, datasets, activeId: "ffffffffffffffff" }),
      engine,
    );
    expect(fallback.activeSourceId).toBe("main");
  });
});
