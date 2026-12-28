// SPDX-License-Identifier: Apache-2.0
/** Atomic persistence of a validated backup into IndexedDB (new datasets or explicit replace). */
import { DESKTOP_CONTRACT } from "./contract";
import { BrowserError, toStorageWriteError } from "./errors";
import { PREF_LAST_CHANGE, extraKey, randomDatasetId, type DatasetStore } from "./datasetStore";
import { idbTransaction, txRequest } from "./idb";
import { mergeGlobalMembers } from "./backup/globals";
import { previewFromPrepared } from "./backup/inspect";
import type { BackupImportOptions, BackupImportResult, PreparedImport } from "./backup/types";
import {
  BROWSER_DATA_VERSION,
  type ArchiveExtraRecord,
  type AssetRecord,
  type DatasetRecord,
  type GlobalRecord,
  type RecoveryPoint,
} from "./model";
import { sha256Hex } from "./hash";

function copyBytes(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer;
}

function uniqueName(base: string, taken: Set<string>): string {
  const cleaned = base.trim().replace(/\s+/g, " ") || DESKTOP_CONTRACT.defaultDatasetName;
  if (!taken.has(cleaned)) {
    taken.add(cleaned);
    return cleaned;
  }
  let index = 2;
  while (taken.has(`${cleaned} (${index})`)) index += 1;
  const name = `${cleaned} (${index})`;
  taken.add(name);
  return name;
}

function extraCollisionPath(base: string, index: number): string {
  return `browser-extras/import-${index}/${base.replace(/^\/+/, "")}`;
}

/** Apply a fully validated import. Throws before committing on any failure. */
export async function applyPreparedImport(
  store: DatasetStore,
  prepared: PreparedImport,
  options: BackupImportOptions,
  now: Date = new Date(),
): Promise<BackupImportResult> {
  const existingDatasets = await store.listDatasets();
  const existingRecords = await Promise.all(
    existingDatasets.map((item) => store.getDatasetRecord(item.id)),
  );
  const mode = options.mode;
  if (mode === "replace") {
    if (prepared.datasets.length !== 1) {
      throw new BrowserError("backup.importFailed", {
        detail: "replace mode requires a single-dataset backup",
      });
    }
    if (!options.replaceDatasetId)
      throw new BrowserError("backup.importFailed", { detail: "replaceDatasetId required" });
    if (!existingRecords.some((item) => item.id === options.replaceDatasetId)) {
      throw new BrowserError("dataset.notFound", { params: { id: options.replaceDatasetId } });
    }
  }
  const nowIso = now.toISOString();
  const takenNames = new Set(existingRecords.map((item) => item.name));
  const takenIds = new Set(existingRecords.map((item) => item.id));
  const target =
    mode === "replace"
      ? existingRecords.find((item) => item.id === options.replaceDatasetId)!
      : null;
  const idBySource = new Map<string, string>();
  const records: DatasetRecord[] = [];
  const assetRecords: AssetRecord[] = [];
  const warnings = new Set(prepared.warnings);
  const primarySourceId = prepared.activeSourceId;

  for (const dataset of prepared.datasets) {
    let newId: string;
    if (mode === "replace" && dataset.sourceId === primarySourceId) {
      newId = target!.id;
    } else {
      do {
        newId = randomDatasetId();
      } while (takenIds.has(newId));
    }
    takenIds.add(newId);
    idBySource.set(dataset.sourceId, newId);
    let name: string;
    if (mode === "replace" && dataset.sourceId === primarySourceId) name = target!.name;
    else {
      const base =
        prepared.datasets.length === 1 && options.name?.trim() ? options.name.trim() : dataset.name;
      name = uniqueName(base, takenNames);
    }
    const isPrimary = dataset.sourceId === primarySourceId;
    const manifestExtras = {
      ...dataset.manifestExtras,
      ...(isPrimary ? prepared.manifestExtras : {}),
    };
    const record: DatasetRecord = {
      id: newId,
      name,
      createdAt:
        mode === "replace" && dataset.sourceId === primarySourceId ? target!.createdAt : nowIso,
      updatedAt: nowIso,
      source: mode === "replace" ? "replaced" : "imported",
      schemaRevision: dataset.schemaRevision,
      schemaEpoch: DESKTOP_CONTRACT.schemaEpoch,
      backupFormat: prepared.formatVersion,
      browserSchemaVersion: BROWSER_DATA_VERSION,
      dbBytes: copyBytes(dataset.dbBytes),
      byteSize: dataset.dbBytes.byteLength,
      assetCount: dataset.assets.length,
      sourceInfo: {
        importedAt: nowIso,
        sourceAppVersion: prepared.sourceAppVersion,
        sourceId: dataset.sourceId,
        sourceFileName: options.fileName,
        originalManifest: dataset.originalManifest,
      },
      ...(Object.keys(manifestExtras).length > 0 ? { manifestExtras } : {}),
      ...(Object.keys(dataset.entryExtras).length > 0 ? { entryExtras: dataset.entryExtras } : {}),
      ...(dataset.extraMetadata ? { extraMetadata: dataset.extraMetadata } : {}),
    };
    records.push(record);
    for (const asset of dataset.assets) {
      assetRecords.push({
        key: `${newId}\u0000${asset.category}\u0000${asset.name}`,
        datasetId: newId,
        category: asset.category,
        name: asset.name,
        bytes: copyBytes(asset.bytes),
        size: asset.size,
        sha256: asset.sha256,
      });
    }
  }
  const primaryNewId = idBySource.get(primarySourceId) ?? records[0].id;

  // Merge globals conservatively: existing profiles/settings/fonts win on conflict.
  const existingGlobals = await store.listGlobals();
  const existingGlobalMap = new Map(
    existingGlobals.map((item) => [item.name, new Uint8Array(item.bytes)]),
  );
  const mergedGlobalMap = mergeGlobalMembers(existingGlobalMap, prepared.globals);
  let globalsChanged = false;
  const globalRecords: GlobalRecord[] = [];
  for (const [name, bytes] of mergedGlobalMap) {
    const before = existingGlobalMap.get(name);
    const changed =
      !before ||
      before.byteLength !== bytes.byteLength ||
      !before.every((value, index) => value === bytes[index]);
    globalsChanged = globalsChanged || changed;
    if (changed || !existingGlobals.some((item) => item.name === name)) {
      globalRecords.push({
        name,
        bytes: copyBytes(bytes),
        size: bytes.byteLength,
        sha256: await sha256Hex(bytes),
      });
    }
  }
  if (globalsChanged && existingGlobalMap.size > 0 && prepared.globals.size > 0) {
    warnings.add("global_config_merged");
  }

  // Preserve unknown archive members; namespace only genuine path collisions.
  const existingExtras = (await store.listExtras()).filter(
    (item) => item.scope !== (target?.id ?? "__none__") || mode !== "replace",
  );
  const extraRecords: ArchiveExtraRecord[] = [];
  const knownExtras = new Map(existingExtras.map((item) => [item.key, item]));
  for (const extra of prepared.extras) {
    const scope =
      extra.scope === "global" ? "global" : (idBySource.get(extra.scope) ?? primaryNewId);
    let path = extra.path;
    let key = extraKey(scope, path);
    let suffix = 2;
    while (knownExtras.has(key) && !sameBytes(knownExtras.get(key)!.bytes, extra.bytes)) {
      path = extraCollisionPath(extra.path, suffix);
      key = extraKey(scope, path);
      suffix += 1;
    }
    if (knownExtras.has(key)) continue;
    const record: ArchiveExtraRecord = {
      key,
      scope,
      path,
      bytes: copyBytes(extra.bytes),
      size: extra.bytes.byteLength,
      sha256: await sha256Hex(extra.bytes),
    };
    knownExtras.set(key, record);
    extraRecords.push(record);
  }

  let recoveryPoint: RecoveryPoint | null = null;
  const oldAssets = mode === "replace" && target ? await store.listAssets(target.id) : [];
  const oldExtras =
    mode === "replace" && target
      ? (await store.listExtras()).filter((item) => item.scope === target.id)
      : [];
  if (mode === "replace" && target) {
    recoveryPoint = await store.buildSnapshot(target.id, "import-replace");
    if (!recoveryPoint) throw new BrowserError("dataset.notFound", { params: { id: target.id } });
  }
  const stores =
    mode === "replace"
      ? (["datasets", "assets", "extras", "globals", "prefs", "recovery"] as const)
      : (["datasets", "assets", "extras", "globals", "prefs"] as const);
  try {
    await idbTransaction(store.idb, [...stores], "readwrite", async (tx) => {
      if (mode === "replace" && target) {
        for (const asset of oldAssets) await txRequest(tx.objectStore("assets").delete(asset.key));
        for (const extra of oldExtras) await txRequest(tx.objectStore("extras").delete(extra.key));
        await txRequest(tx.objectStore("recovery").put(recoveryPoint));
      }
      for (const record of records) await txRequest(tx.objectStore("datasets").put(record));
      for (const asset of assetRecords) await txRequest(tx.objectStore("assets").put(asset));
      for (const extra of extraRecords) await txRequest(tx.objectStore("extras").put(extra));
      for (const global of globalRecords) await txRequest(tx.objectStore("globals").put(global));
      await txRequest(tx.objectStore("prefs").put({ key: PREF_LAST_CHANGE, value: nowIso }));
    });
  } catch (error) {
    throw toStorageWriteError(error);
  }
  await store.refreshActive();

  const imported = records.map((record) => {
    const source = prepared.datasets.find((item) => idBySource.get(item.sourceId) === record.id)!;
    return {
      id: record.id,
      name: record.name,
      sourceId: source.sourceId,
      rowCount: source.rowCount,
      assetCount: source.assetCount,
    };
  });
  return {
    mode,
    formatVersion: prepared.formatVersion,
    imported,
    activeDatasetId: store.activeIdSync(),
    ...(mode === "replace" && target ? { replacedDatasetId: target.id } : {}),
    ...(recoveryPoint ? { recoveryPointId: recoveryPoint.id } : {}),
    preview: { ...previewFromPrepared(prepared), warnings: [...warnings] },
  };
}

function sameBytes(left: ArrayBuffer | Uint8Array, right: Uint8Array): boolean {
  const bytes = left instanceof Uint8Array ? left : new Uint8Array(left);
  if (bytes.byteLength !== right.byteLength) return false;
  for (let index = 0; index < bytes.byteLength; index += 1)
    if (bytes[index] !== right[index]) return false;
  return true;
}
