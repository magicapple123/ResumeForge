// SPDX-License-Identifier: Apache-2.0
/** Rich multi-dataset fixture: assets, globals, extras, secrets and export source. */
import { BACKUP_FORMAT, DESKTOP_CONTRACT } from "../core/contract";
import { extraKey } from "../core/datasetStore";
import { sha256Hex, utf8Bytes } from "../core/hash";
import {
  BROWSER_DATA_VERSION,
  type ArchiveExtraRecord,
  type AssetRecord,
  type DatasetRecord,
  type GlobalRecord,
} from "../core/model";
import type { ExportSource } from "../core/backup/export";
import type { SqlEngine } from "../core/sqlite";
import {
  FIXTURE_SECRETS,
  FONT_BYTES,
  FONT_NAME,
  ROOT_DATASET_ID,
  ROOT_EXTRA_PATH,
  SECOND_DATASET_ID,
  SECOND_EXTRA_PATH,
  UNDECLARED_FONT_PATH,
  countContractTables,
  insertAppSetting,
  insertJob,
  insertLlmConfigRecord,
  insertMailAccount,
  insertMailCredential,
  insertReferral,
  insertResumeExportArtifact,
  insertUserFile,
  withTemplateDb,
} from "./sqlFixtures";

export * from "./sqlFixtures";

function makeAsset(
  datasetId: string,
  category: string,
  name: string,
  bytes: Uint8Array,
  sha256: string,
): AssetRecord {
  return {
    key: `${datasetId}\u0000${category}\u0000${name}`,
    datasetId,
    category,
    name,
    bytes: bytes.slice().buffer,
    size: bytes.byteLength,
    sha256,
  };
}

async function makeExtra(scope: string, path: string, text: string): Promise<ArchiveExtraRecord> {
  const bytes = utf8Bytes(text);
  return {
    key: extraKey(scope, path),
    scope,
    path,
    bytes: bytes.slice().buffer,
    size: bytes.byteLength,
    sha256: await sha256Hex(bytes),
  };
}

/** Global members with synthetic secrets, valid formats and a declared font. */
export async function fixtureGlobalMembers(): Promise<Map<string, Uint8Array>> {
  const fontSha = await sha256Hex(FONT_BYTES);
  const globalLlm = {
    format: 2,
    active_profile: "demo-profile",
    profiles: [
      {
        id: "p1",
        name: "Demo Profile",
        provider: "deepseek",
        base_url: "https://api.example.com/v1",
        model: "demo-model",
        api_key: FIXTURE_SECRETS.globalLlmKey,
        config: { api_key: FIXTURE_SECRETS.globalConfigKey, temperature: 0.2 },
        keep_me: "preserved",
      },
    ],
  };
  const globalServices = {
    format: 1,
    services: {
      web_search: {
        provider: "demo",
        deepseek_api_key: FIXTURE_SECRETS.webDeepseekKey,
        tavily_api_key: FIXTURE_SECRETS.webTavilyKey,
        jina_api_key: "",
        custom_api_key: "",
        enabled: true,
      },
      network: {
        proxy_mode: "custom",
        proxy_url: "http://127.0.0.1:7890",
        proxy_username: "demo-user",
        proxy_password: FIXTURE_SECRETS.proxyPassword,
        trust_system_certs: false,
      },
      asr_profiles: {
        profiles: [
          {
            name: "Demo ASR",
            api_key: FIXTURE_SECRETS.asrProfileKey,
            config: {
              api_key: FIXTURE_SECRETS.asrConfigKey,
              endpoint: "https://asr.example.com/v1",
            },
            model: "asr-demo",
          },
        ],
      },
    },
  };
  const globalAssets = {
    version: 1,
    fonts: [{ name: FONT_NAME, size_bytes: FONT_BYTES.byteLength, sha256: fontSha }],
    names_included: true,
  };
  return new Map<string, Uint8Array>([
    ["global_llm.json", utf8Bytes(JSON.stringify(globalLlm, null, 2))],
    ["global_services.json", utf8Bytes(JSON.stringify(globalServices, null, 2))],
    ["global_assets.json", utf8Bytes(JSON.stringify(globalAssets, null, 2))],
    ["fonts/active.json", utf8Bytes(JSON.stringify({ active: FONT_NAME }, null, 2))],
    [`fonts/${FONT_NAME}`, FONT_BYTES],
  ]);
}

export async function fixtureGlobalRecords(): Promise<GlobalRecord[]> {
  const members = await fixtureGlobalMembers();
  const records: GlobalRecord[] = [];
  for (const [name, bytes] of members) {
    records.push({
      name,
      bytes: bytes.slice().buffer,
      size: bytes.byteLength,
      sha256: await sha256Hex(bytes),
    });
  }
  return records;
}

export interface RichFixture {
  source: ExportSource;
  rootDbBytes: Uint8Array;
  secondDbBytes: Uint8Array;
  rootTables: Record<string, number>;
  secondTables: Record<string, number>;
  globals: GlobalRecord[];
  extras: ArchiveExtraRecord[];
  secrets: string[];
  rootAssets: AssetRecord[];
  secondAssets: AssetRecord[];
}

/** Full browser export source: two datasets, four asset categories, globals, extras and secrets. */
export async function buildRichFixture(
  engine: SqlEngine,
  template: Uint8Array,
): Promise<RichFixture> {
  const assetSpecs = {
    root: [
      {
        category: "user_files",
        name: "demo-attachment.txt",
        text: "fixture.roundtrip.attachment\n",
        reference: true,
      },
      {
        category: "user_files",
        name: "unreferenced-reference.bin",
        text: "fixture.unreferenced.bytes\n",
        reference: false,
      },
      {
        category: "referral_images",
        name: "note-image.png",
        text: "fixture.note.image\n",
        reference: true,
      },
      {
        category: "export_archive",
        name: "export-sample.pdf",
        text: "%PDF-1.4\nfixture.export\n",
        reference: true,
      },
    ],
    second: [
      {
        category: "user_files",
        name: "second-only.txt",
        text: "fixture.second.attachment\n",
        reference: true,
      },
    ],
  };
  const rootAssets: AssetRecord[] = [];
  const secondAssets: AssetRecord[] = [];
  const rootDigests = new Map<string, { sha256: string; size: number }>();
  for (const spec of assetSpecs.root) {
    const bytes = utf8Bytes(spec.text);
    const digest = await sha256Hex(bytes);
    rootDigests.set(spec.name, { sha256: digest, size: bytes.byteLength });
    rootAssets.push(makeAsset(ROOT_DATASET_ID, spec.category, spec.name, bytes, digest));
  }
  for (const spec of assetSpecs.second) {
    const bytes = utf8Bytes(spec.text);
    const digest = await sha256Hex(bytes);
    secondAssets.push(makeAsset(SECOND_DATASET_ID, spec.category, spec.name, bytes, digest));
  }
  const rootDbBytes = withTemplateDb(engine, template, (conn) => {
    insertAppSetting(conn, "theme", "dark");
    insertAppSetting(
      conn,
      "llm_config",
      JSON.stringify({
        provider: "deepseek",
        model: "demo-model",
        base_url: "https://api.example.com/v1",
        api_key: FIXTURE_SECRETS.settingLlmKey,
        temperature: 0.2,
      }),
    );
    insertAppSetting(conn, "search_deepseek_api_key", FIXTURE_SECRETS.settingDeepseekKey);
    insertAppSetting(conn, "search_tavily_api_key", FIXTURE_SECRETS.settingTavilyKey);
    insertAppSetting(conn, "asr_api_key", FIXTURE_SECRETS.settingAsrKey);
    insertLlmConfigRecord(conn, FIXTURE_SECRETS.recordKey);
    const accountId = insertMailAccount(conn);
    insertMailCredential(conn, accountId, FIXTURE_SECRETS.mailCiphertext);
    for (let index = 0; index < 3; index += 1) insertJob(conn, `Rich job ${index + 1}`, index);
    const attachment = rootDigests.get("demo-attachment.txt")!;
    insertUserFile(conn, "demo-attachment.txt", attachment.sha256, attachment.size, 0);
    insertReferral(conn, "note-image.png");
    const exported = rootDigests.get("export-sample.pdf")!;
    insertResumeExportArtifact(conn, "export-sample.pdf", exported.sha256, exported.size);
  });
  const secondDbBytes = withTemplateDb(engine, template, (conn) => {
    insertJob(conn, "Second dataset job", 0);
    const attachment = assetSpecs.second[0];
    insertUserFile(conn, attachment.name, secondAssets[0].sha256, secondAssets[0].size, 0);
  });
  const globals = await fixtureGlobalRecords();
  const extras: ArchiveExtraRecord[] = [
    await makeExtra(ROOT_DATASET_ID, ROOT_EXTRA_PATH, "Root unknown member preserved.\n"),
    await makeExtra(
      SECOND_DATASET_ID,
      SECOND_EXTRA_PATH,
      "Second dataset unknown member preserved.\n",
    ),
    await makeExtra("global", UNDECLARED_FONT_PATH, "Undeclared font bytes preserved.\n"),
  ];
  const timestamp = "2026-12-20T00:00:00.000Z";
  const rootRecord: DatasetRecord = {
    id: ROOT_DATASET_ID,
    name: "Fixture Root",
    createdAt: timestamp,
    updatedAt: timestamp,
    source: "desktop",
    schemaRevision: DESKTOP_CONTRACT.schemaRevision,
    schemaEpoch: DESKTOP_CONTRACT.schemaEpoch,
    backupFormat: BACKUP_FORMAT.globalServices,
    browserSchemaVersion: BROWSER_DATA_VERSION,
    dbBytes: rootDbBytes.slice().buffer,
    byteSize: rootDbBytes.byteLength,
    assetCount: rootAssets.length,
    manifestExtras: { future_root_flag: "keep-root", future_root_object: { nested: true } },
  };
  const secondRecord: DatasetRecord = {
    id: SECOND_DATASET_ID,
    name: "Fixture Second",
    createdAt: "2026-12-21T00:00:00.000Z",
    updatedAt: timestamp,
    source: "desktop",
    schemaRevision: DESKTOP_CONTRACT.schemaRevision,
    schemaEpoch: DESKTOP_CONTRACT.schemaEpoch,
    backupFormat: BACKUP_FORMAT.globalServices,
    browserSchemaVersion: BROWSER_DATA_VERSION,
    dbBytes: secondDbBytes.slice().buffer,
    byteSize: secondDbBytes.byteLength,
    assetCount: secondAssets.length,
    manifestExtras: { future_second_manifest: [1, 2, 3] },
    entryExtras: { future_second_entry: "keep-entry" },
    extraMetadata: { future_second_metadata: "keep-metadata" },
  };
  return {
    source: {
      datasets: [
        { record: rootRecord, assets: rootAssets },
        { record: secondRecord, assets: secondAssets },
      ],
      activeDatasetId: ROOT_DATASET_ID,
      globals,
      extras,
    },
    rootDbBytes,
    secondDbBytes,
    rootTables: countContractTables(engine, rootDbBytes),
    secondTables: countContractTables(engine, secondDbBytes),
    globals,
    extras,
    secrets: Object.values(FIXTURE_SECRETS),
    rootAssets,
    secondAssets,
  };
}
