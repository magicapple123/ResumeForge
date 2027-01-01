// SPDX-License-Identifier: Apache-2.0
/** RF-01: concurrent tabs must not overwrite each other's saved snapshot. */
import "fake-indexeddb/auto";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { JOB_INSERT_SQL, jobParams } from "../test/desktopFixture";
import {
  closeConnection,
  emptyTemplate,
  expectBrowserError,
  openWorkspace,
  testEngine,
} from "../test/env";
import type { SqlEngine } from "./sqlite";
import { FALLBACK_DATABASE_ID } from "./model";

let engine: SqlEngine;
let template: Uint8Array;
const open: Awaited<ReturnType<typeof openWorkspace>>[] = [];

beforeAll(async () => {
  engine = await testEngine();
  template = await emptyTemplate();
});

afterEach(() => {
  while (open.length > 0) closeConnection(open.pop()!);
});

describe("IndexedDB compare-and-set persistence", () => {
  it("rejects the second tab when both start from the initial null generation", async () => {
    const tabA = await openWorkspace({ engine, template });
    const tabB = await openWorkspace({ engine, template, factory: tabA.factory });
    open.push(tabA, tabB);

    await tabA.db.run(JOB_INSERT_SQL, jobParams("From tab A", 0));
    await expectBrowserError(
      tabB.db.run(JOB_INSERT_SQL, jobParams("From tab B", 1)),
      "storage.concurrentWrite",
    );

    // Tab B's memory rolled back to its pre-write snapshot, and the stored
    // bytes still contain only tab A's accepted write.
    const titles = await tabA.db.all<{ title: string }>("SELECT title FROM job ORDER BY title");
    expect(titles.map((row) => row.title)).toEqual(["From tab A"]);
    const record = await tabA.store.getRawRecord(FALLBACK_DATABASE_ID);
    expect(record).toBeTruthy();
    const reloaded = await openWorkspace({ engine, template, factory: tabA.factory });
    open.push(reloaded);
    expect(
      (await reloaded.db.all<{ title: string }>("SELECT title FROM job ORDER BY title")).map(
        (row) => row.title,
      ),
    ).toEqual(["From tab A"]);
  });

  it("rejects stale generations after a successful save and accepts a fresh reload", async () => {
    const tabA = await openWorkspace({ engine, template });
    open.push(tabA);
    await tabA.db.run(JOB_INSERT_SQL, jobParams("Base", 0));

    const tabB = await openWorkspace({ engine, template, factory: tabA.factory });
    open.push(tabB);
    await tabA.db.run(JOB_INSERT_SQL, jobParams("Second from A", 1));

    await expectBrowserError(
      tabB.db.run(JOB_INSERT_SQL, jobParams("Stale from B", 2)),
      "storage.concurrentWrite",
    );
    expect(tabB.db.getSaveStatus()).toMatchObject({
      status: "error",
      errorCode: "storage.concurrentWrite",
    });

    // Reloading picks up the winner's snapshot and allows the next write.
    await tabB.db.reload();
    expect(
      (await tabB.db.all<{ title: string }>("SELECT title FROM job ORDER BY title")).map(
        (row) => row.title,
      ),
    ).toEqual(["Base", "Second from A"]);
    await tabB.db.run(JOB_INSERT_SQL, jobParams("Fresh from B", 3));
    expect(
      (await tabA.db.reload(),
      await tabA.db.all<{ title: string }>("SELECT title FROM job ORDER BY title")).map(
        (row) => row.title,
      ),
    ).toEqual(["Base", "Fresh from B", "Second from A"]);
  });

  it("always opens the canonical single library on fresh and reopened workspaces", async () => {
    const workspace = await openWorkspace({ engine, template });
    open.push(workspace);
    expect(workspace.store.activeIdSync()).toBe(FALLBACK_DATABASE_ID);
    expect((await workspace.store.listDatasets()).map((item) => item.id)).toContain(
      FALLBACK_DATABASE_ID,
    );
  });
});
