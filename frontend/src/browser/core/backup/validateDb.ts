// SPDX-License-Identifier: Apache-2.0
/** Validate a SQLite member against the frozen desktop schema and sanitise credentials. */
import { DESKTOP_CONTRACT } from "../contract";
import { BrowserError } from "../errors";
import { openSqlite, type SqlJsStatic } from "../sqlite";
import {
  assertMailCredentialsGone,
  assertNoResidualSecrets,
  collectDatabaseSecrets,
  stripDatabaseSecrets,
  tableExists,
} from "./sanitize";

export interface ValidatedDatabase {
  dbBytes: Uint8Array;
  tableCounts: Record<string, number>;
  originalTableCounts: Record<string, number>;
  rowCount: number;
  databaseSecrets: string[];
  mailCredentialsRemoved: number;
  mailAccountsMarkedReauth: number;
}

const APP_TABLES = new Set(DESKTOP_CONTRACT.tables);
const ALLOWED_SHADOW_PREFIXES = ["sqlite_", "knowledge_fts", "search_fts"];

function countRows(conn: ReturnType<typeof openSqlite>, tables: string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const table of tables) {
    const row = conn.get<{ count: number }>(
      `SELECT COUNT(*) AS count FROM "${table.replace(/"/g, '""')}"`,
    );
    counts[table] = Number(row?.count ?? 0);
  }
  return counts;
}

/** Validate revision/tables/row counts, strip secrets and verify residuals are gone. */
export async function validateAndSanitizeDatabase(
  engine: SqlJsStatic,
  bytes: Uint8Array,
  options: {
    label: string;
    manifest: Record<string, unknown>;
    expectedTables?: Record<string, number>;
    sanitize?: boolean;
  },
): Promise<ValidatedDatabase> {
  let conn;
  try {
    conn = openSqlite(engine, bytes);
  } catch (error) {
    throw new BrowserError("backup.integrity", {
      detail: `${options.label}: cannot open SQLite`,
      cause: error,
    });
  }
  try {
    let integrity: string;
    let tables: string[];
    try {
      integrity = String(
        conn.get<{ integrity_check: string }>("PRAGMA integrity_check")?.integrity_check ?? "",
      );
      tables = conn
        .all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table'")
        .map((row) => String(row.name));
    } catch (error) {
      throw new BrowserError("backup.integrity", {
        detail: `${options.label}: corrupt SQLite`,
        cause: error,
      });
    }
    if (integrity !== "ok")
      throw new BrowserError("backup.integrity", {
        detail: `${options.label}: integrity_check=${integrity}`,
      });
    const tableSet = new Set(tables);
    if (!tableSet.has("app_schema_epoch")) {
      throw new BrowserError("backup.unsupportedSchema", {
        detail: "missing app_schema_epoch (ResumeForge 1.x or foreign database)",
        params: {
          requiredVersion: DESKTOP_CONTRACT.appVersion,
          expectedRevision: DESKTOP_CONTRACT.schemaRevision,
        },
      });
    }
    const epoch = Number(
      conn.get<{ epoch: number }>("SELECT epoch FROM app_schema_epoch LIMIT 1")?.epoch,
    );
    if (!Number.isInteger(epoch) || epoch !== DESKTOP_CONTRACT.schemaEpoch) {
      throw new BrowserError("backup.unsupportedSchema", {
        detail: `schema epoch ${epoch} is not supported`,
        params: {
          requiredVersion: DESKTOP_CONTRACT.appVersion,
          expectedRevision: DESKTOP_CONTRACT.schemaRevision,
        },
      });
    }
    const revisionRow = conn.get<{ version_num: string }>(
      "SELECT version_num FROM alembic_version LIMIT 1",
    );
    const revision = String(revisionRow?.version_num ?? "");
    if (revision !== DESKTOP_CONTRACT.schemaRevision) {
      throw new BrowserError("backup.unsupportedSchema", {
        detail: `database revision ${revision || "(none)"} != ${DESKTOP_CONTRACT.schemaRevision}`,
        params: {
          requiredVersion: DESKTOP_CONTRACT.appVersion,
          expectedRevision: DESKTOP_CONTRACT.schemaRevision,
        },
      });
    }
    const declaredRevision = options.manifest.alembic_revision;
    if (declaredRevision && typeof declaredRevision === "string" && declaredRevision !== revision) {
      throw new BrowserError("backup.rowMismatch", {
        detail: "manifest alembic_revision mismatch",
      });
    }
    const missing = DESKTOP_CONTRACT.tables.filter((table) => !tableSet.has(table));
    if (missing.length > 0) {
      throw new BrowserError("backup.unsupportedSchema", {
        detail: `missing tables: ${missing.slice(0, 4).join(", ")}`,
        params: {
          requiredVersion: DESKTOP_CONTRACT.appVersion,
          expectedRevision: DESKTOP_CONTRACT.schemaRevision,
        },
      });
    }
    const unexpected = tables.filter(
      (table) =>
        !APP_TABLES.has(table) &&
        table !== "alembic_version" &&
        !ALLOWED_SHADOW_PREFIXES.some((prefix) => table.startsWith(prefix)),
    );
    if (unexpected.length > 0) {
      throw new BrowserError("backup.unsupportedSchema", {
        detail: `unknown tables: ${unexpected.slice(0, 4).join(", ")}`,
        params: {
          requiredVersion: DESKTOP_CONTRACT.appVersion,
          expectedRevision: DESKTOP_CONTRACT.schemaRevision,
        },
      });
    }
    const originalTableCounts = countRows(conn, DESKTOP_CONTRACT.tables);
    const expected = options.expectedTables ?? {};
    for (const [table, expectedCount] of Object.entries(expected)) {
      if (typeof expectedCount !== "number" || originalTableCounts[table] !== expectedCount) {
        throw new BrowserError("backup.rowMismatch", { params: { table, label: options.label } });
      }
    }
    const databaseSecrets = collectDatabaseSecrets(conn);
    const mailCredentialsRemoved = tableExists(conn, DESKTOP_CONTRACT.mailCredentialTable)
      ? Number(
          conn.get<{ count: number }>(
            `SELECT COUNT(*) AS count FROM ${DESKTOP_CONTRACT.mailCredentialTable}`,
          )?.count ?? 0,
        )
      : 0;
    const mailAccountsMarkedReauth = tableExists(conn, DESKTOP_CONTRACT.mailAccountTable)
      ? Number(
          conn.get<{ count: number }>(
            `SELECT COUNT(*) AS count FROM ${DESKTOP_CONTRACT.mailAccountTable} WHERE status != ?`,
            [DESKTOP_CONTRACT.mailReauthStatus],
          )?.count ?? 0,
        )
      : 0;
    if (options.sanitize !== false) {
      stripDatabaseSecrets(conn);
      assertMailCredentialsGone(conn);
      const cleanBytes = conn.exportBytes();
      assertNoResidualSecrets(cleanBytes, [], databaseSecrets);
      let cleanConn;
      try {
        cleanConn = openSqlite(engine, cleanBytes);
        const tableCounts = countRows(cleanConn, DESKTOP_CONTRACT.tables);
        const rowCount = Object.values(tableCounts).reduce((sum, value) => sum + value, 0);
        return {
          dbBytes: cleanBytes,
          tableCounts,
          originalTableCounts,
          rowCount,
          databaseSecrets,
          mailCredentialsRemoved,
          mailAccountsMarkedReauth,
        };
      } finally {
        cleanConn?.close();
      }
    }
    return {
      dbBytes: bytes,
      tableCounts: originalTableCounts,
      originalTableCounts,
      rowCount: Object.values(originalTableCounts).reduce((sum, value) => sum + value, 0),
      databaseSecrets,
      mailCredentialsRemoved,
      mailAccountsMarkedReauth,
    };
  } finally {
    conn.close();
  }
}
