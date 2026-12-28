// SPDX-License-Identifier: Apache-2.0
import "fake-indexeddb/auto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { BrowserError } from "../errors";
import { sha256Hex, utf8Bytes } from "../hash";
import { inspectBackupBytes } from "./inspect";
import { buildCollectionPackage, buildSinglePackage } from "../../test/backupPackages";
import {
  buildBasicDataset,
  JOB_INSERT_SQL,
  jobParams,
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

async function globalPackage(
  options: {
    globals?: Map<string, Uint8Array>;
    format?: number;
    modifyManifest?: (manifest: Record<string, unknown>) => void;
  } = {},
): Promise<Uint8Array> {
  const globals = options.globals ?? (await validGlobalMap());
  return buildSinglePackage({
    dbBytes: basic.dbBytes,
    tables: basic.tables,
    format: options.format ?? 7,
    globals,
    modifyManifest: options.modifyManifest,
  });
}

const GLOBAL_FONT_NAME = "global-font.woff2";
const GLOBAL_FONT_BYTES = utf8Bytes("synthetic global font bytes");

async function validGlobalMap(): Promise<Map<string, Uint8Array>> {
  const fontSha = await sha256Hex(GLOBAL_FONT_BYTES);
  return new Map<string, Uint8Array>([
    [
      "global_llm.json",
      utf8Bytes(
        JSON.stringify({
          format: 1,
          profiles: [{ name: "Alpha", provider: "demo", model: "demo", api_key: "" }],
        }),
      ),
    ],
    [
      "global_services.json",
      utf8Bytes(
        JSON.stringify({
          format: 1,
          services: {
            web_search: { provider: "demo" },
            network: { proxy_url: "http://127.0.0.1:7890" },
          },
        }),
      ),
    ],
    [
      "global_assets.json",
      utf8Bytes(
        JSON.stringify({
          version: 1,
          fonts: [
            { name: GLOBAL_FONT_NAME, size_bytes: GLOBAL_FONT_BYTES.byteLength, sha256: fontSha },
          ],
        }),
      ),
    ],
    [`fonts/${GLOBAL_FONT_NAME}`, GLOBAL_FONT_BYTES],
  ]);
}

describe("asset manifest validation", () => {
  async function rejectAssets(
    mutate: (manifest: Record<string, unknown>) => void,
    code = "backup.assetMismatch",
  ): Promise<BrowserError> {
    return rejectSingle(mutate, code);
  }

  it("rejects a tampered asset file, digest, size or declared presence", async () => {
    const tamperedFile = await rewriteZip(validPackage, {
      replace: { "user_files/readme.txt": utf8Bytes("tampered bytes") },
    });
    const tamperedError = await expectBrowserError(
      importBytes(workspace, tamperedFile),
      "backup.assetMismatch",
    );
    expect(tamperedError.params).toMatchObject({ name: "user_files/readme.txt" });

    const badSha = await rejectAssets((m) => {
      (m.asset_manifest as { user_files: Record<string, unknown>[] }).user_files[0].sha256 =
        "0".repeat(64);
    });
    expect(badSha.params).toMatchObject({ name: "user_files/readme.txt" });

    await rejectAssets((m) => {
      (m.asset_manifest as { user_files: Record<string, unknown>[] }).user_files[0].size_bytes =
        999;
    });

    const ghost = await rejectAssets((m) => {
      (m.asset_manifest as { user_files: Record<string, unknown>[] }).user_files.push({
        name: "ghost.txt",
        size_bytes: 1,
        sha256: "0".repeat(64),
      });
    });
    expect(ghost.params).toMatchObject({ name: "user_files/ghost.txt" });

    const warned = await rejectAssets((m) => {
      (m.asset_manifest as Record<string, unknown>).user_files_missing = ["ghost.txt"];
    });
    expect(warned.params).toMatchObject({ count: 1 });
    await rejectAssets((m) => {
      (m.asset_manifest as Record<string, unknown>).user_files_mismatched = ["readme.txt"];
    });
  });

  it("rejects malformed, unsafe or duplicated asset manifest sections", async () => {
    const cases: [(manifest: Record<string, unknown>) => void, string][] = [
      [
        (m) => {
          (m.asset_manifest as Record<string, unknown>).manifest_version = 2;
        },
        "backup.invalidManifest",
      ],
      [
        (m) => {
          (m.asset_manifest as Record<string, unknown>).future_bucket = [];
        },
        "backup.invalidManifest",
      ],
      [
        (m) => {
          (m.asset_manifest as Record<string, unknown>).user_files = "none";
        },
        "backup.invalidManifest",
      ],
      [
        (m) => {
          (m.asset_manifest as { user_files: unknown[] }).user_files.push("bad-entry");
        },
        "backup.invalidManifest",
      ],
      [
        (m) => {
          (m.asset_manifest as { user_files: Record<string, unknown>[] }).user_files[0].sha256 =
            "not-a-hash";
        },
        "backup.invalidManifest",
      ],
      [
        (m) => {
          (m.asset_manifest as { user_files: Record<string, unknown>[] }).user_files[0].name =
            "../evil.txt";
        },
        "backup.unsafePath",
      ],
      [
        (m) => {
          const entry = (m.asset_manifest as { user_files: Record<string, unknown>[] })
            .user_files[0];
          (m.asset_manifest as { user_files: Record<string, unknown>[] }).user_files.push({
            ...entry,
            name: "README.TXT",
          });
        },
        "backup.invalidManifest",
      ],
    ];
    for (const [mutate, code] of cases) await rejectAssets(mutate, code);
  });

  it("keeps undeclared user_files members as extras and tolerates missing-at-import notes", async () => {
    const noteBytes = await rewriteManifest(validPackage, (m) => {
      (m.asset_manifest as Record<string, unknown>).user_files_missing_at_import = ["ghost.txt"];
    });
    const prepared = await inspectBackupBytes(noteBytes, engine);
    expect(prepared.datasets[0].assetCount).toBe(1);
    expect(prepared.warnings).toContain("assets_missing_at_import");
    const extraBytes = await rewriteZip(validPackage, {
      add: { "user_files/undeclared.bin": utf8Bytes("extra bytes") },
    });
    const withExtra = await inspectBackupBytes(extraBytes, engine);
    expect(withExtra.datasets[0].assetCount).toBe(1);
    expect(withExtra.extras.map((item) => item.path)).toContain("user_files/undeclared.bin");
    expect(withExtra.warnings).toContain("unknown_members_preserved");
  });

  it("rejects a collection entry whose outer asset manifest disagrees", async () => {
    const bytes = await rewriteManifest(collectionBase, (m) => {
      const entry = (m.datasets as Record<string, unknown>[])[0];
      (entry.asset_manifest as { user_files: Record<string, unknown>[] }).user_files[0].sha256 =
        "0".repeat(64);
    });
    const error = await expectBrowserError(importBytes(workspace, bytes), "backup.assetMismatch");
    expect(error.params).toMatchObject({ name: "user_files/readme.txt" });
  });
});

describe("global manifest and member validation", () => {
  it("rejects unsupported global member format versions", async () => {
    const assets = await validGlobalMap();
    assets.set("global_assets.json", utf8Bytes(JSON.stringify({ version: 2, fonts: [] })));
    const assetsError = await expectBrowserError(
      importBytes(
        workspace,
        await globalPackage({
          globals: assets,
          modifyManifest: (m) => {
            m.global_assets = { version: 1, fonts: 0 };
          },
        }),
      ),
      "backup.unsupportedVersion",
    );
    expect(assetsError.params).toMatchObject({ format: 6 });

    const services = await validGlobalMap();
    services.set("global_services.json", utf8Bytes(JSON.stringify({ format: 2, services: {} })));
    const servicesError = await expectBrowserError(
      importBytes(workspace, await globalPackage({ globals: services })),
      "backup.unsupportedVersion",
    );
    expect(servicesError.params).toMatchObject({ format: 7 });

    const llm = await validGlobalMap();
    llm.set("global_llm.json", utf8Bytes(JSON.stringify({ format: 3, profiles: [] })));
    const llmError = await expectBrowserError(
      importBytes(workspace, await globalPackage({ globals: llm })),
      "backup.unsupportedVersion",
    );
    expect(llmError.params).toMatchObject({ format: 5 });
  });

  it("rejects unsupported global summary versions in the manifest", async () => {
    const assetsError = await expectBrowserError(
      importBytes(
        workspace,
        await globalPackage({
          modifyManifest: (m) => {
            m.global_assets = { version: 2, fonts: 1 };
          },
        }),
      ),
      "backup.unsupportedVersion",
    );
    expect(assetsError.params).toMatchObject({ format: 6 });
    const servicesError = await expectBrowserError(
      importBytes(
        workspace,
        await globalPackage({
          modifyManifest: (m) => {
            m.global_services = { version: 2, sections: 2 };
          },
        }),
      ),
      "backup.unsupportedVersion",
    );
    expect(servicesError.params).toMatchObject({ format: 7 });
  });

  it("rejects global member count mismatches and missing declared fonts", async () => {
    const llmMismatch = await expectBrowserError(
      importBytes(
        workspace,
        await globalPackage({
          modifyManifest: (m) => {
            m.global_llm = { profiles: 2 };
          },
        }),
      ),
      "backup.invalidManifest",
    );
    expect(llmMismatch.detail).toContain("global_llm count mismatch");
    const servicesMismatch = await expectBrowserError(
      importBytes(
        workspace,
        await globalPackage({
          modifyManifest: (m) => {
            (m.global_services as Record<string, unknown>).sections = 3;
          },
        }),
      ),
      "backup.invalidManifest",
    );
    expect(servicesMismatch.detail).toContain("global_services count mismatch");
    const assetsMismatch = await expectBrowserError(
      importBytes(
        workspace,
        await globalPackage({
          modifyManifest: (m) => {
            (m.global_assets as Record<string, unknown>).fonts = 2;
          },
        }),
      ),
      "backup.invalidManifest",
    );
    expect(assetsMismatch.detail).toContain("global_assets count mismatch");
    const noFont = await validGlobalMap();
    noFont.delete(`fonts/${GLOBAL_FONT_NAME}`);
    const fontError = await expectBrowserError(
      importBytes(workspace, await globalPackage({ globals: noFont })),
      "backup.assetMismatch",
    );
    expect(fontError.params).toMatchObject({ name: `fonts/${GLOBAL_FONT_NAME}` });
  });

  it("rejects malformed global JSON and non-object summaries", async () => {
    const brokenServices = await validGlobalMap();
    brokenServices.set("global_services.json", utf8Bytes("{broken"));
    await expectBrowserError(
      importBytes(workspace, await globalPackage({ globals: brokenServices })),
      "backup.invalidManifest",
    );
    const brokenLlm = await validGlobalMap();
    brokenLlm.set("global_llm.json", utf8Bytes("[1,2,3]"));
    await expectBrowserError(
      importBytes(workspace, await globalPackage({ globals: brokenLlm })),
      "backup.invalidManifest",
    );
    await expectBrowserError(
      importBytes(
        workspace,
        await globalPackage({
          modifyManifest: (m) => {
            m.global_services = [];
          },
        }),
      ),
      "backup.invalidManifest",
    );
  });
});
