// SPDX-License-Identifier: Apache-2.0
/** IndexedDB lifecycle and small promisified helpers for the browser workspace. */
import { BrowserError, toStorageWriteError } from "./errors";

export const IDB_NAME = "resumeforge-browser";
export const IDB_VERSION = 1;
export const IDB_STORES = [
  "datasets",
  "assets",
  "globals",
  "extras",
  "prefs",
  "secrets",
  "recovery",
  "backupHistory",
  "handles",
] as const;
export type IdbStoreName = (typeof IDB_STORES)[number];

/** Key path per store; datasets are addressed by id, globals by file name. */
export const IDB_KEY_PATHS: Record<IdbStoreName, string> = {
  datasets: "id",
  assets: "key",
  globals: "name",
  extras: "key",
  prefs: "key",
  secrets: "key",
  recovery: "id",
  backupHistory: "id",
  handles: "key",
};

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("browser.idb.requestFailed"));
  });
}

export function openBrowserIdb(factory: IDBFactory = indexedDB): Promise<IDBDatabase> {
  if (!factory) {
    return Promise.reject(
      new BrowserError("storage.unsupported", { detail: "IndexedDB unavailable" }),
    );
  }
  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(IDB_NAME, IDB_VERSION);
    } catch (error) {
      reject(new BrowserError("storage.openFailed", { detail: String(error), cause: error }));
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const store of IDB_STORES) {
        if (!db.objectStoreNames.contains(store)) {
          db.createObjectStore(store, { keyPath: IDB_KEY_PATHS[store] });
        }
      }
      const assets = request.transaction!.objectStore("assets");
      if (!assets.indexNames.contains("datasetId")) assets.createIndex("datasetId", "datasetId");
      const extras = request.transaction!.objectStore("extras");
      if (!extras.indexNames.contains("scope")) extras.createIndex("scope", "scope");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      const error = request.error;
      if (error?.name === "VersionError") {
        reject(
          new BrowserError("storage.futureVersion", {
            detail: "IndexedDB version is newer than this app",
          }),
        );
      } else {
        reject(
          new BrowserError("storage.openFailed", {
            detail: error?.message ?? "open failed",
            cause: error,
          }),
        );
      }
    };
    request.onblocked = () =>
      reject(
        new BrowserError("storage.openFailed", {
          detail: "IndexedDB open was blocked by another tab",
        }),
      );
  });
}

export async function idbGet<T>(
  db: IDBDatabase,
  store: IdbStoreName,
  key: IDBValidKey,
): Promise<T | undefined> {
  try {
    const tx = db.transaction(store, "readonly");
    return await requestToPromise<T | undefined>(tx.objectStore(store).get(key));
  } catch (error) {
    throw new BrowserError("storage.readFailed", { detail: String(error), cause: error });
  }
}

export async function idbGetAll<T>(db: IDBDatabase, store: IdbStoreName): Promise<T[]> {
  try {
    const tx = db.transaction(store, "readonly");
    return await requestToPromise<T[]>(tx.objectStore(store).getAll());
  } catch (error) {
    throw new BrowserError("storage.readFailed", { detail: String(error), cause: error });
  }
}

export async function idbGetAllByIndex<T>(
  db: IDBDatabase,
  store: IdbStoreName,
  index: string,
  key: IDBValidKey,
): Promise<T[]> {
  try {
    const tx = db.transaction(store, "readonly");
    return await requestToPromise<T[]>(tx.objectStore(store).index(index).getAll(key));
  } catch (error) {
    throw new BrowserError("storage.readFailed", { detail: String(error), cause: error });
  }
}

export async function idbPut(db: IDBDatabase, store: IdbStoreName, value: unknown): Promise<void> {
  try {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).put(value);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("browser.idb.transactionFailed"));
      tx.onabort = () => reject(tx.error ?? new Error("browser.idb.transactionAborted"));
    });
  } catch (error) {
    throw toStorageWriteError(error);
  }
}

export async function idbDelete(
  db: IDBDatabase,
  store: IdbStoreName,
  key: IDBValidKey,
): Promise<void> {
  try {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).delete(key);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("browser.idb.transactionFailed"));
      tx.onabort = () => reject(tx.error ?? new Error("browser.idb.transactionAborted"));
    });
  } catch (error) {
    throw toStorageWriteError(error);
  }
}

/** Execute a single multi-store transaction. `work` must only await IDB requests from `tx`. */
export async function idbTransaction<T>(
  db: IDBDatabase,
  stores: IdbStoreName[],
  mode: IDBTransactionMode,
  work: (tx: IDBTransaction) => Promise<T> | T,
): Promise<T> {
  let tx: IDBTransaction | null = null;
  let completion: Promise<void> | null = null;
  try {
    tx = db.transaction(stores, mode);
    completion = new Promise<void>((resolve, reject) => {
      tx!.oncomplete = () => resolve();
      tx!.onerror = () => reject(tx!.error ?? new Error("browser.idb.transactionFailed"));
      tx!.onabort = () => reject(tx!.error ?? new Error("browser.idb.transactionAborted"));
    });
    const result = await work(tx);
    await completion;
    return result;
  } catch (error) {
    // A readwrite transaction must be aborted when the caller throws after queueing
    // requests; otherwise queued puts could still auto-commit and diverge from the
    // in-memory rollback performed by BrowserDatabase.mutate.
    if (mode === "readwrite" && tx) {
      try {
        tx.abort();
      } catch {
        /* transaction already finished */
      }
    }
    if (completion) void completion.catch(() => undefined);
    if (mode === "readwrite") throw toStorageWriteError(error);
    throw error instanceof BrowserError
      ? error
      : new BrowserError("storage.readFailed", { detail: String(error), cause: error });
  }
}

export function txRequest<T>(request: IDBRequest<T>): Promise<T> {
  return requestToPromise(request);
}
