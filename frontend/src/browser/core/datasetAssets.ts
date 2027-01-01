// SPDX-License-Identifier: Apache-2.0
/** Atomic attachment mutations: asset row, dataset assetCount and attachment revision token. */
import { assetRevisionKey, newChangeToken } from "./dbGeneration";
import { idbTransaction, txRequest } from "./idb";
import type { AssetRecord, DatasetRecord } from "./model";

export interface AssetHost {
  idb: IDBDatabase;
  now: () => Date;
}

export interface AssetWrite {
  put?: AssetRecord;
  removeKey?: string;
}

/**
 * Apply one attachment change in a single readwrite transaction. Writing the
 * revision token here is what lets an overwrite-restore preview notice that an
 * attachment changed in another tab after its preview started (R01).
 */
export async function persistAssetChange(
  host: AssetHost,
  datasetId: string,
  write: AssetWrite,
): Promise<DatasetRecord | null> {
  const at = host.now().toISOString();
  let updated: DatasetRecord | null = null;
  await idbTransaction(host.idb, ["assets", "datasets", "prefs"], "readwrite", async (tx) => {
    const existing = await txRequest<AssetRecord[]>(
      tx.objectStore("assets").index("datasetId").getAll(datasetId),
    );
    if (write.put) {
      await txRequest(tx.objectStore("assets").put(write.put));
    } else if (write.removeKey) {
      await txRequest(tx.objectStore("assets").delete(write.removeKey));
    }
    const size = existing.length;
    const count = write.put
      ? existing.some((item) => item.key === write.put?.key)
        ? size
        : size + 1
      : existing.filter((item) => item.key !== write.removeKey).length;
    const dataset = await txRequest<DatasetRecord | undefined>(
      tx.objectStore("datasets").get(datasetId),
    );
    if (dataset) {
      updated = { ...dataset, assetCount: count, updatedAt: at };
      await txRequest(tx.objectStore("datasets").put(updated));
    }
    await txRequest(
      tx.objectStore("prefs").put({
        key: assetRevisionKey(datasetId),
        value: newChangeToken(at),
      }),
    );
  });
  return updated;
}
