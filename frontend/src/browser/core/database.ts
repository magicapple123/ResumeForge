// SPDX-License-Identifier: Apache-2.0
/** Serialized active-dataset SQLite access with auto-save, rollback and status events. */
import { BrowserError, toStorageWriteError } from "./errors";
import type { DatasetStore } from "./datasetStore";
import type { SaveStatus } from "./model";
import { SqliteConnection, type SqlParam } from "./sqlite";
import type { BrowserDatabasePort, DbSession, RunResult } from "../platform/contracts";

export class BrowserDatabase implements BrowserDatabasePort {
  private readonly store: DatasetStore;
  private connection: SqliteConnection | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private saveStatus: SaveStatus = { status: "idle" };
  private saveListeners = new Set<(status: SaveStatus) => void>();
  private dbGeneration: string | null = null;

  constructor(store: DatasetStore) {
    this.store = store;
  }

  async open(): Promise<void> {
    const record = await this.store.refreshActive();
    this.replaceConnection(new SqliteConnection(this.store.engine, new Uint8Array(record.dbBytes)));
    this.dbGeneration = await this.store.readActiveDbGeneration();
    try {
      this.requireConnection().exec("PRAGMA foreign_keys = ON;");
    } catch (error) {
      throw new BrowserError("storage.openFailed", {
        detail: "cannot open active dataset",
        cause: error,
      });
    }
  }

  private replaceConnection(connection: SqliteConnection): void {
    try {
      this.connection?.close();
    } catch {
      // Closing a broken in-memory handle must not mask the reload.
    }
    this.connection = connection;
  }

  private requireConnection(): SqliteConnection {
    if (!this.connection)
      throw new BrowserError("storage.openFailed", { detail: "database not opened" });
    return this.connection;
  }

  private setSaveStatus(status: SaveStatus): void {
    this.saveStatus = status;
    for (const listener of this.saveListeners) listener(status);
  }

  getSaveStatus(): SaveStatus {
    return this.saveStatus;
  }

  subscribeSave(listener: (status: SaveStatus) => void): () => void {
    this.saveListeners.add(listener);
    return () => this.saveListeners.delete(listener);
  }

  activeDataset() {
    return this.store.activeSummary();
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work);
    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  async reload(): Promise<void> {
    return this.enqueue(async () => {
      await this.open();
      this.setSaveStatus({ status: "idle" });
    });
  }

  async all<T = Record<string, SqlParam>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    await this.queue;
    return this.requireConnection().all<T>(sql, params);
  }

  async get<T = Record<string, SqlParam>>(
    sql: string,
    params: SqlParam[] = [],
  ): Promise<T | undefined> {
    await this.queue;
    return this.requireConnection().get<T>(sql, params);
  }

  async run(sql: string, params: SqlParam[] = []): Promise<RunResult> {
    return this.mutate((tx) => tx.run(sql, params));
  }

  mutate<T>(work: (tx: DbSession) => Promise<T> | T): Promise<T> {
    return this.enqueue(async () => {
      const connection = this.requireConnection();
      // Cross-tab safety: another tab may have written the dataset since we loaded it.
      const persistedGeneration = await this.store.readActiveDbGeneration();
      if (
        this.dbGeneration !== null &&
        persistedGeneration !== null &&
        persistedGeneration !== this.dbGeneration
      ) {
        const conflict = new BrowserError("storage.concurrentWrite", {
          detail: "dataset was updated in another tab",
        });
        this.setSaveStatus({ status: "error", errorCode: conflict.code });
        throw conflict;
      }
      const previous = this.store.activeRecordSync();
      const previousBytes = new Uint8Array(previous.dbBytes);
      this.setSaveStatus({ status: "saving" });
      let inTransaction = false;
      try {
        connection.exec("BEGIN IMMEDIATE;");
        inTransaction = true;
        const tx: DbSession = {
          all: async <R = Record<string, SqlParam>>(sql: string, params: SqlParam[] = []) =>
            connection.all<R>(sql, params),
          get: async <R = Record<string, SqlParam>>(sql: string, params: SqlParam[] = []) =>
            connection.get<R>(sql, params),
          run: async (sql: string, params: SqlParam[] = []) => connection.run(sql, params),
          exec: async (sql: string) => {
            connection.exec(sql);
          },
        };
        const result = await work(tx);
        connection.exec("COMMIT;");
        inTransaction = false;
        const bytes = connection.exportBytes();
        const updatedAt = new Date().toISOString();
        // Atomic compare-and-set: the expected generation is checked inside the
        // same IndexedDB transaction that writes the snapshot (see RF-01).
        await this.store.persistActiveDatabase(bytes, updatedAt, this.dbGeneration);
        this.dbGeneration = this.store.lastWrittenDbGeneration();
        this.setSaveStatus({ status: "saved", at: updatedAt });
        return result;
      } catch (error) {
        if (inTransaction) {
          try {
            connection.exec("ROLLBACK;");
          } catch {
            // The reload below restores the last durable snapshot regardless.
          }
        }
        try {
          this.replaceConnection(new SqliteConnection(this.store.engine, previousBytes));
          this.requireConnection().exec("PRAGMA foreign_keys = ON;");
        } catch {
          // If even the persisted snapshot cannot be opened, surface the original error.
        }
        const normalized = error instanceof BrowserError ? error : toStorageWriteError(error);
        this.setSaveStatus({
          status: "error",
          at: new Date().toISOString(),
          errorCode: normalized.code,
        });
        throw normalized;
      }
    });
  }
}
