// SPDX-License-Identifier: Apache-2.0
/** IndexedDB-backed dataset registry, assets, recovery points and preferences. */
import { DESKTOP_CONTRACT, BACKUP_FORMAT } from "./contract";
import { BrowserError } from "./errors";
import { dbGenerationKey } from "./dbGeneration";
import { persistActiveDatabaseRecord } from "./datasetPersist";
import {
  IDB_STORES,
  idbDelete,
  idbGet,
  idbGetAll,
  idbGetAllByIndex,
  idbPut,
  idbTransaction,
  txRequest,
  type IdbStoreName,
} from "./idb";
import {
  BROWSER_DATA_VERSION,
  FALLBACK_DATABASE_ID,
  type ArchiveExtraRecord,
  type AssetRecord,
  type BackupHistoryEntry,
  type DatasetRecord,
  type DatasetSummary,
  type GlobalRecord,
  type RecoveryPoint,
  type RecoveryReason,
  type SnapshotPayload,
} from "./model";
import type { SqlJsStatic } from "./sqlite";
import {
  PREF_ACTIVE_DATASET,
  PREF_LAST_CHANGE,
  copyBytes,
  extraKey,
  migrateAllDatasets,
  normalizeDatasetName,
  randomDatasetId,
  randomId,
  summaryOf,
  type HandleRecord,
  type PrefRecord,
  type SecretRecord,
} from "./datasetStoreSupport";

export {
  PREF_ACTIVE_DATASET,
  PREF_LAST_BACKUP,
  PREF_LAST_CHANGE,
  extraKey,
  normalizeDatasetName,
  randomDatasetId,
  randomId,
} from "./datasetStoreSupport";
export type { HandleRecord, PrefRecord, SecretRecord } from "./datasetStoreSupport";

export class DatasetStore {
  readonly idb: IDBDatabase;
  readonly engine: SqlJsStatic;
  readonly templateBytes: Uint8Array;
  readonly now: () => Date;
  private activeId: string = FALLBACK_DATABASE_ID;
  private activeRecord: DatasetRecord | null = null;
  private lastDbGeneration: string | null = null;
  private listeners = new Set<() => void>();

  constructor(
    idb: IDBDatabase,
    engine: SqlJsStatic,
    templateBytes: Uint8Array,
    now: () => Date = () => new Date(),
  ) {
    this.idb = idb;
    this.engine = engine;
    this.templateBytes = templateBytes;
    this.now = now;
  }

  activeIdSync(): string {
    return this.activeId;
  }

  activeRecordSync(): DatasetRecord {
    if (!this.activeRecord)
      throw new BrowserError("storage.openFailed", { detail: "active dataset not loaded" });
    return this.activeRecord;
  }

  subscribeDatasets(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emitDatasetsChanged(): void {
    for (const listener of this.listeners) listener();
  }

  private timestamp(): string {
    return this.now().toISOString();
  }

  async init(): Promise<void> {
    let records = await idbGetAll<DatasetRecord>(this.idb, "datasets");
    if (records.length === 0) {
      const createdAt = this.timestamp();
      const initial: DatasetRecord = {
        id: FALLBACK_DATABASE_ID,
        name: DESKTOP_CONTRACT.defaultDatasetName,
        createdAt,
        updatedAt: createdAt,
        source: "blank",
        schemaRevision: DESKTOP_CONTRACT.schemaRevision,
        schemaEpoch: DESKTOP_CONTRACT.schemaEpoch,
        backupFormat: BACKUP_FORMAT.single,
        browserSchemaVersion: BROWSER_DATA_VERSION,
        dbBytes: copyBytes(this.templateBytes),
        byteSize: this.templateBytes.byteLength,
        assetCount: 0,
      };
      await idbPut(this.idb, "datasets", initial);
      await this.setPref(PREF_ACTIVE_DATASET, FALLBACK_DATABASE_ID);
      records = [initial];
    }
    await this.migrateAll(records);
    records = await idbGetAll<DatasetRecord>(this.idb, "datasets");
    const storedActive = await this.getPref<string>(PREF_ACTIVE_DATASET, "");
    // Single logical library: always prefer the canonical record. Records left
    // by older builds remain on disk (never deleted) but are not loaded.
    const chosen =
      records.find((item) => item.id === FALLBACK_DATABASE_ID) ??
      records.find((item) => item.id === storedActive) ??
      records[0];
    if (!chosen) throw new BrowserError("storage.openFailed", { detail: "no dataset available" });
    this.activeId = chosen.id;
    this.activeRecord = chosen;
    if (storedActive !== chosen.id) await this.setPref(PREF_ACTIVE_DATASET, chosen.id);
  }

  private migrateAll(records: DatasetRecord[]): Promise<void> {
    return migrateAllDatasets(this, records);
  }

  async listDatasets(): Promise<DatasetSummary[]> {
    const records = await idbGetAll<DatasetRecord>(this.idb, "datasets");
    return records
      .sort(
        (left, right) =>
          left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id),
      )
      .map((record) => summaryOf(record, this.activeId));
  }

  activeSummary(): DatasetSummary {
    return summaryOf(this.activeRecordSync(), this.activeId);
  }

  async getDatasetRecord(id: string): Promise<DatasetRecord> {
    const record = await idbGet<DatasetRecord>(this.idb, "datasets", id);
    if (!record) throw new BrowserError("dataset.notFound", { params: { id } });
    return record;
  }

  async refreshActive(): Promise<DatasetRecord> {
    const records = await idbGetAll<DatasetRecord>(this.idb, "datasets");
    if (records.length === 0) throw new BrowserError("dataset.notFound");
    const pref = await this.getPref<string>(PREF_ACTIVE_DATASET, "");
    const record =
      records.find((item) => item.id === pref) ??
      records.find((item) => item.id === this.activeId) ??
      records[0];
    this.activeId = record.id;
    this.activeRecord = record;
    if (pref !== record.id) await this.setPref(PREF_ACTIVE_DATASET, record.id);
    return record;
  }

  async activate(id: string): Promise<void> {
    const record = await this.getDatasetRecord(id);
    await this.setPref(PREF_ACTIVE_DATASET, id);
    this.activeId = id;
    this.activeRecord = record;
    this.emitDatasetsChanged();
  }

  async uniqueName(baseName: string, excludeId?: string): Promise<string> {
    const records = await idbGetAll<DatasetRecord>(this.idb, "datasets");
    const taken = new Set(records.filter((item) => item.id !== excludeId).map((item) => item.name));
    const normalized = normalizeDatasetName(baseName);
    if (!taken.has(normalized)) return normalized;
    let index = 2;
    while (taken.has(`${normalized} (${index})`)) index += 1;
    return `${normalized} (${index})`;
  }

  async createDataset(name: string): Promise<DatasetSummary> {
    const records = await idbGetAll<DatasetRecord>(this.idb, "datasets");
    let id = FALLBACK_DATABASE_ID;
    if (records.length > 0) {
      do {
        id = randomDatasetId();
      } while (records.some((item) => item.id === id));
    }
    const createdAt = this.timestamp();
    const cleaned = normalizeDatasetName(name);
    const record: DatasetRecord = {
      id,
      name: cleaned,
      createdAt,
      updatedAt: createdAt,
      source: records.length === 0 ? "blank" : "created",
      schemaRevision: DESKTOP_CONTRACT.schemaRevision,
      schemaEpoch: DESKTOP_CONTRACT.schemaEpoch,
      backupFormat: BACKUP_FORMAT.single,
      browserSchemaVersion: BROWSER_DATA_VERSION,
      dbBytes: copyBytes(this.templateBytes),
      byteSize: this.templateBytes.byteLength,
      assetCount: 0,
    };
    await idbPut(this.idb, "datasets", record);
    return summaryOf(record, this.activeId);
  }

  async renameDataset(id: string, name: string): Promise<DatasetSummary> {
    const record = await this.getDatasetRecord(id);
    const cleaned = normalizeDatasetName(name);
    const updated = { ...record, name: cleaned, updatedAt: this.timestamp() };
    await idbPut(this.idb, "datasets", updated);
    if (this.activeId === id) this.activeRecord = updated;
    return summaryOf(updated, this.activeId);
  }

  async buildSnapshot(datasetId: string, reason: RecoveryReason): Promise<RecoveryPoint | null> {
    const record = await idbGet<DatasetRecord>(this.idb, "datasets", datasetId);
    if (!record) return null;
    const assets = await idbGetAllByIndex<AssetRecord>(this.idb, "assets", "datasetId", datasetId);
    const allExtras = await idbGetAll<ArchiveExtraRecord>(this.idb, "extras");
    const extras = allExtras.filter((item) => item.scope === datasetId);
    const globals = await idbGetAll<GlobalRecord>(this.idb, "globals");
    const snapshot: SnapshotPayload = { dataset: record, assets, globals, extras };
    const sizeBytes =
      record.dbBytes.byteLength + assets.reduce((sum, asset) => sum + asset.bytes.byteLength, 0);
    return {
      id: randomId("rec"),
      reason,
      label: record.name,
      createdAt: this.timestamp(),
      kind: "snapshot",
      datasetId,
      datasetName: record.name,
      sizeBytes,
      snapshot,
    };
  }

  async createRecoveryPoint(datasetId: string, reason: RecoveryReason): Promise<RecoveryPoint> {
    const point = await this.buildSnapshot(datasetId, reason);
    if (!point) throw new BrowserError("dataset.notFound", { params: { id: datasetId } });
    await idbPut(this.idb, "recovery", point);
    return point;
  }

  async listRecoveryPoints(): Promise<RecoveryPoint[]> {
    const points = await idbGetAll<RecoveryPoint>(this.idb, "recovery");
    return points.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  async removeRecoveryPoint(id: string): Promise<void> {
    await idbDelete(this.idb, "recovery", id);
  }

  async getRecoveryPoint(id: string): Promise<RecoveryPoint> {
    const point = await idbGet<RecoveryPoint>(this.idb, "recovery", id);
    if (!point) throw new BrowserError("dataset.notFound", { params: { id } });
    return point;
  }

  async restoreRecoveryPoint(id: string, requestedName?: string): Promise<DatasetSummary> {
    const point = await this.getRecoveryPoint(id);
    if (point.kind !== "snapshot" || !point.snapshot)
      throw new BrowserError("backup.importFailed", { detail: "recovery point has no snapshot" });
    const snapshot = point.snapshot;
    const existing = await idbGetAll<DatasetRecord>(this.idb, "datasets");
    let newId = randomDatasetId();
    while (existing.some((item) => item.id === newId)) newId = randomDatasetId();
    const nowIso = this.timestamp();
    const name = await this.uniqueName(
      requestedName?.trim() ||
        `${snapshot.dataset.name} (restored ${point.createdAt.slice(0, 10)})`,
    );
    const restored: DatasetRecord = {
      ...snapshot.dataset,
      id: newId,
      name,
      createdAt: nowIso,
      updatedAt: nowIso,
      source: "imported",
      sourceInfo: {
        importedAt: nowIso,
        sourceId: snapshot.dataset.id,
        sourceFileName: "recovery-snapshot",
      },
    };
    const assets = snapshot.assets.map((asset) => ({
      ...asset,
      datasetId: newId,
      key: `${newId}\u0000${asset.category}\u0000${asset.name}`,
    }));
    const extras = snapshot.extras.map((extra) => ({
      ...extra,
      scope: newId,
      key: extraKey(newId, extra.path),
    }));
    await idbTransaction(
      this.idb,
      ["datasets", "assets", "extras", "prefs"],
      "readwrite",
      async (tx) => {
        await txRequest(tx.objectStore("datasets").put(restored));
        for (const asset of assets) await txRequest(tx.objectStore("assets").put(asset));
        for (const extra of extras) await txRequest(tx.objectStore("extras").put(extra));
        await txRequest(tx.objectStore("prefs").put({ key: PREF_LAST_CHANGE, value: nowIso }));
      },
    );
    this.emitDatasetsChanged();
    return summaryOf(restored, this.activeId);
  }

  async deleteDataset(id: string): Promise<void> {
    const records = await idbGetAll<DatasetRecord>(this.idb, "datasets");
    if (records.length <= 1) throw new BrowserError("dataset.lastOne");
    const target = records.find((item) => item.id === id);
    if (!target) throw new BrowserError("dataset.notFound", { params: { id } });
    const point = await this.buildSnapshot(id, "dataset-delete");
    if (!point) throw new BrowserError("dataset.notFound", { params: { id } });
    const remaining = records.filter((item) => item.id !== id);
    const next = remaining.find((item) => item.id === FALLBACK_DATABASE_ID) ?? remaining[0];
    const nowIso = this.timestamp();
    const assetKeys = await idbGetAllByIndex<AssetRecord>(this.idb, "assets", "datasetId", id);
    const extraRecords = (await idbGetAll<ArchiveExtraRecord>(this.idb, "extras")).filter(
      (item) => item.scope === id,
    );
    await idbTransaction(
      this.idb,
      ["datasets", "assets", "extras", "recovery", "prefs"],
      "readwrite",
      async (tx) => {
        await txRequest(tx.objectStore("recovery").put(point));
        await txRequest(tx.objectStore("datasets").delete(id));
        for (const asset of assetKeys) await txRequest(tx.objectStore("assets").delete(asset.key));
        for (const extra of extraRecords)
          await txRequest(tx.objectStore("extras").delete(extra.key));
        if (this.activeId === id) {
          await txRequest(
            tx.objectStore("prefs").put({ key: PREF_ACTIVE_DATASET, value: next.id }),
          );
        }
        await txRequest(tx.objectStore("prefs").put({ key: PREF_LAST_CHANGE, value: nowIso }));
      },
    );
    if (this.activeId === id) {
      this.activeId = next.id;
      this.activeRecord = next;
    }
    this.emitDatasetsChanged();
  }

  async readActiveDbGeneration(): Promise<string | null> {
    return this.getPref<string | null>(dbGenerationKey(this.activeId), null);
  }
  lastWrittenDbGeneration(): string | null {
    return this.lastDbGeneration;
  }

  async persistActiveDatabase(
    bytes: Uint8Array,
    updatedAt: string,
    expectedGeneration: string | null,
  ): Promise<DatasetRecord> {
    const current = this.activeRecordSync();
    const persisted = await persistActiveDatabaseRecord(
      this.idb,
      current,
      this.activeId,
      bytes,
      updatedAt,
      expectedGeneration,
    );
    this.activeRecord = persisted.record;
    this.lastDbGeneration = persisted.generation;
    return persisted.record;
  }
  async getPref<T>(key: string, fallback: T): Promise<T> {
    const row = await idbGet<PrefRecord<T>>(this.idb, "prefs", key);
    return row === undefined ? fallback : row.value;
  }
  async setPref<T>(key: string, value: T): Promise<void> {
    await idbPut(this.idb, "prefs", { key, value });
  }
  async removePref(key: string): Promise<void> {
    await idbDelete(this.idb, "prefs", key);
  }
  async getSecret(key: string): Promise<SecretRecord | undefined> {
    return idbGet<SecretRecord>(this.idb, "secrets", key);
  }
  async setSecret(key: string, value: string): Promise<void> {
    await idbPut(this.idb, "secrets", { key, value, updatedAt: this.timestamp() });
  }
  async deleteSecret(key: string): Promise<void> {
    await idbDelete(this.idb, "secrets", key);
  }
  async getHandle(key: string): Promise<FileSystemFileHandle | undefined> {
    const record = await idbGet<HandleRecord>(this.idb, "handles", key);
    return record?.handle;
  }
  async setHandle(key: string, handle: FileSystemFileHandle): Promise<void> {
    try {
      await idbPut(this.idb, "handles", { key, handle });
    } catch (error) {
      throw new BrowserError("storage.writeFailed", {
        detail: "cannot persist backup file handle",
        cause: error,
      });
    }
  }
  async deleteHandle(key: string): Promise<void> {
    await idbDelete(this.idb, "handles", key);
  }
  async listAssets(datasetId: string): Promise<AssetRecord[]> {
    return idbGetAllByIndex<AssetRecord>(this.idb, "assets", "datasetId", datasetId);
  }
  /** Add/replace an asset and keep the dataset's cached assetCount in sync. */
  async putAsset(record: AssetRecord): Promise<void> {
    const assets = await this.listAssets(record.datasetId);
    const count = assets.some((item) => item.key === record.key)
      ? assets.length
      : assets.length + 1;
    await idbTransaction(this.idb, ["assets", "datasets"], "readwrite", async (tx) => {
      await txRequest(tx.objectStore("assets").put(record));
      const dataset = await txRequest<DatasetRecord | undefined>(
        tx.objectStore("datasets").get(record.datasetId),
      );
      if (dataset) {
        const updated = { ...dataset, assetCount: count, updatedAt: this.timestamp() };
        await txRequest(tx.objectStore("datasets").put(updated));
        if (this.activeId === record.datasetId) this.activeRecord = updated;
      }
    });
    this.emitDatasetsChanged();
  }

  async deleteAsset(key: string, datasetId: string): Promise<void> {
    const assets = await this.listAssets(datasetId);
    const count = Math.max(0, assets.filter((item) => item.key !== key).length);
    await idbTransaction(this.idb, ["assets", "datasets"], "readwrite", async (tx) => {
      await txRequest(tx.objectStore("assets").delete(key));
      const dataset = await txRequest<DatasetRecord | undefined>(
        tx.objectStore("datasets").get(datasetId),
      );
      if (dataset) {
        const updated = { ...dataset, assetCount: count, updatedAt: this.timestamp() };
        await txRequest(tx.objectStore("datasets").put(updated));
        if (this.activeId === datasetId) this.activeRecord = updated;
      }
    });
    this.emitDatasetsChanged();
  }

  async putRecoveryPoint(point: RecoveryPoint): Promise<void> {
    await idbPut(this.idb, "recovery", point);
  }

  async listGlobals(): Promise<GlobalRecord[]> {
    return idbGetAll<GlobalRecord>(this.idb, "globals");
  }

  async listExtras(): Promise<ArchiveExtraRecord[]> {
    return idbGetAll<ArchiveExtraRecord>(this.idb, "extras");
  }

  async listBackupHistory(): Promise<BackupHistoryEntry[]> {
    const entries = await idbGetAll<BackupHistoryEntry>(this.idb, "backupHistory");
    return entries.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  async addBackupHistory(entry: BackupHistoryEntry): Promise<void> {
    await idbPut(this.idb, "backupHistory", entry);
  }

  async getRawRecord(id: string): Promise<DatasetRecord | undefined> {
    return idbGet<DatasetRecord>(this.idb, "datasets", id);
  }

  /** Used only by store tests / migration fixtures. */
  async rawPut(store: IdbStoreName, value: unknown): Promise<void> {
    if (!IDB_STORES.includes(store)) throw new Error("browser.storage.unknownStore");
    await idbPut(this.idb, store, value);
  }
}
