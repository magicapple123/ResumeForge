// SPDX-License-Identifier: Apache-2.0
/** Compose the browser platform from storage, backup, AI, auto-backup and PWA ports. */
import type { AiService } from "../core/ai/types";
import { AutoBackupManager, type AutoBackupDeps } from "../core/autoBackup";
import { assertSafeAssetName } from "../core/backup/archive";
import type { BackupExportResult } from "../core/backup/types";
import { BrowserDatabase } from "../core/database";
import { DatasetStore } from "../core/datasetStore";
import { BrowserError } from "../core/errors";
import { sha256Hex } from "../core/hash";
import type { PrefRecord } from "../core/datasetStore";
import type { SqlEngine } from "../core/sqlite";
import { createStoragePort } from "../core/storage";
import { BrowserBackupService } from "./backupService";
import type {
  AutoBackupPort,
  BackupPort,
  BrowserFilesPort,
  BrowserPlatform,
  DatasetController,
  PrefsPort,
  PwaPort,
  RecoveryPort,
  VersionPort,
} from "./contracts";
import { createPwaController } from "../core/pwa";
import { createVersionPort } from "../core/version";

export interface BrowserPlatformInit {
  idb: IDBDatabase;
  engine: SqlEngine;
  templateBytes: Uint8Array;
  createAi: (deps: { store: DatasetStore; db: BrowserDatabase; prefs: PrefsPort }) => AiService;
  picker?: AutoBackupDeps["picker"];
  now?: () => Date;
  version?: VersionPort;
  pwa?: PwaPort;
}

export interface CreatedBrowserPlatform {
  platform: BrowserPlatform;
  store: DatasetStore;
  db: BrowserDatabase;
  backupService: BrowserBackupService;
  autoBackupManager: AutoBackupManager;
  pwa: PwaPort;
}

function createPrefs(store: DatasetStore): PrefsPort {
  return {
    get: <T>(key: string, fallback: T) => store.getPref<T>(key, fallback),
    set: <T>(key: string, value: T) => store.setPref(key, value),
    remove: (key: string) => store.removePref(key),
  };
}

function createFiles(store: DatasetStore): BrowserFilesPort {
  return {
    sha256: (bytes) => sha256Hex(bytes),
    async put(datasetId, category, name, bytes) {
      await store.getDatasetRecord(datasetId);
      const safe = assertSafeAssetName(name, category);
      const digest = await sha256Hex(bytes);
      await store.putAsset({
        key: `${datasetId}\u0000${category}\u0000${safe}`,
        datasetId,
        category,
        name: safe,
        bytes: bytes.slice().buffer,
        size: bytes.byteLength,
        sha256: digest,
      });
      return { name: safe, size: bytes.byteLength, sha256: digest };
    },
    async read(datasetId, category, name) {
      const records = await store.listAssets(datasetId);
      const found = records.find((item) => item.category === category && item.name === name);
      return found ? new Uint8Array(found.bytes) : null;
    },
    async list(datasetId, category) {
      const records = await store.listAssets(datasetId);
      return records
        .filter((item) => !category || item.category === category)
        .map((item) => ({
          category: item.category,
          name: item.name,
          size: item.size,
          sha256: item.sha256,
        }));
    },
    async delete(datasetId, category, name) {
      const records = await store.listAssets(datasetId);
      const found = records.find((item) => item.category === category && item.name === name);
      if (found) await store.deleteAsset(found.key, datasetId);
    },
  };
}

function createRecovery(store: DatasetStore): RecoveryPort {
  return {
    async list() {
      const points = await store.listRecoveryPoints();
      return points.map((point) => ({
        id: point.id,
        reason: point.reason,
        label: point.label,
        createdAt: point.createdAt,
        kind: point.kind,
        datasetName: point.datasetName,
        sizeBytes: point.sizeBytes,
      }));
    },
    async restoreAsNewDataset(id, name) {
      const summary = await store.restoreRecoveryPoint(id, name);
      store.emitDatasetsChanged();
      return summary;
    },
    async downloadBackupFile(id) {
      const point = await store.getRecoveryPoint(id);
      if (point.kind !== "backup-file" || !point.backupFile) {
        throw new BrowserError("backup.importFailed", {
          detail: "recovery point has no backup file",
        });
      }
      return {
        filename: point.backupFile.filename || `${point.label || "previous-backup"}.zip`,
        blob: new Blob([point.backupFile.bytes], { type: "application/zip" }),
      };
    },
    async remove(id) {
      await store.removeRecoveryPoint(id);
    },
  };
}

function createDatasets(store: DatasetStore, db: BrowserDatabase): DatasetController {
  return {
    list: () => store.listDatasets(),
    activeId: () => store.activeIdSync(),
    active: () => store.activeSummary(),
    async activate(id) {
      await store.activate(id);
      await db.open();
      store.emitDatasetsChanged();
    },
    async create(name) {
      const summary = await store.createDataset(name);
      store.emitDatasetsChanged();
      return summary;
    },
    async rename(id, name) {
      const summary = await store.renameDataset(id, name);
      store.emitDatasetsChanged();
      return summary;
    },
    async remove(id) {
      const wasActive = store.activeIdSync() === id;
      await store.deleteDataset(id);
      if (wasActive) await db.open();
      store.emitDatasetsChanged();
    },
    refresh: () => store.listDatasets(),
    subscribe: (listener) => store.subscribeDatasets(listener),
  };
}

export async function createBrowserPlatform(
  init: BrowserPlatformInit,
): Promise<CreatedBrowserPlatform> {
  const store = new DatasetStore(init.idb, init.engine, init.templateBytes, init.now);
  await store.init();
  const db = new BrowserDatabase(store);
  await db.open();
  const prefs = createPrefs(store);
  const ai = init.createAi({ store, db, prefs });
  const files = createFiles(store);
  const recovery = createRecovery(store);
  const storage = createStoragePort();
  const version = init.version ?? createVersionPort();
  const pwa = init.pwa ?? createPwaController();
  const backupService = new BrowserBackupService(store, db, init.engine, () => undefined, init.now);
  const autoBackupManager = new AutoBackupManager({
    store,
    db,
    picker: init.picker,
    supported: init.picker ? true : undefined,
    now: init.now,
    buildBackup: () => backupService.buildOnly(),
    recordAutoSuccess: (result: BackupExportResult, completedAt: string) =>
      backupService.recordAutoSuccess(
        result.filename,
        result.sizeBytes,
        result.sha256,
        result.formatVersion,
        result.datasets.length,
        result.datasets.reduce((sum, item) => sum + item.assetCount, 0),
        completedAt,
      ),
    recordFailure: (code: string) => backupService.recordFailure("auto", code),
  });
  // Lite has no automatic file backup and no recovery points: the legacy manager is
  // intentionally NOT initialized, so old autoBackupEnabled prefs can never write files
  // or hidden recovery snapshots in the background.
  const datasets = createDatasets(store, db);
  const backup: BackupPort = backupService;
  const autoBackup: AutoBackupPort = autoBackupManager;
  const platform: BrowserPlatform = {
    db,
    datasets,
    files,
    backup,
    recovery,
    storage,
    prefs,
    autoBackup,
    ai,
    version,
    pwa,
  };
  return { platform, store, db, backupService, autoBackupManager, pwa };
}

export type { PrefRecord };
