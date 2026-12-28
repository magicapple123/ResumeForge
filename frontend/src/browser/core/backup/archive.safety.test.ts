// SPDX-License-Identifier: Apache-2.0
import "fake-indexeddb/auto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MAX_ARCHIVE_MEMBERS } from "../contract";
import { inspectBackupBytes } from "./inspect";
import { utf8Bytes } from "../hash";
import type { SqlEngine } from "../sqlite";
import { buildSinglePackage } from "../../test/backupPackages";
import { buildBasicDataset, JOB_INSERT_SQL, jobParams } from "../../test/desktopFixture";
import {
  closeConnection,
  emptyTemplate,
  expectBrowserError,
  importBytes,
  openWorkspace,
  snapshotStore,
  testEngine,
  type StoreSnapshot,
  type Workspace,
} from "../../test/env";
import { buildRawZip, crc32, rezipRaw } from "../../test/zip";

let engine: SqlEngine;
let template: Uint8Array;
let validPackage: Uint8Array;
let basicRowCount: number;
let workspace: Workspace;
let baseline: StoreSnapshot;

beforeAll(async () => {
  engine = await testEngine();
  template = await emptyTemplate();
  const basic = await buildBasicDataset(engine, template, {
    jobCount: 2,
    assetNames: ["readme.txt"],
  });
  basicRowCount = Object.values(basic.tables).reduce((sum, value) => sum + value, 0);
  validPackage = await buildSinglePackage({
    dbBytes: basic.dbBytes,
    tables: basic.tables,
    assets: basic.assets,
    format: 1,
  });
  workspace = await openWorkspace({ engine, template });
  await workspace.db.run(JOB_INSERT_SQL, jobParams("Existing baseline", 0));
  baseline = await snapshotStore(workspace.store);
});

afterEach(async () => {
  expect(await snapshotStore(workspace.store)).toEqual(baseline);
});

afterAll(() => {
  closeConnection(workspace);
});

describe("ZIP preflight safety", () => {
  it("accepts a well-formed raw archive as a positive control", async () => {
    const raw = await rezipRaw(validPackage);
    const prepared = await inspectBackupBytes(raw, engine);
    expect(prepared.shape).toBe("single");
    expect(prepared.datasets).toHaveLength(1);
    expect(prepared.datasets[0].rowCount).toBe(basicRowCount);
  });

  const unsafeMembers: [string, string][] = [
    ["parent traversal", "../evil.txt"],
    ["nested traversal", "nested/../../evil.txt"],
    ["absolute POSIX path", "/abs.txt"],
    ["Windows drive path", "C:/evil.txt"],
    ["backslash path", "dir\\evil.txt"],
    ["dot segment", "./dot.txt"],
    ["empty segment", "nested//evil.txt"],
    ["bare dot name", "."],
    ["bare dotdot name", ".."],
    ["reserved device name", "CON"],
    ["reserved device alias with extension", "aux.txt"],
    ["hidden filename", ".hidden"],
    ["trailing dot", "trailing-dot."],
    ["trailing space", "trailing-space "],
    ["colon in filename", "bad:name.txt"],
    ["control character", "bad\u0001name.txt"],
    ["segment over 255 bytes", "a".repeat(256) + ".txt"],
  ];

  it.each(unsafeMembers)(
    "rejects a %s member without touching stored data",
    async (_label, memberName) => {
      const bytes = await rezipRaw(validPackage, {
        extras: [{ name: memberName, data: utf8Bytes("hostile") }],
      });
      const error = await expectBrowserError(importBytes(workspace, bytes), "backup.unsafePath");
      expect(error.code).toBe("backup.unsafePath");
    },
  );

  it("rejects exact duplicate members", async () => {
    const bytes = await rezipRaw(validPackage, {
      extras: [
        { name: "custom/dup.txt", data: utf8Bytes("first") },
        { name: "custom/dup.txt", data: utf8Bytes("second") },
      ],
    });
    const error = await expectBrowserError(importBytes(workspace, bytes), "backup.unsafePath");
    expect(error.detail).toContain("duplicate");
  });

  it("rejects case-insensitive member aliases", async () => {
    const bytes = await rezipRaw(validPackage, {
      extras: [
        { name: "custom/Note.txt", data: utf8Bytes("upper") },
        { name: "custom/note.TXT", data: utf8Bytes("lower") },
      ],
    });
    const error = await expectBrowserError(importBytes(workspace, bytes), "backup.unsafePath");
    expect(error.detail).toContain("duplicate");
  });

  it("rejects Unicode-normalization aliases", async () => {
    const bytes = await rezipRaw(validPackage, {
      extras: [
        { name: "custom/caf\u00e9.txt", data: utf8Bytes("nfc") },
        { name: "custom/cafe\u0301.txt", data: utf8Bytes("nfd") },
      ],
    });
    const error = await expectBrowserError(importBytes(workspace, bytes), "backup.unsafePath");
    expect(error.detail).toContain("duplicate");
  });

  it("rejects a duplicate of an existing member", async () => {
    const bytes = await rezipRaw(validPackage, {
      extras: [{ name: "manifest.json", data: utf8Bytes("{}") }],
    });
    const error = await expectBrowserError(importBytes(workspace, bytes), "backup.unsafePath");
    expect(error.detail).toContain("duplicate");
  });

  it("rejects members with the encryption flag set", async () => {
    const bytes = await rezipRaw(validPackage, {
      transform: (name, data) =>
        name === "manifest.json" ? { name, data, flags: 0x0801 } : { name, data },
    });
    const error = await expectBrowserError(importBytes(workspace, bytes), "backup.unsafePath");
    expect(error.detail).toBe("encrypted member");
  });
});

describe("corrupt archives", () => {
  it("rejects empty and non-ZIP input", async () => {
    await expectBrowserError(importBytes(workspace, new Uint8Array(0)), "backup.invalidArchive");
    await expectBrowserError(
      importBytes(workspace, utf8Bytes("not a zip archive at all")),
      "backup.invalidArchive",
    );
  });

  it("rejects truncated archives", async () => {
    const truncated = validPackage.slice(0, validPackage.byteLength - 25);
    const error = await expectBrowserError(
      importBytes(workspace, truncated),
      "backup.invalidArchive",
    );
    expect(error.code).toBe("backup.invalidArchive");
  });

  it("rejects archives with a CRC mismatch", async () => {
    const bytes = await rezipRaw(validPackage, {
      transform: (name, data) =>
        name === "manifest.json" ? { name, data, crc32: crc32(data) ^ 1 } : { name, data },
    });
    const error = await expectBrowserError(importBytes(workspace, bytes), "backup.invalidArchive");
    expect(error.code).toBe("backup.invalidArchive");
  });

  it("rejects a declared member size that disagrees with the data", async () => {
    const bytes = await rezipRaw(validPackage, {
      transform: (name, data) =>
        name === "manifest.json"
          ? { name, data, declaredUncompressedSize: data.byteLength + 7 }
          : { name, data },
    });
    const error = await expectBrowserError(importBytes(workspace, bytes), "backup.invalidArchive");
    expect(error.code).toBe("backup.invalidArchive");
  });
});

describe("archive limits", () => {
  it("rejects archives above the member count limit", async () => {
    const entries = Array.from({ length: MAX_ARCHIVE_MEMBERS + 1 }, (_, index) => ({
      name: `bulk/${index}.txt`,
      data: new Uint8Array(0),
    }));
    const bytes = buildRawZip(entries);
    const error = await expectBrowserError(importBytes(workspace, bytes), "backup.limitExceeded");
    expect(error.params).toMatchObject({ limit: "members" });
  });

  it("rejects archives whose declared uncompressed total exceeds the limit", async () => {
    const bytes = await rezipRaw(validPackage, {
      transform: (name, data) =>
        name === "manifest.json"
          ? { name, data, declaredUncompressedSize: 0xffffffff }
          : { name, data },
    });
    const error = await expectBrowserError(importBytes(workspace, bytes), "backup.limitExceeded");
    expect(error.params).toMatchObject({ limit: "uncompressed" });
  });
});

describe("import fail-closed guard", () => {
  it("keeps the existing workspace untouched when a hostile package is rejected mid-import", async () => {
    const corrupt = validPackage.slice(0, validPackage.byteLength - 40);
    await expectBrowserError(
      importBytes(workspace, corrupt, { mode: "replace", replaceDatasetId: "main" }),
      "backup.invalidArchive",
    );
    expect(await workspace.db.all("SELECT title FROM job")).toHaveLength(1);
    expect(await workspace.store.listDatasets()).toHaveLength(1);
    expect(await workspace.store.listRecoveryPoints()).toHaveLength(0);
  });
});
