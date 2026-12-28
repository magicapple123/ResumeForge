// SPDX-License-Identifier: Apache-2.0
import "fake-indexeddb/auto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { BACKUP_FORMAT, DESKTOP_CONTRACT } from "../contract";
import { BrowserError } from "../errors";
import { utf8Bytes } from "../hash";
import { buildCollectionPackage, buildSinglePackage } from "../../test/backupPackages";
import {
  buildBasicDataset,
  countContractTables,
  JOB_INSERT_SQL,
  jobParams,
  withTemplateDb,
  type BasicDataset,
} from "../../test/desktopFixture";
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
import { rewriteManifest, rewriteZip } from "../../test/zip";
import type { SqlEngine } from "../sqlite";

let engine: SqlEngine;
let template: Uint8Array;
let basic: BasicDataset;
let second: BasicDataset;
let validPackage: Uint8Array;
let collectionBase: Uint8Array;
let workspace: Workspace;
let baseline: StoreSnapshot;
const SECOND_ID = "abcdef0123456789";

beforeAll(async () => {
  engine = await testEngine();
  template = await emptyTemplate();
  basic = await buildBasicDataset(engine, template, { jobCount: 2, assetNames: ["readme.txt"] });
  second = await buildBasicDataset(engine, template, { jobCount: 1 });
  validPackage = await buildSinglePackage({
    dbBytes: basic.dbBytes,
    tables: basic.tables,
    assets: basic.assets,
    format: 1,
  });
  collectionBase = await buildCollectionPackage({
    format: 4,
    datasets: [
      {
        id: "main",
        name: "Manifest Main",
        dbBytes: basic.dbBytes,
        tables: basic.tables,
        assets: basic.assets,
      },
      { id: SECOND_ID, name: "Manifest Second", dbBytes: second.dbBytes, tables: second.tables },
    ],
    activeId: "main",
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

async function rejectSingle(
  mutate: (manifest: Record<string, unknown>) => void,
  code: string,
): Promise<BrowserError> {
  const bytes = await rewriteManifest(validPackage, mutate);
  return expectBrowserError(importBytes(workspace, bytes), code);
}

describe("manifest header validation", () => {
  it("rejects a missing, non-integer or zero format", async () => {
    const cases: ((manifest: Record<string, unknown>) => void)[] = [
      (m) => {
        delete m.format;
      },
      (m) => {
        m.format = 0;
      },
      (m) => {
        m.format = 1.5;
      },
      (m) => {
        m.format = "7";
      },
      (m) => {
        m.format = null;
      },
    ];
    for (const mutate of cases) await rejectSingle(mutate, "backup.invalidManifest");
  });

  it("rejects a future format without modifying data and reports the supported range", async () => {
    const error = await rejectSingle((manifest) => {
      manifest.format = BACKUP_FORMAT.current + 1;
    }, "backup.unsupportedVersion");
    expect(error.params).toMatchObject({
      format: BACKUP_FORMAT.current + 1,
      maxFormat: BACKUP_FORMAT.current,
    });
  });

  it("rejects missing or non-boolean api_key_included values", async () => {
    const values: unknown[] = [undefined, "false", "true", 0, 1, null, {}];
    for (const value of values) {
      const error = await rejectSingle((manifest) => {
        if (value === undefined) delete manifest.api_key_included;
        else manifest.api_key_included = value;
      }, "backup.invalidManifest");
      expect(error.detail).toContain("api_key_included");
    }
  });

  it("rejects invalid type, tables and datasets fields", async () => {
    const cases: [(manifest: Record<string, unknown>) => void, string][] = [
      [
        (m) => {
          delete m.type;
        },
        "backup.invalidManifest",
      ],
      [
        (m) => {
          m.type = "archive";
        },
        "backup.invalidManifest",
      ],
      [
        (m) => {
          m.tables = { job: -1 };
        },
        "backup.invalidManifest",
      ],
      [
        (m) => {
          m.tables = { job: "2" };
        },
        "backup.invalidManifest",
      ],
      [
        (m) => {
          m.tables = [];
        },
        "backup.invalidManifest",
      ],
      [
        (m) => {
          m.datasets = "not-an-array";
        },
        "backup.invalidManifest",
      ],
      [
        (m) => {
          m.datasets = ["not-an-object"];
        },
        "backup.invalidManifest",
      ],
    ];
    for (const [mutate, code] of cases) await rejectSingle(mutate, code);
  });

  it("rejects a package with a missing, malformed or non-object manifest", async () => {
    const noManifest = await rewriteZip(validPackage, { remove: ["manifest.json"] });
    await expectBrowserError(importBytes(workspace, noManifest), "backup.invalidManifest");
    const brokenJson = await rewriteZip(validPackage, {
      replace: { "manifest.json": "{not-json" },
    });
    await expectBrowserError(importBytes(workspace, brokenJson), "backup.invalidManifest");
    const arrayJson = await rewriteZip(validPackage, { replace: { "manifest.json": "[]" } });
    await expectBrowserError(importBytes(workspace, arrayJson), "backup.invalidManifest");
  });

  it("rejects invalid collection headers and entries", async () => {
    const future = await rewriteManifest(collectionBase, (m) => {
      m.format = BACKUP_FORMAT.current + 1;
    });
    const futureError = await expectBrowserError(
      importBytes(workspace, future),
      "backup.unsupportedVersion",
    );
    expect(futureError.params).toMatchObject({ format: BACKUP_FORMAT.current + 1 });
    await expectBrowserError(
      importBytes(
        workspace,
        await rewriteManifest(collectionBase, (m) => {
          m.format = 3;
        }),
      ),
      "backup.invalidManifest",
    );
    // A collection manifest retyped as a single package is routed to the single parser, which fails closed on the missing root database.
    await expectBrowserError(
      importBytes(
        workspace,
        await rewriteManifest(collectionBase, (m) => {
          m.type = "dataset";
        }),
      ),
      "backup.missingDatabase",
    );
    await expectBrowserError(
      importBytes(
        workspace,
        await rewriteManifest(collectionBase, (m) => {
          m.api_key_included = "false";
        }),
      ),
      "backup.invalidManifest",
    );
    await expectBrowserError(
      importBytes(
        workspace,
        await rewriteManifest(collectionBase, (m) => {
          (m.datasets as Record<string, unknown>[])[0].file = "datasets/other.zip";
        }),
      ),
      "backup.invalidManifest",
    );
    const missingInner = await rewriteZip(collectionBase, { remove: ["datasets/main.zip"] });
    await expectBrowserError(importBytes(workspace, missingInner), "backup.invalidManifest");
    const duplicate = await buildCollectionPackage({
      format: 4,
      datasets: [
        { id: "main", name: "Dup One", dbBytes: basic.dbBytes, tables: basic.tables },
        { id: "main", name: "Dup Two", dbBytes: basic.dbBytes, tables: basic.tables },
      ],
    });
    await expectBrowserError(importBytes(workspace, duplicate), "backup.invalidManifest");
    const badSha = await rewriteManifest(collectionBase, (m) => {
      (m.datasets as Record<string, unknown>[])[0].sha256 = "0".repeat(64);
    });
    await expectBrowserError(importBytes(workspace, badSha), "backup.invalidManifest");
  });
});

describe("row count and schema validation", () => {
  it("rejects row-count mismatches for known and unknown tables", async () => {
    const known = await rejectSingle((m) => {
      m.tables = { ...(m.tables as Record<string, number>), job: basic.tables.job + 1 };
    }, "backup.rowMismatch");
    expect(known.params).toMatchObject({ table: "job" });
    const unknown = await rejectSingle((m) => {
      m.tables = { ...(m.tables as Record<string, number>), ghost_table: 1 };
    }, "backup.rowMismatch");
    expect(unknown.params).toMatchObject({ table: "ghost_table" });
  });

  it("rejects a manifest alembic_revision that disagrees with the database", async () => {
    const error = await rejectSingle((m) => {
      m.alembic_revision = "0000_old_revision";
    }, "backup.rowMismatch");
    expect(error.detail).toContain("alembic_revision");
  });

  it("rejects a collection entry whose table counts disagree with the inner database", async () => {
    const bytes = await rewriteManifest(collectionBase, (m) => {
      const entry = (m.datasets as Record<string, unknown>[])[0];
      entry.tables = { ...(entry.tables as Record<string, number>), job: basic.tables.job + 1 };
    });
    const error = await expectBrowserError(importBytes(workspace, bytes), "backup.rowMismatch");
    expect(error.params).toMatchObject({ table: "job" });
  });

  it("rejects missing, corrupt and wrong-schema databases", async () => {
    const missingDb = await rewriteZip(validPackage, { remove: ["resume_forge.db"] });
    await expectBrowserError(importBytes(workspace, missingDb), "backup.missingDatabase");
    const corruptDb = await rewriteZip(validPackage, {
      replace: { "resume_forge.db": utf8Bytes("not a sqlite database") },
    });
    await expectBrowserError(importBytes(workspace, corruptDb), "backup.integrity");

    const oldRevisionDb = withTemplateDb(engine, template, (conn) => {
      conn.run("UPDATE alembic_version SET version_num = '0000_old_revision'");
    });
    const oldRevisionPkg = await buildSinglePackage({
      dbBytes: oldRevisionDb,
      tables: countContractTables(engine, oldRevisionDb),
      format: 1,
    });
    await expectBrowserError(importBytes(workspace, oldRevisionPkg), "backup.unsupportedSchema");

    const oldEpochDb = withTemplateDb(engine, template, (conn) => {
      conn.run("UPDATE app_schema_epoch SET epoch = 1");
    });
    const oldEpochPkg = await buildSinglePackage({
      dbBytes: oldEpochDb,
      tables: countContractTables(engine, oldEpochDb),
      format: 1,
    });
    await expectBrowserError(importBytes(workspace, oldEpochPkg), "backup.unsupportedSchema");

    const extraTableDb = withTemplateDb(engine, template, (conn) => {
      conn.exec("CREATE TABLE intruder_table (id INTEGER PRIMARY KEY)");
    });
    const extraTablePkg = await buildSinglePackage({
      dbBytes: extraTableDb,
      tables: countContractTables(engine, extraTableDb),
      format: 1,
    });
    await expectBrowserError(importBytes(workspace, extraTablePkg), "backup.unsupportedSchema");
  });
});

describe("schema contract guards", () => {
  it("keeps the frozen schema identifiers used by fixtures", () => {
    expect(DESKTOP_CONTRACT.schemaEpoch).toBe(2);
    expect(BACKUP_FORMAT.current).toBe(DESKTOP_CONTRACT.desktopBackupFormatVersion);
  });
});
