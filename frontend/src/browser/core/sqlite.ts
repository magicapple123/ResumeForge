// SPDX-License-Identifier: Apache-2.0
/** Synchronous SQLite access via the official SQLite WASM build (FTS5 enabled). */
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";

export type SqlParam = number | string | Uint8Array | null;
export type Row = Record<string, SqlParam>;
export type SqlEngine = Awaited<ReturnType<typeof sqlite3InitModule>>;
/** Historical alias used by backup modules; now backed by SQLite WASM, not sql.js. */
export type SqlJsStatic = SqlEngine;

export interface RunResult {
  changes: number;
  lastInsertRowid: number;
}

let enginePromise: Promise<SqlEngine> | null = null;

/** Initialize SQLite WASM once. In Node tests the package's node build is used. */
export function initSqlEngine(): Promise<SqlEngine> {
  enginePromise ??= sqlite3InitModule();
  return enginePromise;
}

export function resetSqlEngineForTests(): void {
  enginePromise = null;
}

const DESERIALIZE_FLAGS = 1 | 2; // FREEONCLOSE | RESIZEABLE

export class SqliteConnection {
  private readonly engine: SqlEngine;
  private db: InstanceType<SqlEngine["oo1"]["DB"]> | null;

  constructor(engine: SqlEngine, bytes?: Uint8Array) {
    this.engine = engine;
    this.db = new engine.oo1.DB(":memory:", "c");
    if (bytes) {
      try {
        const dbPointer = this.db.pointer;
        if (dbPointer === undefined) throw new Error("browser.sqlite.pointerUnavailable");
        // Desktop snapshots are produced in WAL mode. An in-memory database has no -wal
        // sidecar, so clear the WAL read/write version bytes (18/19) before deserialising.
        const normalized = bytes.slice();
        if (normalized.byteLength >= 20 && normalized[18] === 2) normalized[18] = 1;
        if (normalized.byteLength >= 20 && normalized[19] === 2) normalized[19] = 1;
        const pointer = engine.wasm.allocFromTypedArray(normalized);
        const rc = engine.capi.sqlite3_deserialize(
          dbPointer,
          "main",
          pointer,
          normalized.byteLength,
          normalized.byteLength,
          DESERIALIZE_FLAGS,
        );
        if (rc !== 0) throw new Error("browser.sqlite.deserializeFailed");
      } catch (error) {
        this.close();
        throw error;
      }
    }
  }

  private requireDb(): InstanceType<SqlEngine["oo1"]["DB"]> {
    if (!this.db) throw new Error("browser.sqlite.closed");
    return this.db;
  }

  all<T = Row>(sql: string, params: SqlParam[] = []): T[] {
    const db = this.requireDb();
    if (params.length === 0) {
      return db.exec({ sql, rowMode: "object", returnValue: "resultRows" }) as unknown as T[];
    }
    return db.exec({
      sql,
      bind: params,
      rowMode: "object",
      returnValue: "resultRows",
    }) as unknown as T[];
  }

  get<T = Row>(sql: string, params: SqlParam[] = []): T | undefined {
    const rows = this.all<T>(sql, params);
    return rows[0];
  }

  run(sql: string, params: SqlParam[] = []): RunResult {
    const db = this.requireDb();
    if (params.length === 0) db.exec(sql);
    else db.exec({ sql, bind: params });
    const changes = Number(db.changes());
    const row = db.exec({
      sql: "SELECT last_insert_rowid()",
      rowMode: "array",
      returnValue: "resultRows",
    });
    const lastInsertRowid = Number((row?.[0]?.[0] as number | undefined) ?? 0);
    return { changes, lastInsertRowid };
  }

  exec(sql: string): void {
    this.requireDb().exec(sql);
  }

  exportBytes(): Uint8Array {
    const db = this.requireDb();
    if (!db.pointer) throw new Error("browser.sqlite.pointerUnavailable");
    return this.engine.capi.sqlite3_js_db_export(db.pointer);
  }

  close(): void {
    try {
      this.db?.close();
    } finally {
      this.db = null;
    }
  }
}

export function openSqlite(engine: SqlEngine, bytes: Uint8Array): SqliteConnection {
  const connection = new SqliteConnection(engine, bytes);
  connection.exec("PRAGMA foreign_keys = ON;");
  return connection;
}
