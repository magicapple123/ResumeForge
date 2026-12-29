// SPDX-License-Identifier: Apache-2.0
/** Persist the active SQLite snapshot together with its cross-tab generation token. */
import { BrowserError, toStorageWriteError } from "./errors";
import { dbGenerationKey, newDbGeneration } from "./dbGeneration";
import { idbTransaction, txRequest } from "./idb";
import type { DatasetRecord } from "./model";
import { copyBytes, PREF_LAST_CHANGE } from "./datasetStoreSupport";

export interface PersistedDatabase {
  record: DatasetRecord;
  generation: string;
}

/**
 * Compare-and-set write of the active SQLite snapshot.
 *
 * The expected generation is compared inside the same IndexedDB readwrite
 * transaction that writes the new bytes, so two tabs cannot both win from the
 * same base snapshot (including the initial `null` generation). Callers must
 * pass the generation their in-memory snapshot was loaded from.
 */
export async function persistActiveDatabaseRecord(
  idb: IDBDatabase,
  current: DatasetRecord,
  activeId: string,
  bytes: Uint8Array,
  updatedAt: string,
  expectedGeneration: string | null,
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
      const genKey = dbGenerationKey(activeId);
      const storedPref = await txRequest<{ key: string; value: string | null } | undefined>(
        tx.objectStore("prefs").get(genKey),
      );
      const storedGeneration = storedPref?.value ?? null;
      if (storedGeneration !== (expectedGeneration ?? null)) {
        throw new BrowserError("storage.concurrentWrite", {
          detail: "dataset was updated in another tab",
        });
      }
      const storedRecord = await txRequest<DatasetRecord | undefined>(
        tx.objectStore("datasets").get(activeId),
      );
      if (!storedRecord) {
        throw new BrowserError("dataset.notFound", { params: { id: activeId } });
      }
      await txRequest(tx.objectStore("datasets").put(updated));
      await txRequest(tx.objectStore("prefs").put({ key: PREF_LAST_CHANGE, value: updatedAt }));
      await txRequest(tx.objectStore("prefs").put({ key: genKey, value: generation }));
    });
  } catch (error) {
    throw toStorageWriteError(error);
  }
  return { record: updated, generation };
}
