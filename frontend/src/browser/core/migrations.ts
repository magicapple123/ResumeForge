// SPDX-License-Identifier: Apache-2.0
/** Versioned browser dataset migrations with pre-migration recovery snapshots. */
import { BROWSER_DATA_VERSION, type DatasetRecord } from "./model";
import { DESKTOP_CONTRACT } from "./contract";
import { BrowserError } from "./errors";
import type { SqlJsStatic } from "./sqlite";
import { validateAndSanitizeDatabase } from "./backup/validateDb";

/** A legacy record (v0/v1) has no browser schema version; v1 may miss derived metadata. */
export function recordDataVersion(record: Partial<DatasetRecord> & { id?: string }): number {
  const version = (record as { browserSchemaVersion?: unknown }).browserSchemaVersion;
  return typeof version === "number" && Number.isInteger(version) ? version : 1;
}

/** Migrate one dataset record to the current browser data version. */
export async function migrateDatasetRecord(
  record: DatasetRecord,
  engine: SqlJsStatic,
  assetCount: number,
  now: Date = new Date(),
): Promise<DatasetRecord> {
  const version = recordDataVersion(record);
  if (version > BROWSER_DATA_VERSION) {
    throw new BrowserError("storage.futureVersion", { detail: `dataset data version ${version}` });
  }
  if (version === BROWSER_DATA_VERSION) return record;
  if (version < 1 || version > 2) {
    throw new BrowserError("storage.migrationFailed", {
      detail: `unknown data version ${version}`,
    });
  }
  const label = record.name || record.id || "dataset";
  let validated;
  try {
    validated = await validateAndSanitizeDatabase(engine, new Uint8Array(record.dbBytes), {
      label,
      manifest: {},
      sanitize: true,
    });
  } catch (error) {
    throw new BrowserError("storage.migrationFailed", {
      detail: `v${version} -> v${BROWSER_DATA_VERSION} failed for ${label}`,
      cause: error,
    });
  }
  const updatedAt = now.toISOString();
  return {
    ...record,
    source: record.source ?? "desktop",
    name: record.name || label,
    createdAt: record.createdAt || updatedAt,
    updatedAt,
    schemaRevision: record.schemaRevision || DESKTOP_CONTRACT.schemaRevision,
    schemaEpoch: record.schemaEpoch || DESKTOP_CONTRACT.schemaEpoch,
    backupFormat: record.backupFormat || 1,
    browserSchemaVersion: BROWSER_DATA_VERSION,
    dbBytes: validated.dbBytes.slice().buffer,
    byteSize: validated.dbBytes.byteLength,
    assetCount,
  };
}
