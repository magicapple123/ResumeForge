// SPDX-License-Identifier: Apache-2.0
/** Browser storage persistence, quota estimate and user-visible status. */
import type { StoragePort, StorageStatus } from "../platform/contracts";

interface StorageManagerLike {
  persisted?: () => Promise<boolean>;
  persist?: () => Promise<boolean>;
  estimate?: () => Promise<{ usage?: number; quota?: number }>;
}

export interface StorageDeps {
  storage?: StorageManagerLike;
  now?: () => Date;
}

function defaultStorage(): StorageManagerLike | undefined {
  if (typeof navigator === "undefined") return undefined;
  return (navigator as Navigator & { storage?: StorageManagerLike }).storage;
}

async function estimateOf(storage: StorageManagerLike | undefined): Promise<{
  usageBytes?: number;
  quotaBytes?: number;
  usagePercent?: number;
  estimatedAt: string;
}> {
  const estimatedAt = new Date().toISOString();
  if (!storage?.estimate) return { estimatedAt };
  try {
    const value = await storage.estimate();
    const usageBytes =
      typeof value.usage === "number" && Number.isFinite(value.usage) ? value.usage : undefined;
    const quotaBytes =
      typeof value.quota === "number" && Number.isFinite(value.quota) ? value.quota : undefined;
    const usagePercent =
      usageBytes !== undefined && quotaBytes && quotaBytes > 0
        ? Math.min(100, (usageBytes / quotaBytes) * 100)
        : undefined;
    return { usageBytes, quotaBytes, usagePercent, estimatedAt };
  } catch {
    return { estimatedAt };
  }
}

/** Build the storage status object from injectable manager for testability. */
export async function readStorageStatus(deps: StorageDeps = {}): Promise<StorageStatus> {
  const storage = deps.storage ?? defaultStorage();
  const estimate = await estimateOf(storage);
  if (!storage?.persisted || !storage?.persist) {
    return { persistenceSupported: false, persisted: null, permission: "unsupported", ...estimate };
  }
  try {
    const persisted = await storage.persisted();
    return {
      persistenceSupported: true,
      persisted,
      permission: persisted ? "granted" : "prompt",
      ...estimate,
    };
  } catch {
    return { persistenceSupported: true, persisted: null, permission: "error", ...estimate };
  }
}

/** Request persistent storage; false/throw are surfaced, never treated as granted. */
export async function requestPersistentStorage(deps: StorageDeps = {}): Promise<StorageStatus> {
  const storage = deps.storage ?? defaultStorage();
  const estimate = await estimateOf(storage);
  if (!storage?.persist) {
    return { persistenceSupported: false, persisted: null, permission: "unsupported", ...estimate };
  }
  try {
    const granted = await storage.persist();
    return {
      persistenceSupported: true,
      persisted: granted,
      permission: granted ? "granted" : "denied",
      ...estimate,
    };
  } catch {
    return { persistenceSupported: true, persisted: null, permission: "error", ...estimate };
  }
}

export function createStoragePort(deps: StorageDeps = {}): StoragePort {
  return {
    getStatus: (options) =>
      options?.requestPersist ? requestPersistentStorage(deps) : readStorageStatus(deps),
    requestPersist: () => requestPersistentStorage(deps),
    refreshEstimate: () => readStorageStatus(deps),
  };
}
