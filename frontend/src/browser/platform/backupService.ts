// SPDX-License-Identifier: Apache-2.0
/** Backup port implementation: validate/import/export/history with manual export bookkeeping. */
import { randomId, PREF_LAST_BACKUP, type DatasetStore } from "../core/datasetStore";
import type { BrowserDatabase } from "../core/database";
import type { SqlEngine } from "../core/sqlite";
import { BrowserError } from "../core/errors";
import { buildBrowserBackup } from "../core/backup/export";
import { inspectBrowserBackup } from "../core/backup/inspect";
import { applyPreparedImport } from "../core/importStore";
import { overwriteActiveFromPrepared, type LiteOverwriteResult } from "../core/importOverwrite";
import type { BackupImportOptions, BackupImportResult, BackupPreview } from "../core/backup/types";
import type { BackupHistoryEntry } from "../core/model";
import type { BackupPort } from "./contracts";

export class BrowserBackupService implements BackupPort {
  private readonly store: DatasetStore;
  private readonly db: BrowserDatabase;
  private readonly engine: SqlEngine;
  private readonly onBackupRecorded: () => void;
  private readonly now: () => Date;

  constructor(
    store: DatasetStore,
    db: BrowserDatabase,
    engine: SqlEngine,
    onBackupRecorded: () => void = () => undefined,
    now: () => Date = () => new Date(),
  ) {
    this.store = store;
    this.db = db;
    this.engine = engine;
    this.onBackupRecorded = onBackupRecorded;
    this.now = now;
  }

  async inspect(bytes: Uint8Array): Promise<BackupPreview> {
    return (await inspectBrowserBackup(bytes, this.engine)).preview;
  }

  async restoreOverwrite(bytes: Uint8Array, fileName?: string): Promise<LiteOverwriteResult> {
    const { prepared } = await inspectBrowserBackup(bytes, this.engine);
    if (prepared.shape !== "single" || prepared.datasets.length !== 1) {
      throw new BrowserError("backup.importFailed", {
        detail: "lite restore requires a single-library backup",
      });
    }
    const expected = await this.store.readActiveDbGeneration();
    const result = await overwriteActiveFromPrepared(this.store, prepared, expected, {
      fileName,
      now: this.now(),
    });
    await this.db.reload();
    this.onBackupRecorded();
    return result;
  }

  async import(bytes: Uint8Array, options: BackupImportOptions): Promise<BackupImportResult> {
    const { prepared } = await inspectBrowserBackup(bytes, this.engine);
    const activeBefore = this.store.activeIdSync();
    const result = await applyPreparedImport(this.store, prepared, options, this.now());
    if (options.mode === "replace" && options.replaceDatasetId === activeBefore) {
      await this.db.reload();
    }
    this.store.emitDatasetsChanged();
    return result;
  }

  /** Build a backup without recording it as the latest external backup (used by auto-backup). */
  async buildOnly(options: { fileName?: string } = {}) {
    const datasets = await this.store.listDatasets();
    const sources = await Promise.all(
      datasets.map(async (item) => ({
        record: await this.store.getDatasetRecord(item.id),
        assets: await this.store.listAssets(item.id),
      })),
    );
    return buildBrowserBackup(
      {
        activeDatasetId: this.store.activeIdSync(),
        datasets: sources,
        globals: await this.store.listGlobals(),
        extras: await this.store.listExtras(),
      },
      this.engine,
      { fileName: options.fileName, now: this.now() },
    );
  }

  async exportAll(options: { fileName?: string } = {}) {
    try {
      const result = await this.buildOnly(options);
      const completedAt = this.now().toISOString();
      await this.recordManualSuccess(
        result.filename,
        result.sizeBytes,
        result.sha256,
        result.formatVersion,
        result.datasets.length,
        result.datasets.reduce((sum, item) => sum + item.assetCount, 0),
        completedAt,
      );
      return result;
    } catch (error) {
      await this.recordFailure(
        "manual",
        error instanceof BrowserError ? error.code : "backup.importFailed",
      );
      throw error;
    }
  }

  async history(): Promise<BackupHistoryEntry[]> {
    return this.store.listBackupHistory();
  }

  async recordManualSuccess(
    filename: string,
    sizeBytes: number,
    sha256: string,
    formatVersion: number,
    datasetCount: number,
    assetCount: number,
    completedAt: string,
  ): Promise<void> {
    await this.store.setPref(PREF_LAST_BACKUP, completedAt);
    await this.store.setPref("lastBackupMethod", "manual");
    await this.store.setPref("lastBackupFilename", filename);
    await this.store.addBackupHistory({
      id: randomId("backup"),
      createdAt: completedAt,
      method: "manual",
      status: "success",
      filename,
      sizeBytes,
      sha256,
      formatVersion,
      datasetCount,
      assetCount,
    });
    this.onBackupRecorded();
  }

  async recordAutoSuccess(
    filename: string,
    sizeBytes: number,
    sha256: string,
    formatVersion: number,
    datasetCount: number,
    assetCount: number,
    completedAt: string,
  ): Promise<void> {
    await this.store.setPref(PREF_LAST_BACKUP, completedAt);
    await this.store.setPref("lastBackupMethod", "auto");
    await this.store.setPref("lastBackupFilename", filename);
    await this.store.setPref("autoBackupLastSuccessAt", completedAt);
    await this.store.setPref("autoBackupLastErrorCode", "");
    await this.store.addBackupHistory({
      id: randomId("backup"),
      createdAt: completedAt,
      method: "auto",
      status: "success",
      filename,
      sizeBytes,
      sha256,
      formatVersion,
      datasetCount,
      assetCount,
    });
    this.onBackupRecorded();
  }

  async recordFailure(method: "manual" | "auto", errorCode: string): Promise<void> {
    await this.store.addBackupHistory({
      id: randomId("backup"),
      createdAt: this.now().toISOString(),
      method,
      status: "failed",
      errorCode,
    });
    this.onBackupRecorded();
  }
}
