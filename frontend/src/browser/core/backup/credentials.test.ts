// SPDX-License-Identifier: Apache-2.0
import "fake-indexeddb/auto";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { DESKTOP_CONTRACT } from "../contract";
import { utf8Bytes, utf8Text } from "../hash";
import { idbGetAll } from "../idb";
import type { ArchiveExtraRecord, AssetRecord, DatasetRecord, GlobalRecord } from "../model";
import { openSqlite, type SqlEngine } from "../sqlite";
import { buildSinglePackage } from "../../test/backupPackages";
import {
  buildBasicDataset,
  buildLeakyDatabase,
  buildRichFixture,
  countContractTables,
  FIXTURE_SECRETS,
  fixtureGlobalMembers,
  JOB_INSERT_SQL,
  jobParams,
  queryAll,
  type RichFixture,
} from "../../test/desktopFixture";
import {
  closeConnection,
  emptyTemplate,
  expectBrowserError,
  importBytes,
  openWorkspace,
  snapshotStore,
  testEngine,
  type Workspace,
} from "../../test/env";
import {
  readZipBytes,
  readZipJson,
  rewriteManifest,
  zipContains,
  zipFileNames,
} from "../../test/zip";
import { buildBrowserBackup } from "./export";
import { assertNoResidualSecrets, collectDatabaseSecrets, sanitizeGlobalMembers } from "./sanitize";

interface AsrProfile {
  name?: string;
  model?: string;
  api_key?: string;
  config?: Record<string, unknown>;
}
interface ServiceBlock {
  provider?: string;
  deepseek_api_key?: string;
  tavily_api_key?: string;
  proxy_mode?: string;
  proxy_url?: string;
  proxy_username?: string;
  proxy_password?: string;
  trust_system_certs?: boolean;
  enabled?: boolean;
  profiles?: AsrProfile[];
}
interface GlobalServicesJson {
  format: number;
  services: Record<string, ServiceBlock>;
}

const SECRETS = Object.values(FIXTURE_SECRETS);
const ALL_GLOBAL_SECRETS = [
  FIXTURE_SECRETS.globalLlmKey,
  FIXTURE_SECRETS.globalConfigKey,
  FIXTURE_SECRETS.webDeepseekKey,
  FIXTURE_SECRETS.webTavilyKey,
  FIXTURE_SECRETS.proxyPassword,
  FIXTURE_SECRETS.asrProfileKey,
  FIXTURE_SECRETS.asrConfigKey,
];

let engine: SqlEngine;
let template: Uint8Array;
let fixture: RichFixture;
let exported: Awaited<ReturnType<typeof buildBrowserBackup>>;
const opened: Workspace[] = [];

beforeAll(async () => {
  engine = await testEngine();
  template = await emptyTemplate();
  fixture = await buildRichFixture(engine, template);
  exported = await buildBrowserBackup(fixture.source, engine, {
    now: new Date("2026-12-28T12:00:00.000Z"),
  });
});

afterEach(() => {
  while (opened.length > 0) closeConnection(opened.pop()!);
});

async function open(): Promise<Workspace> {
  const workspace = await openWorkspace({ engine, template });
  opened.push(workspace);
  return workspace;
}

function secretGlobalsWithExtras(): Promise<Map<string, Uint8Array>> {
  return fixtureGlobalMembers();
}

async function findStoredSecrets(workspace: Workspace): Promise<string[]> {
  const chunks: Uint8Array[] = [];
  for (const record of await idbGetAll<DatasetRecord>(workspace.store.idb, "datasets"))
    chunks.push(new Uint8Array(record.dbBytes));
  for (const record of await idbGetAll<AssetRecord>(workspace.store.idb, "assets"))
    chunks.push(new Uint8Array(record.bytes));
  for (const record of await idbGetAll<GlobalRecord>(workspace.store.idb, "globals"))
    chunks.push(new Uint8Array(record.bytes));
  for (const record of await idbGetAll<ArchiveExtraRecord>(workspace.store.idb, "extras"))
    chunks.push(new Uint8Array(record.bytes));
  const texts = chunks.map((chunk) => new TextDecoder("latin1").decode(chunk));
  return SECRETS.filter((secret) => texts.some((text) => text.includes(secret)));
}

function collectRootSecrets(): string[] {
  const conn = openSqlite(engine, fixture.rootDbBytes);
  try {
    return collectDatabaseSecrets(conn);
  } finally {
    conn.close();
  }
}

describe("secret collection scope", () => {
  it("collects real credential columns but not generic mail_credential values like auth_type", () => {
    const secrets = collectRootSecrets();
    expect(secrets).toHaveLength(7);
    expect(secrets).toEqual(
      expect.arrayContaining([
        FIXTURE_SECRETS.recordKey,
        FIXTURE_SECRETS.settingLlmKey,
        FIXTURE_SECRETS.settingDeepseekKey,
        FIXTURE_SECRETS.settingTavilyKey,
        FIXTURE_SECRETS.settingAsrKey,
        FIXTURE_SECRETS.mailCiphertext,
      ]),
    );
    expect(secrets).not.toContain("password");
    expect(secrets).not.toContain("plain");
    expect(secrets).not.toContain("2026-12-28 09:05:00");
    expect(secrets).not.toContain("2026-12-28 09:00:00");
  });

  it("fails closed when a stripped global secret still appears in another global field", async () => {
    const members = await fixtureGlobalMembers();
    const llm = JSON.parse(utf8Text(members.get("global_llm.json")!)) as {
      profiles: Record<string, unknown>[];
    };
    llm.profiles[0].leaked_copy = llm.profiles[0].api_key;
    const dirty = new Map<string, Uint8Array>([
      ["global_llm.json", utf8Bytes(JSON.stringify(llm))],
    ]);
    const sanitized = sanitizeGlobalMembers(dirty);
    expect(sanitized.secrets).toContain(FIXTURE_SECRETS.globalLlmKey);
    expect(utf8Text(sanitized.files.get("global_llm.json")!)).toContain(
      FIXTURE_SECRETS.globalLlmKey,
    );
    const error = await expectBrowserError(
      Promise.resolve().then(() =>
        assertNoResidualSecrets(
          new Uint8Array(0),
          [...sanitized.files.values()].map((bytes) => utf8Text(bytes)),
          sanitized.secrets,
        ),
      ),
      "backup.secretResidual",
    );
    expect(error.detail).toContain("global config contains a stripped secret");
  });
});

describe("browser export credential stripping", () => {
  it("strips database and global credentials, marks mail accounts, and reports counts", async () => {
    const stripping = exported.credentialStripping;
    expect(stripping.apiKeyIncludedInSource).toBe(false);
    expect(stripping.apiKeysStripped).toBe(true);
    expect(stripping.databaseSecretsStripped).toBe(collectRootSecrets().length);
    expect(stripping.globalSecretsStripped).toBe(ALL_GLOBAL_SECRETS.length);
    expect(stripping.mailCredentialsRemoved).toBe(1);
    expect(stripping.mailAccountsMarkedReauth).toBe(1);
    expect(exported.warnings).toContain("credentials_stripped");
    expect(exported.incomplete).toBe(false);
    for (const secret of SECRETS) {
      expect(await zipContains(exported.bytes, secret)).toBe(false);
    }
  });

  it("clears database credential fields while keeping non-secret rows", async () => {
    const dbBytes = await readZipBytes(exported.bytes, "resume_forge.db");
    expect(
      queryAll<{ api_key: string }>(engine, dbBytes, "SELECT api_key FROM llm_config_record"),
    ).toEqual([{ api_key: "" }]);
    const settings = queryAll<{ key: string; value: string }>(
      engine,
      dbBytes,
      "SELECT key, value FROM app_setting ORDER BY key",
    );
    expect(settings.map((row) => row.key)).toEqual(["llm_config", "theme"]);
    expect(JSON.parse(settings[0].value)).toEqual({
      provider: "deepseek",
      model: "demo-model",
      base_url: "https://api.example.com/v1",
      api_key: "",
      temperature: 0.2,
    });
    expect(queryAll(engine, dbBytes, "SELECT COUNT(*) AS count FROM mail_credential")).toEqual([
      { count: 0 },
    ]);
    expect(
      queryAll(engine, dbBytes, "SELECT email_address, status, status_reason FROM mail_account"),
    ).toEqual([
      {
        email_address: "mailbox@example.com",
        status: DESKTOP_CONTRACT.mailReauthStatus,
        status_reason: DESKTOP_CONTRACT.mailReauthReason,
      },
    ]);
    expect(queryAll(engine, dbBytes, "SELECT COUNT(*) AS count FROM job")).toEqual([{ count: 3 }]);
    expect(queryAll(engine, dbBytes, "SELECT COUNT(*) AS count FROM user_file")).toEqual([
      { count: 1 },
    ]);
    expect(queryAll(engine, dbBytes, "SELECT COUNT(*) AS count FROM referral")).toEqual([
      { count: 1 },
    ]);
    expect(
      queryAll(engine, dbBytes, "SELECT COUNT(*) AS count FROM resume_export_artifact"),
    ).toEqual([{ count: 1 }]);
    expect(new TextDecoder("latin1").decode(dbBytes)).not.toContain(FIXTURE_SECRETS.recordKey);
  });

  it("clears global secret fields while preserving non-secret configuration", async () => {
    const llm = await readZipJson<{ active_profile: string; profiles: Record<string, unknown>[] }>(
      exported.bytes,
      "global_llm.json",
    );
    expect(llm.active_profile).toBe("demo-profile");
    expect(llm.profiles[0]).toMatchObject({
      name: "Demo Profile",
      model: "demo-model",
      api_key: "",
      keep_me: "preserved",
      config: { api_key: "", temperature: 0.2 },
    });
    const services = await readZipJson<GlobalServicesJson>(exported.bytes, "global_services.json");
    expect(services.format).toBe(1);
    expect(services.services.web_search).toMatchObject({
      provider: "demo",
      deepseek_api_key: "",
      tavily_api_key: "",
      enabled: true,
    });
    expect(services.services.network).toMatchObject({
      proxy_mode: "custom",
      proxy_url: "http://127.0.0.1:7890",
      proxy_username: "demo-user",
      proxy_password: "",
      trust_system_certs: false,
    });
    expect(services.services.asr_profiles.profiles![0]).toMatchObject({
      name: "Demo ASR",
      model: "asr-demo",
      api_key: "",
      config: { api_key: "", endpoint: "https://asr.example.com/v1" },
    });
    expect(await zipFileNames(exported.bytes)).toEqual(
      expect.arrayContaining([
        "global_llm.json",
        "global_services.json",
        "global_assets.json",
        "fonts/active.json",
        "fonts/demo-font.woff2",
      ]),
    );
  });

  it("refuses to build a package when a tracked secret remains in another database cell", async () => {
    const leakyDb = buildLeakyDatabase(engine, template);
    const record: DatasetRecord = {
      id: "main",
      name: "Leaky",
      createdAt: "2026-12-20T00:00:00.000Z",
      updatedAt: "2026-12-20T00:00:00.000Z",
      source: "desktop",
      schemaRevision: DESKTOP_CONTRACT.schemaRevision,
      schemaEpoch: DESKTOP_CONTRACT.schemaEpoch,
      backupFormat: 1,
      browserSchemaVersion: 2,
      dbBytes: leakyDb.slice().buffer,
      byteSize: leakyDb.byteLength,
      assetCount: 0,
    };
    const error = await expectBrowserError(
      buildBrowserBackup(
        {
          datasets: [{ record, assets: [] }],
          activeDatasetId: "main",
          globals: [],
          extras: [],
        },
        engine,
      ),
      "backup.secretResidual",
    );
    expect(error.detail).toContain("database bytes contain a stripped secret");
  });
});

describe("import credential stripping", () => {
  it("strips api_key_included credentials from a package and stores no residual secret", async () => {
    const secretPackage = await buildSinglePackage({
      dbBytes: fixture.rootDbBytes,
      tables: fixture.rootTables,
      format: 7,
      apiKeyIncluded: true,
      assets: fixture.rootAssets.map((asset) => ({
        category: asset.category,
        name: asset.name,
        bytes: new Uint8Array(asset.bytes),
      })),
      globals: await secretGlobalsWithExtras(),
      extras: { "custom/external-note.txt": "External archive member kept.\n" },
    });
    expect(await zipContains(secretPackage, FIXTURE_SECRETS.mailCiphertext)).toBe(true);
    expect(await zipContains(secretPackage, FIXTURE_SECRETS.globalLlmKey)).toBe(true);

    const workspace = await open();
    const { prepared, result } = await importBytes(
      workspace,
      secretPackage,
      { mode: "new" },
      new Date("2026-12-28T12:00:00.000Z"),
    );
    expect(prepared.credentialStripping).toMatchObject({
      apiKeyIncludedInSource: true,
      apiKeysStripped: true,
      databaseSecretsStripped: 7,
      globalSecretsStripped: 7,
      mailCredentialsRemoved: 1,
      mailAccountsMarkedReauth: 1,
    });
    expect(result.preview).toMatchObject({
      shape: "single",
      formatVersion: 7,
      datasetCount: 1,
      apiKeyIncludedInSource: true,
    });
    expect(result.imported[0].rowCount).toBe(11);

    const importedSummary = (await workspace.store.listDatasets()).find(
      (item) => item.id !== "main",
    )!;
    expect(importedSummary).toBeDefined();
    const record = (await workspace.store.getRawRecord(importedSummary.id))!;
    const dbBytes = new Uint8Array(record.dbBytes);
    expect(
      Object.values(countContractTables(engine, dbBytes)).reduce((sum, value) => sum + value, 0),
    ).toBe(11);
    expect(
      queryAll<{ api_key: string }>(engine, dbBytes, "SELECT api_key FROM llm_config_record"),
    ).toEqual([{ api_key: "" }]);
    expect(
      queryAll<{ key: string }>(engine, dbBytes, "SELECT key FROM app_setting ORDER BY key"),
    ).toEqual([{ key: "llm_config" }, { key: "theme" }]);
    expect(queryAll(engine, dbBytes, "SELECT COUNT(*) AS count FROM mail_credential")).toEqual([
      { count: 0 },
    ]);
    expect(
      queryAll<{ status: string }>(engine, dbBytes, "SELECT status FROM mail_account"),
    ).toEqual([{ status: DESKTOP_CONTRACT.mailReauthStatus }]);
    expect(queryAll(engine, dbBytes, "SELECT COUNT(*) AS count FROM job")).toEqual([{ count: 3 }]);

    const storedGlobals = await workspace.store.listGlobals();
    const globalFile = (name: string) => storedGlobals.find((item) => item.name === name);
    const llm = JSON.parse(utf8Text(new Uint8Array(globalFile("global_llm.json")!.bytes))) as {
      profiles: Record<string, unknown>[];
    };
    expect(llm.profiles[0]).toMatchObject({
      api_key: "",
      keep_me: "preserved",
      config: { api_key: "" },
    });
    const services = JSON.parse(
      utf8Text(new Uint8Array(globalFile("global_services.json")!.bytes)),
    ) as GlobalServicesJson;
    expect(services.services.network.proxy_password).toBe("");
    expect(services.services.web_search.deepseek_api_key).toBe("");
    expect(services.services.asr_profiles.profiles![0].api_key).toBe("");
    expect(globalFile("global_assets.json")).toBeDefined();
    expect(globalFile("fonts/demo-font.woff2")).toBeDefined();
    expect(await findStoredSecrets(workspace)).toEqual([]);
    expect(
      (await workspace.store.listExtras()).some((item) => item.path === "custom/external-note.txt"),
    ).toBe(true);

    // A fresh store on the same IndexedDB sees the sanitized DB and globals.
    workspace.idb.close();
    const reopened = await openWorkspace({ engine, template, factory: workspace.factory });
    opened.push(reopened);
    const reopenedRecord = (await reopened.store.getRawRecord(importedSummary.id))!;
    expect(
      queryAll(
        engine,
        new Uint8Array(reopenedRecord.dbBytes),
        "SELECT COUNT(*) AS count FROM mail_credential",
      ),
    ).toEqual([{ count: 0 }]);
    expect(await findStoredSecrets(reopened)).toEqual([]);
  });

  it("rejects an imported package whose global member keeps a leaked copy of a stripped secret", async () => {
    const members = await fixtureGlobalMembers();
    const llm = JSON.parse(utf8Text(members.get("global_llm.json")!)) as {
      profiles: Record<string, unknown>[];
    };
    llm.profiles[0].leaked_copy = llm.profiles[0].api_key;
    const dirtyGlobals = new Map(members);
    dirtyGlobals.set("global_llm.json", utf8Bytes(JSON.stringify(llm, null, 2)));
    const basic = await buildBasicDataset(engine, template, { jobCount: 1 });
    const dirtyPackage = await buildSinglePackage({
      dbBytes: basic.dbBytes,
      tables: basic.tables,
      format: 7,
      globals: dirtyGlobals,
    });
    const workspace = await open();
    await workspace.db.run(JOB_INSERT_SQL, jobParams("Existing baseline", 0));
    const before = await snapshotStore(workspace.store);
    const error = await expectBrowserError(
      importBytes(workspace, dirtyPackage, { mode: "replace", replaceDatasetId: "main" }),
      "backup.secretResidual",
    );
    expect(error.detail).toContain("global config contains a stripped secret");
    expect(await snapshotStore(workspace.store)).toEqual(before);
    expect(await workspace.db.all("SELECT title FROM job")).toHaveLength(1);
  });

  it("refuses an imported package whose leaked secret survives stripping", async () => {
    const leakyDb = buildLeakyDatabase(engine, template);
    const leakyTables = countContractTables(engine, leakyDb);
    const leakyPackage = await buildSinglePackage({
      dbBytes: leakyDb,
      tables: leakyTables,
      format: 1,
    });
    const workspace = await open();
    await workspace.db.run(JOB_INSERT_SQL, jobParams("Existing baseline", 0));
    const before = await snapshotStore(workspace.store);
    const error = await expectBrowserError(
      importBytes(workspace, leakyPackage, { mode: "replace", replaceDatasetId: "main" }),
      "backup.secretResidual",
    );
    expect(error.detail).toContain("database bytes contain a stripped secret");
    expect(await snapshotStore(workspace.store)).toEqual(before);
    expect(await workspace.db.all("SELECT title FROM job")).toHaveLength(1);
  });

  it("keeps a rejected package from mutating stored data when its manifest is tampered", async () => {
    const tampered = await rewriteManifest(exported.bytes, (manifest) => {
      manifest.api_key_included = "false";
    });
    const workspace = await open();
    await workspace.db.run(JOB_INSERT_SQL, jobParams("Existing baseline", 0));
    const before = await snapshotStore(workspace.store);
    await expectBrowserError(importBytes(workspace, tampered), "backup.invalidManifest");
    expect(await snapshotStore(workspace.store)).toEqual(before);
  });
});
