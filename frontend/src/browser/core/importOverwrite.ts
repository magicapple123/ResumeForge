// SPDX-License-Identifier: Apache-2.0
/** Lite-edition full overwrite restore: replace the single active library in one transaction. */
import { DESKTOP_CONTRACT } from "./contract";
import { dbGenerationKey, newDbGeneration } from "./dbGeneration";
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

/**
 * Overwrite the active library with a validated Lite backup.
 *
 * The caller must already have passed `inspectBackupBytes` (source/format,
 * member validation, integrity, asset digests and relation checks). This
 * function never creates a second dataset or a hidden recovery point, and the
 * expected generation guard makes a concurrent write abort the restore before
 * anything changes.
 */
export async function overwriteActiveFromPrepared(
  store: DatasetStore,
  prepared: PreparedImport,
  expectedGeneration: string | null,
  options: { fileName?: string; now?: Date } = {},
): Promise<LiteOverwriteResult> {
  if (prepared.shape !== "single" || prepared.datasets.length !== 1) {
    throw new BrowserError("backup.importFailed", {
      detail: "lite restore only accepts a single-library package",
    });
  }
  const dataset = prepared.datasets[0];
  const activeId = store.activeIdSync();
  const current = store.activeRecordSync();
  const now = options.now ?? new Date();
  const nowIso = now.toISOString();
  const generation = newDbGeneration(nowIso);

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
    ...(Object.keys(dataset.entryExtras).length > 0 ? { entryExtras: dataset.entryExtras } : {}),
  };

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

  // Read the current generation and write within the same readwrite transaction.
  const oldAssets = await store.listAssets(activeId);
  const oldExtras = (await store.listExtras()).filter(
    (item) => item.scope === activeId || item.scope === "global",
  );
  const oldGlobals = await store.listGlobals();

  try {
    await idbTransaction(
      store.idb,
      ["datasets", "assets", "extras", "globals", "prefs"],
      "readwrite",
      async (tx) => {
        const storedPref = await txRequest<{ key: string; value: string | null } | undefined>(
          tx.objectStore("prefs").get(dbGenerationKey(activeId)),
        );
        if ((storedPref?.value ?? null) !== (expectedGeneration ?? null)) {
          throw new BrowserError("storage.concurrentWrite", {
            detail: "library changed while restore was being prepared",
          });
        }
        for (const asset of oldAssets) await txRequest(tx.objectStore("assets").delete(asset.key));
        for (const extra of oldExtras) await txRequest(tx.objectStore("extras").delete(extra.key));
        for (const global of oldGlobals)
          await txRequest(tx.objectStore("globals").delete(global.name));
        await txRequest(tx.objectStore("datasets").put(record));
        for (const asset of assetRecords) await txRequest(tx.objectStore("assets").put(asset));
        for (const extra of extraRecords) await txRequest(tx.objectStore("extras").put(extra));
        for (const global of globalRecords) await txRequest(tx.objectStore("globals").put(global));
        await txRequest(tx.objectStore("prefs").put({ key: PREF_LAST_CHANGE, value: nowIso }));
        await txRequest(
          tx.objectStore("prefs").put({ key: dbGenerationKey(activeId), value: generation }),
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
