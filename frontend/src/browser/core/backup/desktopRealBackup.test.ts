// SPDX-License-Identifier: Apache-2.0
/**
 * R03 / 真实桌面反向拒绝：fixtures 下的两份 zip 由桌面后端真实的
 * create_backup_archive / create_collection_archive 在隔离目录导出（合成数据），
 * 不经任何改写。轻量版必须识别其来源为 desktop/集合包并拒绝覆盖。
 */
import "fake-indexeddb/auto";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
// @ts-expect-error Node builtin: @types/node is not installed, but vitest runs in Node.
import path from "node:path";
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

const FIXTURES = path.resolve(process.cwd(), "src/browser/test/fixtures");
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

async function fixtureBytes(name: string): Promise<Uint8Array> {
  return new Uint8Array(await readFile(path.join(FIXTURES, name)));
}

describe("real desktop-exported backups are refused by the Lite restore", () => {
  it("rejects a genuine desktop single-dataset archive and keeps local data", async () => {
    const ws = await openWorkspace({ engine, template });
    opened.push(ws);
    await ws.db.run(JOB_INSERT_SQL, jobParams("浏览器当前岗位", 0));
    const service = new BrowserBackupService(ws.store, ws.db, ws.engine);
    const bytes = await fixtureBytes("desktop-single-backup.zip");

    const preview = await service.inspect(bytes);
    expect(preview.shape).toBe("single");
    expect(preview.sourceEdition).toBe("desktop");

    const before = await snapshotStore(ws.store);
    await expectBrowserError(
      service.restoreOverwrite(bytes, "desktop-single-backup.zip", preview.restoreToken!),
      "backup.importFailed",
    );
    expect(await snapshotStore(ws.store)).toEqual(before);
    await ws.db.reload();
    const rows = await ws.db.all<{ title: string }>("SELECT title FROM job");
    expect(rows.map((row) => row.title)).toEqual(["浏览器当前岗位"]);
  });

  it("rejects a genuine desktop multi-dataset collection archive without touching data", async () => {
    const ws = await openWorkspace({ engine, template });
    opened.push(ws);
    await ws.db.run(JOB_INSERT_SQL, jobParams("浏览器当前岗位", 0));
    const service = new BrowserBackupService(ws.store, ws.db, ws.engine);
    const bytes = await fixtureBytes("desktop-collection-backup.zip");

    const prepared = await inspectBackupBytes(bytes, engine);
    expect(prepared.shape).toBe("collection");
    expect(prepared.sourceEdition).toBe("desktop");

    const preview = await service.inspect(bytes);
    expect(preview.shape).toBe("collection");
    expect(preview.sourceEdition).toBe("desktop");

    const before = await snapshotStore(ws.store);
    await expectBrowserError(
      service.restoreOverwrite(bytes, "desktop-collection-backup.zip", preview.restoreToken!),
      "backup.importFailed",
    );
    expect(await snapshotStore(ws.store)).toEqual(before);
  });
});
