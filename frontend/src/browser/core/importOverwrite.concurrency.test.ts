// SPDX-License-Identifier: Apache-2.0
/**
 * R01: overwrite restore must bind to the library state captured when the preview
 * started and abort on any concurrent write (database snapshot or attachment).
 * All tests share one real IndexedDB factory between "tabs" (no in-memory stubs).
 */
import "fake-indexeddb/auto";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { JOB_INSERT_SQL, jobParams } from "../test/desktopFixture";
import {
  closeConnection,
  emptyTemplate,
  expectBrowserError,
  openWorkspace,
  snapshotStore,
  testEngine,
  type Workspace,
} from "../test/env";
import { BrowserBackupService } from "../platform/backupService";
import { overwriteActiveFromPrepared } from "./importOverwrite";
import { inspectBackupBytes } from "./backup/inspect";
import type { RestoreExpectation } from "./dbGeneration";
import type { SqlEngine } from "./sqlite";
import type { AssetRecord } from "./model";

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

/** Two "tabs": separate connection + store + database over the same IndexedDB factory. */
async function twoTabs(): Promise<[Workspace, Workspace]> {
  const tabA = await openWorkspace({ engine, template });
  const tabB = await openWorkspace({ engine, template, factory: tabA.factory });
  opened.push(tabA, tabB);
  return [tabA, tabB];
}

function backupService(ws: Workspace): BrowserBackupService {
  return new BrowserBackupService(ws.store, ws.db, ws.engine);
}

async function exportBackup(source: Workspace, title: string): Promise<Uint8Array> {
  await source.db.run(JOB_INSERT_SQL, jobParams(title, 0));
  return (await backupService(source).exportAll({ fileName: "lite-backup.zip" })).bytes;
}

async function jobTitles(ws: Workspace): Promise<string[]> {
  return (await ws.db.all<{ title: string }>("SELECT title FROM job ORDER BY title")).map(
    (row) => row.title,
  );
}

/** Drop the cached in-memory snapshot, then read (another tab wrote to IDB). */
async function titlesFresh(ws: Workspace): Promise<string[]> {
  await ws.db.reload();
  return jobTitles(ws);
}

async function previewToken(ws: Workspace): Promise<RestoreExpectation> {
  return {
    generation: await ws.store.readActiveDbGeneration(),
    assetRevision: await ws.store.readActiveAssetRevision(),
  };
}

function assetOf(ws: Workspace, name: string, text: string): AssetRecord {
  const bytes = new TextEncoder().encode(text);
  const id = ws.store.activeIdSync();
  return {
    key: `${id}\u0000portrait\u0000${name}`,
    datasetId: id,
    category: "portrait",
    name,
    bytes: bytes.slice().buffer,
    size: bytes.byteLength,
    sha256: "0".repeat(64),
  };
}

describe("R01 concurrent overwrite restore", () => {
  it("aborts when another tab adds a job after the preview started", async () => {
    const [tabA, tabB] = await twoTabs();
    const backup = await exportBackup(tabB, "备份岗位"); // backup: 1 job
    await tabA.db.reload();
    expect(await jobTitles(tabA)).toEqual(["备份岗位"]);

    // Preview starts in tab A against the current library.
    const preview = await backupService(tabA).inspect(backup);
    const token = preview.restoreToken!;

    // Tab B saves a new job after the preview was prepared.
    await tabB.db.run(JOB_INSERT_SQL, jobParams("并发新增岗位", 1));
    const before = await snapshotStore(tabA.store);

    // Restore must refuse and leave every record untouched.
    await expectBrowserError(
      backupService(tabA).restoreOverwrite(backup, "lite-backup.zip", token),
      "storage.concurrentWrite",
    );
    expect(await snapshotStore(tabA.store)).toEqual(before);
    expect(await tabA.store.listRecoveryPoints()).toEqual([]);
    expect((await tabA.store.listDatasets()).length).toBe(1);
    expect(await titlesFresh(tabA)).toEqual(["备份岗位", "并发新增岗位"]);
    expect(await backupService(tabA).inspect(backup)).toBeTruthy();
  });

  it("aborts when another tab modifies a resume after the preview started", async () => {
    const [tabA, tabB] = await twoTabs();
    const backup = await exportBackup(tabB, "备份岗位");
    await tabA.db.reload();
    const preview = await backupService(tabA).inspect(backup);
    const token = preview.restoreToken!;

    await tabB.db.run(
      "INSERT INTO resume_record (title, job_title, company, content, warnings, source, favorite, model, tone, enhancement_enabled, enhancement_level, parse_error, created_at) VALUES ('简历 A', 'PM', 'Co', '{}', '[]', 'manual', '0', 'manual', 'professional', '0', 'standard', '', '2026-12-28 10:00:00')",
      [],
    );
    const before = await snapshotStore(tabA.store);
    await expectBrowserError(
      overwriteActiveFromPrepared(tabA.store, await inspectBackupBytes(backup, engine), token),
      "storage.concurrentWrite",
    );
    expect(await snapshotStore(tabA.store)).toEqual(before);
    await tabA.db.reload();
    const resumes = await tabA.db.all<{ title: string }>("SELECT title FROM resume_record");
    expect(resumes.map((row) => row.title)).toEqual(["简历 A"]);
  });

  it("aborts when another tab deletes a record after the preview started", async () => {
    const [tabA, tabB] = await twoTabs();
    await tabB.db.run(JOB_INSERT_SQL, jobParams("将被删除", 0));
    await tabB.db.run(JOB_INSERT_SQL, jobParams("保留", 1));
    const backup = (await backupService(tabB).exportAll()).bytes;
    await tabA.db.reload();
    const token = (await backupService(tabA).inspect(backup)).restoreToken!;

    await tabB.db.run("DELETE FROM job WHERE title = ?", ["保留"]);
    const before = await snapshotStore(tabA.store);
    await expectBrowserError(
      backupService(tabA).restoreOverwrite(backup, "b.zip", token),
      "storage.concurrentWrite",
    );
    expect(await snapshotStore(tabA.store)).toEqual(before);
    expect(await titlesFresh(tabA)).toEqual(["将被删除"]);
  });

  it("aborts when another tab adds or removes an attachment after the preview started", async () => {
    const [tabA, tabB] = await twoTabs();
    const backup = await exportBackup(tabB, "备份岗位");
    await tabA.db.reload();
    const added = (await backupService(tabA).inspect(backup)).restoreToken!;

    await tabB.store.putAsset(assetOf(tabB, "photo.png", "new-attachment"));
    const afterAdd = await snapshotStore(tabA.store);
    await expectBrowserError(
      backupService(tabA).restoreOverwrite(backup, "b.zip", added),
      "storage.concurrentWrite",
    );
    expect(await snapshotStore(tabA.store)).toEqual(afterAdd);

    const removed = await previewToken(tabA);
    const key = `${tabA.store.activeIdSync()}\u0000portrait\u0000photo.png`;
    await tabB.store.deleteAsset(key, tabB.store.activeIdSync());
    await expectBrowserError(
      backupService(tabA).restoreOverwrite(backup, "b.zip", removed),
      "storage.concurrentWrite",
    );
    expect(await tabA.store.listAssets(tabA.store.activeIdSync())).toEqual([]);
  });

  it("handles a null initial generation and a first concurrent write", async () => {
    const [tabA, tabB] = await twoTabs();
    // Fresh workspace: no generation stored yet (null) and no backup file inside.
    expect(await tabA.store.readActiveDbGeneration()).toBeNull();
    const empty = await backupService(tabA).exportAll({ fileName: "empty.zip" });
    const token = (await backupService(tabA).inspect(empty.bytes)).restoreToken!;
    expect(token).toEqual({ generation: null, assetRevision: null });

    // First write ever commits in tab B; the empty preview is now stale.
    await tabB.db.run(JOB_INSERT_SQL, jobParams("首条岗位", 0));
    await expectBrowserError(
      backupService(tabA).restoreOverwrite(empty.bytes, "empty.zip", token),
      "storage.concurrentWrite",
    );
    expect(await titlesFresh(tabA)).toEqual(["首条岗位"]);
    expect(await tabA.store.listRecoveryPoints()).toEqual([]);
  });

  it("lets only one of two simultaneous job saves win", async () => {
    const [tabA, tabB] = await twoTabs();
    const results = await Promise.allSettled([
      tabA.db.run(JOB_INSERT_SQL, jobParams("A 的岗位", 0)),
      tabB.db.run(JOB_INSERT_SQL, jobParams("B 的岗位", 1)),
    ]);
    const fulfilled = results.filter((item) => item.status === "fulfilled");
    const rejected = results.filter(
      (item) => item.status === "rejected",
    ) as PromiseRejectedResult[];
    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);
    expect((rejected[0].reason as { code?: string }).code).toBe("storage.concurrentWrite");
    const stored = await jobTitles(tabA);
    expect(stored.length).toBe(1);
    // The loser still holds its draft in memory and can retry after reload.
    const loser = results[0].status === "rejected" ? tabA : tabB;
    expect(loser.db.getSaveStatus().errorCode).toBe("storage.concurrentWrite");
    await loser.db.reload();
    await loser.db.run(JOB_INSERT_SQL, jobParams("失败后重试", 2));
    await tabA.db.reload();
    expect((await jobTitles(tabA)).length).toBe(2);
  });

  it("allows continued editing after a refused restore and rejects stale writes after a successful one", async () => {
    const [tabA, tabB] = await twoTabs();
    const backup = await exportBackup(tabB, "备份岗位");
    await tabA.db.reload();
    const staleToken = (await backupService(tabA).inspect(backup)).restoreToken!;
    await tabB.db.run("DELETE FROM job", []);
    await tabB.db.run(JOB_INSERT_SQL, jobParams("当前岗位", 0));
    await expectBrowserError(
      backupService(tabA).restoreOverwrite(backup, "b.zip", staleToken),
      "storage.concurrentWrite",
    );
    // Editing continues normally after the failed restore.
    await tabA.db.reload();
    await tabA.db.run(JOB_INSERT_SQL, jobParams("恢复失败后继续编辑", 1));
    expect(await jobTitles(tabA)).toEqual(["当前岗位", "恢复失败后继续编辑"]);

    // A fresh preview now matches the stored state and succeeds.
    const freshToken = (await backupService(tabA).inspect(backup)).restoreToken!;
    await backupService(tabA).restoreOverwrite(backup, "b.zip", freshToken);
    expect(await jobTitles(tabA)).toEqual(["备份岗位"]);
    expect(await tabA.store.listRecoveryPoints()).toEqual([]);
    expect((await tabA.store.listDatasets()).length).toBe(1);

    // The old tab (stale in-memory snapshot) must be rejected on its next write.
    await expectBrowserError(
      tabB.db.run(JOB_INSERT_SQL, jobParams("旧标签页迟到写入", 5)),
      "storage.concurrentWrite",
    );
    await tabB.db.reload();
    expect(await jobTitles(tabB)).toEqual(["备份岗位"]);
    await tabB.db.run(JOB_INSERT_SQL, jobParams("刷新后写入", 6));
    expect(await jobTitles(tabB)).toEqual(["刷新后写入", "备份岗位"]);
  });

  it("rejects a preview token taken before another tab writes even if inspected directly", async () => {
    const [tabA, tabB] = await twoTabs();
    const backup = await exportBackup(tabB, "备份岗位");
    await tabA.db.reload();
    const token = await previewToken(tabA);
    await tabB.db.run(JOB_INSERT_SQL, jobParams("预览之后的新岗位", 1));
    const prepared = await inspectBackupBytes(backup, engine);
    await expectBrowserError(
      overwriteActiveFromPrepared(tabA.store, prepared, token),
      "storage.concurrentWrite",
    );
    expect(await titlesFresh(tabA)).toEqual(["备份岗位", "预览之后的新岗位"]);
  });

  it("keeps a consistent winner when another tab commits during the restore", async () => {
    const [tabA, tabB] = await twoTabs();
    const backup = await exportBackup(tabB, "备份岗位");
    const oldToken = (await backupService(tabA).inspect(backup)).restoreToken!;
    await tabB.db.run("DELETE FROM job", []);
    await tabA.db.reload();
    const fresh = (await backupService(tabA).inspect(backup)).restoreToken!;
    expect(fresh.generation).not.toBe(oldToken.generation);

    const results = await Promise.allSettled([
      backupService(tabA).restoreOverwrite(backup, "b.zip", fresh),
      tabB.db.run(JOB_INSERT_SQL, jobParams("恢复期间的新岗位", 9)),
    ]);
    const fulfilled = results.filter((item) => item.status === "fulfilled");
    expect(fulfilled.length).toBe(1);
    const rejected = results.find((item) => item.status === "rejected") as PromiseRejectedResult;
    expect((rejected.reason as { code?: string }).code).toBe("storage.concurrentWrite");
    const finalJobs = await titlesFresh(tabA);
    if (results[0].status === "fulfilled") {
      expect(finalJobs).toEqual(["备份岗位"]);
    } else {
      expect(finalJobs).toEqual(["恢复期间的新岗位"]);
    }
    expect(await tabA.store.listRecoveryPoints()).toEqual([]);
  });
});
