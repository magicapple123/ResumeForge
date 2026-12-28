// SPDX-License-Identifier: Apache-2.0
/** Shared Vitest helpers: crypto, SQLite WASM, fake IndexedDB workspaces and snapshots. */
import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import { IDBFactory } from "fake-indexeddb";
import { BrowserError } from "../core/errors";
import { applyPreparedImport } from "../core/importStore";
import { inspectBackupBytes } from "../core/backup/inspect";
import type { BackupImportOptions, BackupImportResult, PreparedImport } from "../core/backup/types";
import { BrowserDatabase } from "../core/database";
import { DatasetStore } from "../core/datasetStore";
import { sha256Hex } from "../core/hash";
import { idbGetAll, openBrowserIdb } from "../core/idb";
import type {
  ArchiveExtraRecord,
  BackupHistoryEntry,
  DatasetRecord,
  GlobalRecord,
  RecoveryPoint,
} from "../core/model";
import { initSqlEngine, type SqlEngine } from "../core/sqlite";

// jsdom exposes crypto.getRandomValues but not always SubtleCrypto; SQLite fixtures need WebCrypto.
if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
}

let templatePromise: Promise<Uint8Array> | null = null;

export function testEngine(): Promise<SqlEngine> {
  return initSqlEngine();
}

export function emptyTemplate(): Promise<Uint8Array> {
  templatePromise ??= readFile("public/browser/empty-v7.db").then(
    (buffer) => new Uint8Array(buffer),
  );
  return templatePromise;
}

export function newIdbFactory(): IDBFactory {
  return new IDBFactory();
}

export interface Workspace {
  factory: IDBFactory;
  idb: IDBDatabase;
  store: DatasetStore;
  db: BrowserDatabase;
  engine: SqlEngine;
  template: Uint8Array;
}

export interface OpenWorkspaceOptions {
  factory?: IDBFactory;
  engine?: SqlEngine;
  template?: Uint8Array;
  now?: () => Date;
}

/** Open a browser workspace backed by a fresh (or reused) fake IndexedDB factory. */
export async function openWorkspace(options: OpenWorkspaceOptions = {}): Promise<Workspace> {
  const engine = options.engine ?? (await testEngine());
  const template = options.template ?? (await emptyTemplate());
  const factory = options.factory ?? newIdbFactory();
  const idb = await openBrowserIdb(factory);
  const store = new DatasetStore(idb, engine, template, options.now);
  await store.init();
  const db = new BrowserDatabase(store);
  await db.open();
  return { factory, idb, store, db, engine, template };
}

export function closeConnection(workspace: Workspace): void {
  workspace.idb.close();
}

/** Validate then apply a backup, mirroring the platform import flow. */
export async function importBytes(
  workspace: Workspace,
  bytes: Uint8Array,
  options: BackupImportOptions = { mode: "new" },
  now?: Date,
): Promise<{ prepared: PreparedImport; result: BackupImportResult }> {
  const prepared = await inspectBackupBytes(bytes, workspace.engine);
  const result = await applyPreparedImport(workspace.store, prepared, options, now);
  return { prepared, result };
}

function testError(message: string): Error {
  return new Error(message);
}

export async function expectBrowserError(
  promise: Promise<unknown>,
  code: string,
): Promise<BrowserError> {
  try {
    await promise;
  } catch (error) {
    if (!(error instanceof BrowserError)) throw error;
    if (error.code !== code) {
      const mismatch = testError(`expected ${code}, received ${error.code}: ${error.message}`);
      Object.assign(mismatch, { cause: error });
      throw mismatch;
    }
    return error;
  }
  throw testError(`expected rejection with ${code}, but the operation resolved`);
}

export interface StoreSnapshot {
  datasets: {
    id: string;
    name: string;
    updatedAt: string;
    browserSchemaVersion: number;
    dbSha256: string;
    byteSize: number;
  }[];
  assets: { key: string; datasetId: string; sha256: string; size: number }[];
  globals: { name: string; sha256: string; size: number }[];
  extras: { key: string; scope: string; path: string; sha256: string; size: number }[];
  recovery: {
    id: string;
    reason: string;
    datasetId?: string;
    createdAt: string;
    sizeBytes: number;
  }[];
  prefs: { key: string; value: unknown }[];
  backupHistory: { id: string; createdAt: string; status: string }[];
}

async function digest(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  return sha256Hex(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
}

/** Content-level snapshot used to prove failed operations leave stored data untouched. */
export async function snapshotStore(store: DatasetStore): Promise<StoreSnapshot> {
  const datasetRecords = await idbGetAll<DatasetRecord>(store.idb, "datasets");
  const assetRecords = await idbGetAll<{
    key: string;
    datasetId: string;
    sha256: string;
    size: number;
  }>(store.idb, "assets");
  const globalRecords = await idbGetAll<GlobalRecord>(store.idb, "globals");
  const extraRecords = await idbGetAll<ArchiveExtraRecord>(store.idb, "extras");
  const recoveryPoints = await idbGetAll<RecoveryPoint>(store.idb, "recovery");
  const prefs = await idbGetAll<{ key: string; value: unknown }>(store.idb, "prefs");
  const history = await idbGetAll<BackupHistoryEntry>(store.idb, "backupHistory");
  return {
    datasets: await Promise.all(
      datasetRecords.map(async (record) => ({
        id: record.id,
        name: record.name,
        updatedAt: record.updatedAt,
        browserSchemaVersion: record.browserSchemaVersion,
        dbSha256: await digest(record.dbBytes),
        byteSize: record.byteSize,
      })),
    ),
    assets: assetRecords
      .map((item) => ({
        key: item.key,
        datasetId: item.datasetId,
        sha256: item.sha256,
        size: item.size,
      }))
      .sort((a, b) => a.key.localeCompare(b.key)),
    globals: await Promise.all(
      globalRecords.map(async (item) => ({
        name: item.name,
        sha256: await digest(item.bytes),
        size: item.size,
      })),
    ),
    extras: await Promise.all(
      extraRecords.map(async (item) => ({
        key: item.key,
        scope: item.scope,
        path: item.path,
        sha256: await digest(item.bytes),
        size: item.size,
      })),
    ),
    recovery: recoveryPoints
      .map((item) => ({
        id: item.id,
        reason: item.reason,
        datasetId: item.datasetId,
        createdAt: item.createdAt,
        sizeBytes: item.sizeBytes,
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    prefs: prefs
      .map((item) => ({ key: item.key, value: item.value }))
      .sort((a, b) => a.key.localeCompare(b.key)),
    backupHistory: history
      .map((item) => ({ id: item.id, createdAt: item.createdAt, status: item.status }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  };
}

export function sortedGlobalNames(records: GlobalRecord[]): string[] {
  return records.map((item) => item.name).sort();
}
