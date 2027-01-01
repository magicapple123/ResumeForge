// SPDX-License-Identifier: Apache-2.0
/** Lite-edition full overwrite restore: replace the single active library in one transaction. */
import { DESKTOP_CONTRACT } from "./contract";
import {
  assetRevisionKey,
  dbGenerationKey,
  newChangeToken,
  newDbGeneration,
  type RestoreExpectation,
} from "./dbGeneration";
import { BrowserError, toStorageWriteError } from "./errors";
import { extraKey, PREF_LAST_CHANGE, type DatasetStore } from "./datasetStore";
import { sha256Hex } from "./hash";
import { idbTransaction, txRequest } from "./idb";
import type { PreparedImport } from "./backup/types";
import {
  BROWSER_DATA_VERSION,
  type ArchiveExtraRecord,
  type AssetRecord,
  type DatasetRecord,
  type GlobalRecord,
} from "./model";
import type { PrefRecord } from "./datasetStore";

export interface LiteOverwriteResult {
  activeDatasetId: string;
  rowCount: number;
  tableCounts: Record<string, number>;
  assetCount: number;
  warnings: string[];
  replacedAt: string;
}

function arrayBufferOf(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer;
}

function storedToken(row: PrefRecord<string | null> | undefined): string | null {
  return row?.value ?? null;
}

/**
 * Overwrite the active library with a validated Lite backup.
 *
 * The caller must already have passed `inspectBackupBytes` (source/format,
 * member validation, integrity, asset digests and relation checks) and must pass
 * the {@link RestoreExpectation} captured when the preview started — never a
 * generation re-read right before the restore, which would defeat the guard.
 *
 * The generation check, the cleanup of the previous library and every write run
 * inside one IndexedDB readwrite transaction. If another tab saved a database
 * snapshot or changed an attachment since the preview started, the transaction
 * aborts before touching anything. This function never creates a second dataset
 * or a hidden recovery point.
 */
export async function overwriteActiveFromPrepared(
  store: DatasetStore,
  prepared: PreparedImport,
  expected: RestoreExpectation,
  options: { fileName?: string; now?: Date } = {},
): Promise<LiteOverwriteResult> {
  if (prepared.shape !== "single" || prepared.datasets.length !== 1) {
    throw new BrowserError("backup.importFailed", {
      detail: "lite restore only accepts a single-library package",
    });
  }
  if (!expected || typeof expected !== "object" || !("generation" in expected)) {
    throw new BrowserError("backup.importFailed", {
      detail: "restore requires the library state captured at preview time",
    });
  }
  const dataset = prepared.datasets[0];
  const activeId = store.activeIdSync();
  const now = options.now ?? new Date();
  const nowIso = now.toISOString();
  const generation = newDbGeneration(nowIso);

  const assetRecords: AssetRecord[] = dataset.assets.map((asset) => ({
    key: `${activeId}\u0000${asset.category}\u0000${asset.name}`,
    datasetId: activeId,
    category: asset.category,
    name: asset.name,
    bytes: arrayBufferOf(asset.bytes),
    size: asset.size,
    sha256: asset.sha256,
  }));

  const globalRecords: GlobalRecord[] = [];
  for (const [name, bytes] of prepared.globals) {
    globalRecords.push({
      name,
      bytes: arrayBufferOf(bytes),
      size: bytes.byteLength,
      sha256: await sha256Hex(bytes),
    });
  }

  const extraRecords: ArchiveExtraRecord[] = [];
  const seenExtraKeys = new Set<string>();
  for (const extra of prepared.extras) {
    const scope = extra.scope === "global" ? "global" : activeId;
    const key = extraKey(scope, extra.path);
    if (seenExtraKeys.has(key)) continue;
    seenExtraKeys.add(key);
    extraRecords.push({
      key,
      scope,
      path: extra.path,
      bytes: arrayBufferOf(extra.bytes),
      size: extra.bytes.byteLength,
      sha256: await sha256Hex(extra.bytes),
    });
  }

  try {
    await idbTransaction(
      store.idb,
      ["datasets", "assets", "extras", "globals", "prefs"],
      "readwrite",
      async (tx) => {
        const prefs = tx.objectStore("prefs");
        const generationRow = await txRequest<PrefRecord<string | null> | undefined>(
          prefs.get(dbGenerationKey(activeId)),
        );
        const assetRow = await txRequest<PrefRecord<string | null> | undefined>(
          prefs.get(assetRevisionKey(activeId)),
        );
        if (
          storedToken(generationRow) !== (expected.generation ?? null) ||
          storedToken(assetRow) !== (expected.assetRevision ?? null)
        ) {
          throw new BrowserError("storage.concurrentWrite", {
            detail: "library changed after the restore preview was prepared",
          });
        }
        const storedRecord = await txRequest<DatasetRecord | undefined>(
          tx.objectStore("datasets").get(activeId),
        );
        const current = storedRecord ?? store.activeRecordSync();
        const record: DatasetRecord = {
          id: activeId,
          name: current.name,
          createdAt: current.createdAt,
          updatedAt: nowIso,
          source: "imported",
          schemaRevision: dataset.schemaRevision || DESKTOP_CONTRACT.schemaRevision,
          schemaEpoch: DESKTOP_CONTRACT.schemaEpoch,
          backupFormat: prepared.formatVersion,
          browserSchemaVersion: BROWSER_DATA_VERSION,
          dbBytes: arrayBufferOf(dataset.dbBytes),
          byteSize: dataset.dbBytes.byteLength,
          assetCount: dataset.assets.length,
          sourceInfo: {
            importedAt: nowIso,
            sourceAppVersion: prepared.sourceAppVersion,
            sourceId: dataset.sourceId,
            sourceFileName: options.fileName,
            originalManifest: dataset.originalManifest,
          },
          ...(Object.keys(dataset.manifestExtras).length > 0
            ? { manifestExtras: dataset.manifestExtras }
            : {}),
          ...(Object.keys(dataset.entryExtras).length > 0
            ? { entryExtras: dataset.entryExtras }
            : {}),
        };
        // Cleanup happens inside the same transaction: pre-reading the old
        // records outside would delete a stale list and miss concurrent writes.
        await deleteWhere(
          tx.objectStore("assets"),
          (row: AssetRecord) => row.datasetId === activeId,
        );
        await deleteWhere(
          tx.objectStore("extras"),
          (row: ArchiveExtraRecord) => row.scope === activeId || row.scope === "global",
        );
        await deleteWhere(tx.objectStore("globals"), () => true);
        await txRequest(tx.objectStore("datasets").put(record));
        for (const asset of assetRecords) await txRequest(tx.objectStore("assets").put(asset));
        for (const extra of extraRecords) await txRequest(tx.objectStore("extras").put(extra));
        for (const global of globalRecords) await txRequest(tx.objectStore("globals").put(global));
        await txRequest(prefs.put({ key: PREF_LAST_CHANGE, value: nowIso }));
        await txRequest(prefs.put({ key: dbGenerationKey(activeId), value: generation }));
        await txRequest(
          prefs.put({
            key: assetRevisionKey(activeId),
            value: newChangeToken(nowIso),
          }),
        );
      },
    );
  } catch (error) {
    throw toStorageWriteError(error);
  }
  await store.refreshActive();
  return {
    activeDatasetId: activeId,
    rowCount: dataset.rowCount,
    tableCounts: dataset.tableCounts,
    assetCount: dataset.assetCount,
    warnings: prepared.warnings,
    replacedAt: nowIso,
  };
}

/** Delete every record matching `predicate` using a cursor inside the caller's transaction. */
function deleteWhere<T>(store: IDBObjectStore, predicate: (value: T) => boolean): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const request = store.openCursor();
    request.onerror = () => reject(request.error ?? new BrowserError("storage.writeFailed"));
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) {
        resolve();
        return;
      }
      if (predicate(cursor.value as T)) cursor.delete();
      cursor.continue();
    };
  });
}
