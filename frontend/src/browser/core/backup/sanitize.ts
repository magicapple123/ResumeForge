// SPDX-License-Identifier: Apache-2.0
/** Credential stripping + residual-secret scanning, mirroring desktop backup rules. */
import { DESKTOP_CONTRACT } from "../contract";
import { BrowserError } from "../errors";
import { utf8Bytes, utf8Text } from "../hash";
import type { SqliteConnection } from "../sqlite";

const SECRET_SERVICE_FIELDS: Record<string, string[]> = {
  web_search: ["deepseek_api_key", "tavily_api_key", "jina_api_key", "custom_api_key"],
  network: ["proxy_password"],
};
const PROFILE_SECTIONS = new Set(["asr_profiles", "embedding_profiles"]);

export function tableExists(conn: SqliteConnection, table: string): boolean {
  return Boolean(
    conn.get("SELECT 1 AS present FROM sqlite_master WHERE type='table' AND name = ?", [table]),
  );
}

function secretValue(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw;
}

/** Values the desktop exporter would consider real secrets (not mask/reference strings). */
function realSecret(raw: unknown): string | null {
  const value = secretValue(raw);
  if (!value || value.startsWith(DESKTOP_CONTRACT.apiKeyMask) || value.length < 8) return null;
  return value;
}

function pushSecret(target: string[], raw: unknown): void {
  const value = realSecret(raw);
  if (value) target.push(value);
}

export function collectDatabaseSecrets(conn: SqliteConnection): string[] {
  const found: string[] = [];
  if (tableExists(conn, "llm_config_record")) {
    for (const row of conn.all<{ api_key: string }>("SELECT api_key FROM llm_config_record")) {
      pushSecret(found, row.api_key);
    }
  }
  if (tableExists(conn, "app_setting")) {
    const row = conn.get<{ value: string }>("SELECT value FROM app_setting WHERE key = ?", [
      DESKTOP_CONTRACT.llmConfigKey,
    ]);
    if (row?.value) {
      try {
        const parsed = JSON.parse(row.value) as { api_key?: unknown };
        pushSecret(found, parsed?.api_key);
      } catch {
        // Invalid JSON is dropped by the strip step; nothing meaningful to scan.
      }
    }
    for (const prefix of DESKTOP_CONTRACT.secretAppSettingPrefixes) {
      const rows = conn.all<{ value: string }>("SELECT value FROM app_setting WHERE key LIKE ?", [
        `${prefix}%`,
      ]);
      for (const item of rows) pushSecret(found, item.value);
    }
  }
  if (tableExists(conn, DESKTOP_CONTRACT.mailCredentialTable)) {
    // Only scan columns that actually hold secrets; generic columns such as
    // auth_type='password' legitimately remain on mail_account after the table is dropped.
    const secretColumns = [
      "secret_ref",
      "secret_ciphertext",
      "access_token_ref",
      "access_token_ciphertext",
    ];
    const present = new Set(
      conn
        .all<{ name: string }>(`PRAGMA table_info(${DESKTOP_CONTRACT.mailCredentialTable})`)
        .map((row) => row.name),
    );
    const columns = secretColumns.filter((column) => present.has(column));
    if (columns.length > 0) {
      for (const row of conn.all<Record<string, string | number | Uint8Array | null>>(
        `SELECT ${columns.join(", ")} FROM ${DESKTOP_CONTRACT.mailCredentialTable}`,
      )) {
        for (const column of columns) pushSecret(found, row[column]);
      }
    }
  }
  return [...new Set(found)];
}

/** Strip API keys, bare secret settings, provider-global keys and mail credentials in place. */
export function stripDatabaseSecrets(conn: SqliteConnection): void {
  conn.exec("PRAGMA secure_delete = ON;");
  if (tableExists(conn, "llm_config_record")) {
    conn.run("UPDATE llm_config_record SET api_key = ''");
  }
  if (tableExists(conn, "app_setting")) {
    for (const prefix of DESKTOP_CONTRACT.secretAppSettingPrefixes) {
      conn.run("DELETE FROM app_setting WHERE key LIKE ?", [`${prefix}%`]);
    }
    const row = conn.get<{ value: string }>("SELECT value FROM app_setting WHERE key = ?", [
      DESKTOP_CONTRACT.llmConfigKey,
    ]);
    if (row) {
      try {
        const parsed = JSON.parse(row.value) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          const config = parsed as Record<string, unknown>;
          config.api_key = "";
          conn.run("UPDATE app_setting SET value = ? WHERE key = ?", [
            JSON.stringify(config),
            DESKTOP_CONTRACT.llmConfigKey,
          ]);
        } else {
          conn.run("DELETE FROM app_setting WHERE key = ?", [DESKTOP_CONTRACT.llmConfigKey]);
        }
      } catch {
        conn.run("DELETE FROM app_setting WHERE key = ?", [DESKTOP_CONTRACT.llmConfigKey]);
      }
    }
  }
  if (tableExists(conn, DESKTOP_CONTRACT.mailCredentialTable)) {
    conn.run(`DELETE FROM ${DESKTOP_CONTRACT.mailCredentialTable}`);
  }
  if (tableExists(conn, DESKTOP_CONTRACT.mailAccountTable)) {
    conn.run(
      `UPDATE ${DESKTOP_CONTRACT.mailAccountTable} SET status = ?, status_reason = ? WHERE status != ?`,
      [
        DESKTOP_CONTRACT.mailReauthStatus,
        DESKTOP_CONTRACT.mailReauthReason,
        DESKTOP_CONTRACT.mailReauthStatus,
      ],
    );
  }
  conn.exec("VACUUM;");
}

export function assertMailCredentialsGone(conn: SqliteConnection): void {
  if (!tableExists(conn, DESKTOP_CONTRACT.mailCredentialTable)) return;
  const row = conn.get<{ count: number }>(
    `SELECT COUNT(*) AS count FROM ${DESKTOP_CONTRACT.mailCredentialTable}`,
  );
  if (Number(row?.count ?? 0) > 0) {
    throw new BrowserError("backup.secretResidual", { detail: "mail credentials remain" });
  }
}

export interface GlobalSanitizeResult {
  files: Map<string, Uint8Array>;
  secrets: string[];
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Strip secrets from known global members while keeping every non-secret field. */
export function sanitizeGlobalMembers(globals: Map<string, Uint8Array>): GlobalSanitizeResult {
  const files = new Map<string, Uint8Array>();
  const secrets: string[] = [];
  for (const [name, bytes] of globals) {
    if (name === "global_llm.json") {
      const payload = cloneJson(JSON.parse(utf8Text(bytes)) as Record<string, unknown>);
      const profiles = Array.isArray(payload.profiles)
        ? (payload.profiles as Record<string, unknown>[])
        : [];
      for (const profile of profiles) {
        pushSecret(secrets, profile.api_key);
        profile.api_key = "";
        const config = profile.config;
        if (config && typeof config === "object" && !Array.isArray(config)) {
          pushSecret(secrets, (config as Record<string, unknown>).api_key);
          (config as Record<string, unknown>).api_key = "";
        }
      }
      files.set(name, utf8Bytes(JSON.stringify(payload, null, 2)));
      continue;
    }
    if (name === "global_services.json") {
      const payload = cloneJson(JSON.parse(utf8Text(bytes)) as Record<string, unknown>);
      const services = payload.services;
      if (services && typeof services === "object" && !Array.isArray(services)) {
        for (const [section, block] of Object.entries(services as Record<string, unknown>)) {
          if (!block || typeof block !== "object" || Array.isArray(block)) continue;
          const record = block as Record<string, unknown>;
          for (const field of SECRET_SERVICE_FIELDS[section] ?? []) {
            pushSecret(secrets, record[field]);
            record[field] = "";
          }
          if (PROFILE_SECTIONS.has(section) && Array.isArray(record.profiles)) {
            for (const profile of record.profiles as Record<string, unknown>[]) {
              if (!profile || typeof profile !== "object") continue;
              pushSecret(secrets, profile.api_key);
              profile.api_key = "";
              if (
                profile.config &&
                typeof profile.config === "object" &&
                !Array.isArray(profile.config)
              ) {
                pushSecret(secrets, (profile.config as Record<string, unknown>).api_key);
                (profile.config as Record<string, unknown>).api_key = "";
              }
            }
          }
        }
      }
      files.set(name, utf8Bytes(JSON.stringify(payload, null, 2)));
      continue;
    }
    files.set(name, bytes);
  }
  return { files, secrets };
}

function containsBytes(haystack: Uint8Array, needle: Uint8Array): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false;
  const first = needle[0];
  outer: for (let index = 0; index <= haystack.length - needle.length; index += 1) {
    if (haystack[index] !== first) continue;
    for (let offset = 1; offset < needle.length; offset += 1) {
      if (haystack[index + offset] !== needle[offset]) continue outer;
    }
    return true;
  }
  return false;
}

/** Final gate: fail closed if any known secret survives in the exported package. */
export function assertNoResidualSecrets(
  databaseBytes: Uint8Array,
  globalTexts: string[],
  secrets: string[],
): void {
  const unique = [...new Set(secrets.filter((value) => value && value.length >= 8))];
  for (const secret of unique) {
    const needle = utf8Bytes(secret);
    if (containsBytes(databaseBytes, needle)) {
      throw new BrowserError("backup.secretResidual", {
        detail: "database bytes contain a stripped secret",
      });
    }
    if (globalTexts.some((text) => containsBytes(utf8Bytes(text), needle))) {
      throw new BrowserError("backup.secretResidual", {
        detail: "global config contains a stripped secret",
      });
    }
  }
}
