// SPDX-License-Identifier: Apache-2.0
/** Persist the active SQLite snapshot together with its cross-tab generation token. */
import { dbGenerationKey, newDbGeneration } from "./dbGeneration";
import { toStorageWriteError } from "./errors";
import { idbTransaction, txRequest } from "./idb";
import type { DatasetRecord } from "./model";
import { copyBytes, PREF_LAST_CHANGE } from "./datasetStoreSupport";

export interface PersistedDatabase {
  record: DatasetRecord;
  generation: string;
}

export async function persistActiveDatabaseRecord(
  idb: IDBDatabase,
  current: DatasetRecord,
  activeId: string,
  bytes: Uint8Array,
  updatedAt: string,
): Promise<PersistedDatabase> {
  const generation = newDbGeneration(updatedAt);
  const updated: DatasetRecord = {
    ...current,
    dbBytes: copyBytes(bytes),
    byteSize: bytes.byteLength,
    updatedAt,
  };
  try {
    await idbTransaction(idb, ["datasets", "prefs"], "readwrite", async (tx) => {
      await txRequest(tx.objectStore("datasets").put(updated));
      await txRequest(tx.objectStore("prefs").put({ key: PREF_LAST_CHANGE, value: updatedAt }));
      await txRequest(
        tx.objectStore("prefs").put({ key: dbGenerationKey(activeId), value: generation }),
      );
    });
  } catch (error) {
    throw toStorageWriteError(error);
  }
  return { record: updated, generation };
}
