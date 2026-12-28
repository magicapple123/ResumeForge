// SPDX-License-Identifier: Apache-2.0
/** Free helpers shared by DatasetStore, its callers and its migration routine. */
import { BrowserError } from "./errors";
import { idbGetAllByIndex, idbPut } from "./idb";
import { migrateDatasetRecord, recordDataVersion } from "./migrations";
import {
  BROWSER_DATA_VERSION,
  type AssetRecord,
  type DatasetRecord,
  type DatasetSummary,
  type RecoveryPoint,
  type RecoveryReason,
} from "./model";
import type { SqlJsStatic } from "./sqlite";

export const PREF_ACTIVE_DATASET = "activeDatasetId";
export const PREF_LAST_CHANGE = "lastDataChangeAt";
export const PREF_LAST_BACKUP = "lastBackupAt";

export interface PrefRecord<T = unknown> {
  key: string;
  value: T;
}
export interface SecretRecord {
  key: string;
  value: string;
  updatedAt: string;
}
export interface HandleRecord {
  key: string;
  handle: FileSystemFileHandle;
}

export function randomDatasetId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function randomId(prefix: string): string {
  const suffix =
    typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 12)
      : randomDatasetId();
  return `${prefix}-${suffix}`;
}

export function extraKey(scope: string, path: string): string {
  return `${scope}\u0000${path}`;
}

export function normalizeDatasetName(name: string): string {
  const cleaned = name.trim().replace(/\s+/g, " ");
  if (!cleaned || [...cleaned].length > 64) throw new BrowserError("dataset.invalidName");
  return cleaned;
}

export function copyBytes(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer;
}

export function summaryOf(record: DatasetRecord, activeId: string): DatasetSummary {
  return {
    id: record.id,
    name: record.name,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    source: record.source,
    isActive: record.id === activeId,
    byteSize: record.byteSize,
    assetCount: record.assetCount,
    schemaRevision: record.schemaRevision,
    browserSchemaVersion: record.browserSchemaVersion,
  };
}

export interface MigrationDeps {
  idb: IDBDatabase;
  engine: SqlJsStatic;
  now: () => Date;
  buildSnapshot: (datasetId: string, reason: RecoveryReason) => Promise<RecoveryPoint | null>;
}

export async function migrateAllDatasets(
  deps: MigrationDeps,
  records: DatasetRecord[],
): Promise<void> {
  for (const record of records) {
    const version = recordDataVersion(record);
    if (version > BROWSER_DATA_VERSION) {
      throw new BrowserError("storage.futureVersion", {
        detail: `dataset ${record.id} uses v${version}`,
      });
    }
    if (version === BROWSER_DATA_VERSION) continue;
    let snapshot: RecoveryPoint | null = null;
    try {
      snapshot = await deps.buildSnapshot(record.id, "data-migration");
      if (snapshot) await idbPut(deps.idb, "recovery", snapshot);
      const assets = await idbGetAllByIndex<AssetRecord>(
        deps.idb,
        "assets",
        "datasetId",
        record.id,
      );
      const migrated = await migrateDatasetRecord(record, deps.engine, assets.length, deps.now());
      await idbPut(deps.idb, "datasets", migrated);
    } catch (error) {
      if (error instanceof BrowserError && error.code === "storage.futureVersion") throw error;
      throw new BrowserError("storage.migrationFailed", {
        detail: `dataset ${record.id} migration failed${snapshot ? ` (recovery ${snapshot.id})` : ""}`,
        cause: error,
      });
    }
  }
}
