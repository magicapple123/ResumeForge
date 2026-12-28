// SPDX-License-Identifier: Apache-2.0
import "fake-indexeddb/auto";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { IDBObjectStore } from "fake-indexeddb";
import { JOB_INSERT_SQL, jobParams } from "../test/desktopFixture";
import {
  closeConnection,
  emptyTemplate,
  expectBrowserError,
  openWorkspace,
  testEngine,
  type Workspace,
} from "../test/env";
import { BROWSER_DATA_VERSION, FALLBACK_DATABASE_ID, type SaveStatus } from "./model";
import { DESKTOP_CONTRACT } from "./contract";
import { BrowserError } from "./errors";
import { PREF_ACTIVE_DATASET, PREF_LAST_CHANGE } from "./datasetStore";
import type { SqlEngine } from "./sqlite";
import { openSqlite } from "./sqlite";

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

async function open(options: Parameters<typeof openWorkspace>[0] = {}): Promise<Workspace> {
  const workspace = await openWorkspace({ engine, template, ...options });
  opened.push(workspace);
  return workspace;
}

async function jobTitles(workspace: Workspace): Promise<string[]> {
  const rows = await workspace.db.all<{ title: string }>("SELECT title FROM job ORDER BY title");
  return rows.map((row) => row.title);
}

function jobTitlesFromBytes(bytes: Uint8Array): string[] {
  const conn = openSqlite(engine, bytes);
  try {
    return conn
      .all<{ title: string }>("SELECT title FROM job ORDER BY title")
      .map((row) => row.title);
  } finally {
    conn.close();
  }
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  return (
    left.byteLength === right.byteLength && left.every((value, index) => value === right[index])
  );
}

function quotaError(): Error {
  return Object.assign(new Error("quota exceeded"), { name: "QuotaExceededError" });
}

/** Make one IndexedDB object store's put() fail synchronously while the callback runs. */
async function withFailingPut(
  storeName: string,
  failure: () => unknown,
  run: () => Promise<void>,
): Promise<void> {
  const proto = IDBObjectStore.prototype as unknown as {
    put: (this: IDBObjectStore, value: unknown, key?: IDBValidKey) => IDBRequest<IDBValidKey>;
  };
  const original = proto.put;
  proto.put = function patchedPut(this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
    if (this.name === storeName) throw failure();
    return original.call(this, value, key);
  };
  try {
    await run();
  } finally {
    proto.put = original;
  }
}

describe("browser workspace persistence", () => {
  it("creates an empty main workspace at v2 and restores saved edits after reopen", async () => {
    const workspace = await open();
    expect(workspace.store.activeIdSync()).toBe(FALLBACK_DATABASE_ID);
    expect(workspace.db.activeDataset()).toMatchObject({
      id: FALLBACK_DATABASE_ID,
      source: "blank",
      isActive: true,
      schemaRevision: DESKTOP_CONTRACT.schemaRevision,
      browserSchemaVersion: BROWSER_DATA_VERSION,
    });
    expect(await jobTitles(workspace)).toEqual([]);
    expect(await workspace.store.getPref(PREF_ACTIVE_DATASET, "")).toBe(FALLBACK_DATABASE_ID);
    const initial = await workspace.store.getRawRecord(FALLBACK_DATABASE_ID);
    expect(initial?.browserSchemaVersion).toBe(BROWSER_DATA_VERSION);
    expect(initial?.dbBytes.byteLength).toBe(template.byteLength);
    expect(initial?.byteSize).toBe(template.byteLength);

    const statuses: SaveStatus[] = [];
    const unsubscribe = workspace.db.subscribeSave((status) => statuses.push(status));
    const result = await workspace.db.run(JOB_INSERT_SQL, jobParams("Alpha", 0));
    expect(result.changes).toBe(1);
    expect(statuses.map((item) => item.status)).toEqual(["saving", "saved"]);
    expect(statuses[1].at).toBeTruthy();
    expect(workspace.db.getSaveStatus()).toMatchObject({ status: "saved", at: statuses[1].at });
    expect(await jobTitles(workspace)).toEqual(["Alpha"]);
    expect(await workspace.store.getPref(PREF_LAST_CHANGE, "")).toBe(statuses[1].at);
    unsubscribe();

    const saved = await workspace.store.getRawRecord(FALLBACK_DATABASE_ID);
    expect(saved?.updatedAt).toBe(statuses[1].at);
    expect(jobTitlesFromBytes(new Uint8Array(saved!.dbBytes))).toEqual(["Alpha"]);

    workspace.idb.close();
    const reopened = await open({ factory: workspace.factory });
    expect(reopened.store.activeIdSync()).toBe(FALLBACK_DATABASE_ID);
    expect(reopened.db.getSaveStatus().status).toBe("idle");
    expect(await jobTitles(reopened)).toEqual(["Alpha"]);
    expect((await reopened.store.getRawRecord(FALLBACK_DATABASE_ID))?.updatedAt).toBe(
      saved?.updatedAt,
    );

    await reopened.db.run(JOB_INSERT_SQL, jobParams("Beta", 1));
    reopened.idb.close();
    const third = await open({ factory: workspace.factory });
    expect(await jobTitles(third)).toEqual(["Alpha", "Beta"]);
  });

  it("waits reads for in-flight writes and keeps processing the queue after a failure", async () => {
    const workspace = await open();
    const pending = workspace.db.mutate(async (tx) => {
      await tx.run(JOB_INSERT_SQL, jobParams("Queued", 0));
      await Promise.resolve();
    });
    const read = workspace.db.all<{ title: string }>("SELECT title FROM job ORDER BY title");
    await pending;
    expect((await read).map((row) => row.title)).toEqual(["Queued"]);

    await withFailingPut("datasets", quotaError, async () => {
      await expectBrowserError(
        workspace.db.mutate((tx) => tx.run(JOB_INSERT_SQL, jobParams("Failed", 1))),
        "storage.quotaExceeded",
      );
    });
    expect(await jobTitles(workspace)).toEqual(["Queued"]);
    await workspace.db.run(JOB_INSERT_SQL, jobParams("After failure", 2));
    expect(await jobTitles(workspace)).toEqual(["After failure", "Queued"]);
  });

  it("rolls back memory on a quota failure of the dataset put and retries after recovery", async () => {
    const workspace = await open();
    await workspace.db.run(JOB_INSERT_SQL, jobParams("Saved before failure", 0));
    const before = (await workspace.store.getRawRecord(FALLBACK_DATABASE_ID))!;
    const beforeBytes = new Uint8Array(before.dbBytes);
    const beforeChangedAt = await workspace.store.getPref(PREF_LAST_CHANGE, "");
    const statuses: SaveStatus[] = [];
    workspace.db.subscribeSave((status) => statuses.push(status));

    await withFailingPut("datasets", quotaError, async () => {
      await expectBrowserError(
        workspace.db.mutate((tx) => tx.run(JOB_INSERT_SQL, jobParams("Rejected write", 1))),
        "storage.quotaExceeded",
      );
    });

    expect(statuses.map((item) => item.status)).toEqual(["saving", "error"]);
    expect(workspace.db.getSaveStatus()).toMatchObject({
      status: "error",
      errorCode: "storage.quotaExceeded",
    });
    expect(workspace.db.getSaveStatus().at).toBeTruthy();
    expect(await jobTitles(workspace)).toEqual(["Saved before failure"]);
    expect(await workspace.db.all("SELECT * FROM job")).toHaveLength(1);
    const afterFailure = (await workspace.store.getRawRecord(FALLBACK_DATABASE_ID))!;
    expect(afterFailure.updatedAt).toBe(before.updatedAt);
    expect(sameBytes(new Uint8Array(afterFailure.dbBytes), beforeBytes)).toBe(true);
    expect(await workspace.store.getPref(PREF_LAST_CHANGE, "")).toBe(beforeChangedAt);

    const persistedRead = await open({ factory: workspace.factory });
    expect(await jobTitles(persistedRead)).toEqual(["Saved before failure"]);
    persistedRead.idb.close();

    await workspace.db.run(JOB_INSERT_SQL, jobParams("Retry succeeds", 1));
    expect(statuses.map((item) => item.status)).toEqual(["saving", "error", "saving", "saved"]);
    expect(workspace.db.getSaveStatus().status).toBe("saved");
    expect(await jobTitles(workspace)).toEqual(["Retry succeeds", "Saved before failure"]);
    const afterRetry = (await workspace.store.getRawRecord(FALLBACK_DATABASE_ID))!;
    expect(afterRetry.updatedAt).not.toBe(before.updatedAt);
    expect(jobTitlesFromBytes(new Uint8Array(afterRetry.dbBytes))).toEqual([
      "Retry succeeds",
      "Saved before failure",
    ]);

    workspace.idb.close();
    const reopened = await open({ factory: workspace.factory });
    expect(await jobTitles(reopened)).toEqual(["Retry succeeds", "Saved before failure"]);
  });

  it("keeps the last persisted snapshot when the prefs put fails mid-save", async () => {
    const workspace = await open();
    await workspace.db.run(JOB_INSERT_SQL, jobParams("Baseline", 0));
    const before = (await workspace.store.getRawRecord(FALLBACK_DATABASE_ID))!;
    const beforeBytes = new Uint8Array(before.dbBytes);

    await withFailingPut("prefs", quotaError, async () => {
      await expectBrowserError(
        workspace.db.mutate((tx) => tx.run(JOB_INSERT_SQL, jobParams("Should not persist", 1))),
        "storage.quotaExceeded",
      );
    });

    expect(workspace.db.getSaveStatus()).toMatchObject({
      status: "error",
      errorCode: "storage.quotaExceeded",
    });
    expect(await jobTitles(workspace)).toEqual(["Baseline"]);
    const afterFailure = (await workspace.store.getRawRecord(FALLBACK_DATABASE_ID))!;
    expect(afterFailure.updatedAt).toBe(before.updatedAt);
    expect(sameBytes(new Uint8Array(afterFailure.dbBytes), beforeBytes)).toBe(true);
    expect(jobTitlesFromBytes(new Uint8Array(afterFailure.dbBytes))).toEqual(["Baseline"]);

    await workspace.db.run(JOB_INSERT_SQL, jobParams("Retry after prefs failure", 1));
    expect(workspace.db.getSaveStatus().status).toBe("saved");
    workspace.idb.close();
    const reopened = await open({ factory: workspace.factory });
    expect(await jobTitles(reopened)).toEqual(["Baseline", "Retry after prefs failure"]);
  });

  it("rolls back SQL work and maps non-quota storage failures to storage.writeFailed", async () => {
    const workspace = await open();
    await workspace.db.run(JOB_INSERT_SQL, jobParams("Baseline", 0));
    const before = (await workspace.store.getRawRecord(FALLBACK_DATABASE_ID))!;
    const beforeBytes = new Uint8Array(before.dbBytes);

    await withFailingPut(
      "datasets",
      () => new Error("disk broken"),
      async () => {
        await expectBrowserError(
          workspace.db.mutate((tx) => tx.run(JOB_INSERT_SQL, jobParams("Rejected write", 1))),
          "storage.writeFailed",
        );
      },
    );
    expect(workspace.db.getSaveStatus()).toMatchObject({
      status: "error",
      errorCode: "storage.writeFailed",
    });
    expect(await jobTitles(workspace)).toEqual(["Baseline"]);

    await expectBrowserError(
      workspace.db.mutate(async (tx) => {
        await tx.run(JOB_INSERT_SQL, jobParams("Rolled back by SQL failure", 1));
        throw new Error("business rule failed");
      }),
      "storage.writeFailed",
    );
    expect(workspace.db.getSaveStatus()).toMatchObject({
      status: "error",
      errorCode: "storage.writeFailed",
    });
    expect(await jobTitles(workspace)).toEqual(["Baseline"]);

    await expectBrowserError(
      workspace.db.mutate(() => {
        throw new BrowserError("dataset.invalidName", { detail: "typed failure" });
      }),
      "dataset.invalidName",
    );
    expect(workspace.db.getSaveStatus()).toMatchObject({
      status: "error",
      errorCode: "dataset.invalidName",
    });
    expect(await jobTitles(workspace)).toEqual(["Baseline"]);

    const afterFailures = (await workspace.store.getRawRecord(FALLBACK_DATABASE_ID))!;
    expect(afterFailures.updatedAt).toBe(before.updatedAt);
    expect(sameBytes(new Uint8Array(afterFailures.dbBytes), beforeBytes)).toBe(true);

    await workspace.db.run(JOB_INSERT_SQL, jobParams("Recovered", 1));
    expect(await jobTitles(workspace)).toEqual(["Baseline", "Recovered"]);
    expect(workspace.db.getSaveStatus().status).toBe("saved");
  });
});
