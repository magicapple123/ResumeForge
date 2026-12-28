// SPDX-License-Identifier: Apache-2.0
/** Low-level SQLite row builders and desktop-like fixture databases for browser tests. */
import { DESKTOP_CONTRACT } from "../core/contract";
import { sha256Hex, utf8Bytes } from "../core/hash";
import { openSqlite, type SqlEngine, type SqlParam, type SqliteConnection } from "../core/sqlite";

/** Syntactically realistic secrets that must never survive export or import. */
export const FIXTURE_SECRETS = {
  recordKey: "sk-test-SYNTHETIC-RECORD-KEY-0010",
  settingLlmKey: "sk-test-SYNTHETIC-SETTING-LLM-0009",
  settingDeepseekKey: "sk-test-SYNTHETIC-SETTING-DEEPSEEK-0008",
  settingTavilyKey: "tavily-test-SYNTHETIC-SETTING-0007",
  settingAsrKey: "asr-test-SYNTHETIC-SETTING-0006",
  mailCiphertext: "mail-test-SYNTHETIC-CREDENTIAL-0005",
  globalLlmKey: "sk-test-SYNTHETIC-LLM-KEY-0001",
  globalConfigKey: "sk-test-SYNTHETIC-CONFIG-KEY-0002",
  webDeepseekKey: "sk-test-SYNTHETIC-WEB-KEY-0003",
  webTavilyKey: "tavily-test-SYNTHETIC-WEB-0004",
  proxyPassword: "proxy-test-SYNTHETIC-0005",
  asrProfileKey: "asr-test-SYNTHETIC-0006",
  asrConfigKey: "asr-config-test-SYNTHETIC-0007",
} as const;

export const ROOT_DATASET_ID = "main";
export const SECOND_DATASET_ID = "0123456789abcdef";
export const ROOT_EXTRA_PATH = "custom/root-note.txt";
export const SECOND_EXTRA_PATH = "datasets/0123456789abcdef/custom/second-note.txt";
export const UNDECLARED_FONT_PATH = "fonts/undeclared-font.bin";
export const FONT_NAME = "demo-font.woff2";
export const FONT_BYTES = utf8Bytes("synthetic-font-bytes-not-a-real-font");

export const JOB_INSERT_SQL =
  "INSERT INTO job (title, company, location, salary, job_type, description, requirements, additional_info, keywords, source, source_url, posted_at, status, note, favorite, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)";

export function jobParams(title: string, index = 0): SqlParam[] {
  return [
    title,
    "Example Co",
    "Remote",
    "Negotiable",
    "intern",
    "Synthetic job description",
    "Synthetic requirements",
    "",
    "[]",
    "fixture",
    "https://jobs.example.com/demo",
    "2026-12-10",
    "open",
    `Synthetic note ${index}`,
    0,
    "2026-12-28 09:00:00",
    "2026-12-28 09:00:00",
  ];
}

export function insertJob(conn: SqliteConnection, title: string, index = 0): void {
  conn.run(JOB_INSERT_SQL, jobParams(title, index));
}

export function insertUserFile(
  conn: SqliteConnection,
  diskName: string,
  sha256: string,
  size: number,
  index = 0,
): void {
  conn.run(
    "INSERT INTO user_file (sha256, disk_name, original_name, mime, size, source_type, source_ref, sources_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [
      sha256,
      diskName,
      diskName,
      "application/octet-stream",
      size,
      "material",
      `fixture-${index}`,
      JSON.stringify([{ type: "material", ref: `fixture-${index}` }]),
      "2026-12-28 09:00:00",
    ],
  );
}

export function insertAppSetting(conn: SqliteConnection, key: string, value: string): void {
  conn.run("INSERT INTO app_setting (key, value) VALUES (?, ?)", [key, value]);
}

export function insertLlmConfigRecord(
  conn: SqliteConnection,
  apiKey: string,
  name = "Demo model",
): void {
  conn.run(
    "INSERT INTO llm_config_record (name, provider, base_url, api_key, model, temperature, timeout_seconds, max_tokens, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [
      name,
      "deepseek",
      "https://api.example.com/v1",
      apiKey,
      "demo-model",
      0.2,
      60,
      1024,
      "2026-12-28 09:00:00",
      "2026-12-28 09:00:00",
    ],
  );
}

export function insertMailAccount(conn: SqliteConnection, email = "mailbox@example.com"): number {
  const result = conn.run(
    "INSERT INTO mail_account (email_address, display_name, label, provider, auth_type, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    [
      email,
      "Demo Mailbox",
      "Demo Mailbox",
      "imap",
      "password",
      "active",
      "2026-12-28 09:00:00",
      "2026-12-28 09:00:00",
    ],
  );
  return Number(result.lastInsertRowid);
}

export function insertMailCredential(
  conn: SqliteConnection,
  accountId: number,
  ciphertext: string,
): void {
  conn.run(
    "INSERT INTO mail_credential (account_id, auth_type, secret_ref, secret_ciphertext, storage, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [
      accountId,
      "password",
      "demo-ref",
      ciphertext,
      "plain",
      "2026-12-28 09:05:00",
      "2026-12-28 09:05:00",
    ],
  );
}

export function insertReferral(conn: SqliteConnection, imageName: string): void {
  conn.run(
    "INSERT INTO referral (job_title, company, referrer_name, referrer_contact, relation, position, channel, status, converted, submitted_at, note, referral_code, note_images, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [
      "Demo Role",
      "Example Co",
      "Sample Referrer",
      "referrer@example.com",
      "Alumni",
      "Engineer",
      "referral",
      "pending",
      0,
      "2026-12-20",
      "Synthetic referral note",
      "REF-DEMO",
      JSON.stringify([`referral_images/${imageName}`]),
      "2026-12-28 09:00:00",
      "2026-12-28 09:00:00",
    ],
  );
}

export function insertResumeExportArtifact(
  conn: SqliteConnection,
  diskName: string,
  sha256: string,
  size: number,
): void {
  conn.run(
    "INSERT INTO resume_export_artifact (kind, export_format, filename, media_type, size_bytes, sha256, disk_name, resource_manifest, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [
      "rendered",
      "pdf",
      "synthetic-export.pdf",
      "application/pdf",
      size,
      sha256,
      diskName,
      "{}",
      "2026-12-28 09:00:00",
    ],
  );
}

export function insertNotification(conn: SqliteConnection, title: string, body: string): void {
  conn.run(
    "INSERT INTO notification (type, severity, title, body, dedupe_key, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    ["fixture", "info", title, body, `fixture-${title}`, "2026-12-28 09:00:00"],
  );
}

export function withTemplateDb(
  engine: SqlEngine,
  template: Uint8Array,
  work: (conn: SqliteConnection) => void,
): Uint8Array {
  const conn = openSqlite(engine, template);
  try {
    work(conn);
    return conn.exportBytes();
  } finally {
    conn.close();
  }
}

export function countContractTables(
  engine: SqlEngine,
  dbBytes: Uint8Array,
): Record<string, number> {
  const conn = openSqlite(engine, dbBytes);
  try {
    const counts: Record<string, number> = {};
    for (const table of DESKTOP_CONTRACT.tables) {
      const row = conn.get<{ count: number }>(
        `SELECT COUNT(*) AS count FROM "${table.replace(/"/g, '""')}"`,
      );
      counts[table] = Number(row?.count ?? 0);
    }
    return counts;
  } finally {
    conn.close();
  }
}

export function queryAll<T>(
  engine: SqlEngine,
  dbBytes: Uint8Array,
  sql: string,
  params: SqlParam[] = [],
): T[] {
  const conn = openSqlite(engine, dbBytes);
  try {
    return conn.all<T>(sql, params);
  } finally {
    conn.close();
  }
}

export interface FixtureAsset {
  category: string;
  name: string;
  bytes: Uint8Array;
}
export interface BasicDataset {
  dbBytes: Uint8Array;
  tables: Record<string, number>;
  assets: FixtureAsset[];
}

function assetBytes(name: string): Uint8Array {
  return utf8Bytes(`synthetic fixture asset: ${name}\n`);
}

/** Build a clean schema-current database with jobs and optional user_files assets. */
export async function buildBasicDataset(
  engine: SqlEngine,
  template: Uint8Array,
  options: { jobCount?: number; assetNames?: string[] } = {},
): Promise<BasicDataset> {
  const jobCount = options.jobCount ?? 1;
  const assetNames = options.assetNames ?? [];
  const assets: FixtureAsset[] = [];
  const digests = new Map<string, { sha256: string; size: number }>();
  for (const name of assetNames) {
    const bytes = assetBytes(name);
    digests.set(name, { sha256: await sha256Hex(bytes), size: bytes.byteLength });
    assets.push({ category: "user_files", name, bytes });
  }
  const dbBytes = withTemplateDb(engine, template, (conn) => {
    for (let index = 0; index < jobCount; index += 1)
      insertJob(conn, `Basic job ${index + 1}`, index);
    assetNames.forEach((name, index) => {
      const digest = digests.get(name)!;
      insertUserFile(conn, name, digest.sha256, digest.size, index);
    });
  });
  return { dbBytes, tables: countContractTables(engine, dbBytes), assets };
}

/** Database that leaks a tracked API key into an unrelated column; export/import must fail closed. */
export function buildLeakyDatabase(engine: SqlEngine, template: Uint8Array): Uint8Array {
  return withTemplateDb(engine, template, (conn) => {
    insertLlmConfigRecord(conn, FIXTURE_SECRETS.recordKey);
    insertNotification(conn, "Leaked key note", `Accidental leak: ${FIXTURE_SECRETS.recordKey}`);
  });
}
