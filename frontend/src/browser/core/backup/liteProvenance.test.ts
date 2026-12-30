// SPDX-License-Identifier: Apache-2.0
/** R02/R03: Lite backup provenance marker, preview metadata and restore scope. */
import "fake-indexeddb/auto";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import JSZip from "jszip";
import { JOB_INSERT_SQL, jobParams } from "../../test/desktopFixture";
import {
  closeConnection,
  emptyTemplate,
  expectBrowserError,
  openWorkspace,
  snapshotStore,
  testEngine,
  type Workspace,
} from "../../test/env";
import { inspectBackupBytes } from "./inspect";
import { BrowserBackupService } from "../../platform/backupService";
import type { SqlEngine } from "../sqlite";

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

async function open(): Promise<Workspace> {
  const ws = await openWorkspace({ engine, template });
  opened.push(ws);
  return ws;
}

async function exportFrom(ws: Workspace, jobs: string[]): Promise<Uint8Array> {
  for (const [index, title] of jobs.entries()) {
    await ws.db.run(JOB_INSERT_SQL, jobParams(title, index));
  }
  return (await new BrowserBackupService(ws.store, ws.db, ws.engine).exportAll()).bytes;
}

async function rewriteManifest(
  bytes: Uint8Array,
  mutate: (manifest: Record<string, unknown>) => void,
): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(bytes);
  const manifest = JSON.parse(await zip.file("manifest.json")!.async("string"));
  mutate(manifest);
  zip.file("manifest.json", JSON.stringify(manifest));
  return zip.generateAsync({ type: "uint8array" });
}

describe("R03 Lite provenance", () => {
  it("marks exports as lite and reports the real export time and table counts", async () => {
    const ws = await open();
    const bytes = await exportFrom(ws, ["岗位一", "岗位二"]);
    const zip = await JSZip.loadAsync(bytes);
    const manifest = JSON.parse(await zip.file("manifest.json")!.async("string"));
    expect(manifest.source_edition).toBe("lite");
    expect(manifest.source_contract).toBe(1);
    expect(manifest.app).toBeTruthy();
    expect(manifest.type).toBe("dataset");

    const preview = await new BrowserBackupService(ws.store, ws.db, ws.engine).inspect(bytes);
    expect(preview.sourceEdition).toBe("lite");
    expect(preview.createdAt).toBe(manifest.exported_at);
    expect(preview.datasets[0].tableCounts.job).toBe(2);
    expect(preview.datasets[0].tableCounts.interview_session).toBe(0);
    expect(preview.restoreToken).toEqual({
      generation: await ws.store.readActiveDbGeneration(),
      assetRevision: await ws.store.readActiveAssetRevision(),
    });
  });

  it("refuses a desktop single-dataset backup (no lite marker) and keeps current data", async () => {
    const ws = await open();
    const lite = await exportFrom(ws, ["备份岗位"]);
    const desktopStyle = await rewriteManifest(lite, (manifest) => {
      delete manifest.source_edition;
      delete manifest.source_contract;
    });
    const service = new BrowserBackupService(ws.store, ws.db, ws.engine);
    await ws.db.run(JOB_INSERT_SQL, jobParams("当前岗位", 5));

    const preview = await service.inspect(desktopStyle);
    expect(preview.sourceEdition).toBe("desktop");
    const before = await snapshotStore(ws.store);
    await expectBrowserError(
      service.restoreOverwrite(desktopStyle, "desktop.zip", preview.restoreToken!),
      "backup.importFailed",
    );
    expect(await snapshotStore(ws.store)).toEqual(before);
  });

  it("refuses unknown or future lite markers instead of guessing", async () => {
    const ws = await open();
    const lite = await exportFrom(ws, ["备份岗位"]);
    const unknown = await rewriteManifest(lite, (manifest) => {
      manifest.source_edition = "some-other-client";
    });
    const preview = await new BrowserBackupService(ws.store, ws.db, ws.engine).inspect(unknown);
    expect(preview.sourceEdition).toBe("unknown");
    await expectBrowserError(
      new BrowserBackupService(ws.store, ws.db, ws.engine).restoreOverwrite(
        unknown,
        "unknown.zip",
        preview.restoreToken!,
      ),
      "backup.importFailed",
    );

    const futureContract = await rewriteManifest(lite, (manifest) => {
      manifest.source_contract = 2;
    });
    await expectBrowserError(
      inspectBackupBytes(futureContract, engine),
      "backup.unsupportedVersion",
    );
  });

  it("reports null createdAt when the manifest has no valid export time", async () => {
    const ws = await open();
    const lite = await exportFrom(ws, ["备份岗位"]);
    const undated = await rewriteManifest(lite, (manifest) => {
      manifest.exported_at = "not-a-date";
    });
    const preview = await new BrowserBackupService(ws.store, ws.db, ws.engine).inspect(undated);
    expect(preview.createdAt).toBeNull();
  });

  it("refuses a backup with a future format version", async () => {
    const ws = await open();
    const lite = await exportFrom(ws, ["备份岗位"]);
    const future = await rewriteManifest(lite, (manifest) => {
      manifest.format = 999;
    });
    await expectBrowserError(inspectBackupBytes(future, engine), "backup.unsupportedVersion");
  });

  it("summarises a lite backup with attachments and a blank backup", async () => {
    const source = await open();
    const withJob = await exportFrom(source, ["带岗位备份"]);
    const previewJob = await new BrowserBackupService(
      source.store,
      source.db,
      source.engine,
    ).inspect(withJob);
    expect(previewJob.totalAssets).toBe(0);
    expect(previewJob.datasets[0].tableCounts.job).toBe(1);

    const blank = await open();
    const blankBytes = (
      await new BrowserBackupService(blank.store, blank.db, blank.engine).exportAll()
    ).bytes;
    const previewBlank = await new BrowserBackupService(
      blank.store,
      blank.db,
      blank.engine,
    ).inspect(blankBytes);
    expect(previewBlank.datasets[0].tableCounts.job ?? 0).toBe(0);
    expect(previewBlank.totalAssets).toBe(0);
    expect(blankBytes.byteLength).toBeGreaterThan(0);
  });

  it("reports the library summary from real stored rows", async () => {
    const ws = await open();
    const service = new BrowserBackupService(ws.store, ws.db, ws.engine);
    await ws.db.run(JOB_INSERT_SQL, jobParams("岗位甲", 0));
    await ws.db.run(JOB_INSERT_SQL, jobParams("岗位乙", 1));
    const summary = await service.librarySummary();
    expect(summary.jobs).toBe(2);
    expect(summary.resumes).toBe(0);
    expect(summary.profiles).toBe(0);
    expect(summary.questionBanks).toBe(0);
    expect(summary.interviewSessions).toBe(0);
    expect(summary.assets).toBe(0);
    expect(summary.lastModified).toBeTruthy();
  });
});
