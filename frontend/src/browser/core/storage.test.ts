// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStoragePort, readStorageStatus, requestPersistentStorage } from "./storage";

interface FakeManager {
  persisted?: () => Promise<boolean>;
  persist?: () => Promise<boolean>;
  estimate?: () => Promise<{ usage?: number; quota?: number }>;
}

function manager(overrides: Partial<FakeManager> = {}): FakeManager {
  return {
    persisted: vi.fn(async () => true),
    persist: vi.fn(async () => true),
    estimate: vi.fn(async () => ({ usage: 25, quota: 100 })),
    ...overrides,
  };
}

function expectIsoTimestamp(value: string | undefined): void {
  expect(typeof value).toBe("string");
  expect(Number.isNaN(Date.parse(value!))).toBe(false);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("readStorageStatus", () => {
  it("reports granted persistence and estimate percentages", async () => {
    const status = await readStorageStatus({ storage: manager() });
    expect(status).toMatchObject({
      persistenceSupported: true,
      persisted: true,
      permission: "granted",
      usageBytes: 25,
      quotaBytes: 100,
    });
    expect(status.usagePercent).toBeCloseTo(25);
    expectIsoTimestamp(status.estimatedAt);
  });

  it("reports a non-persisted supported browser as prompt", async () => {
    const status = await readStorageStatus({
      storage: manager({ persisted: vi.fn(async () => false) }),
    });
    expect(status).toMatchObject({
      persistenceSupported: true,
      persisted: false,
      permission: "prompt",
    });
  });

  it("surfaces a persisted() failure as permission error without losing estimate", async () => {
    const status = await readStorageStatus({
      storage: manager({
        persisted: vi.fn(async () => {
          throw new Error("denied");
        }),
      }),
    });
    expect(status).toMatchObject({
      persistenceSupported: true,
      persisted: null,
      permission: "error",
      usageBytes: 25,
      quotaBytes: 100,
    });
    expectIsoTimestamp(status.estimatedAt);
  });

  it("reports unsupported when storage is absent or lacks APIs", async () => {
    for (const storage of [undefined, {}, { persisted: vi.fn(async () => true) }]) {
      const status = await readStorageStatus({ storage });
      expect(status).toMatchObject({
        persistenceSupported: false,
        persisted: null,
        permission: "unsupported",
      });
      expectIsoTimestamp(status.estimatedAt);
    }
  });

  it("computes estimate edge cases and tolerates estimate failures", async () => {
    const capped = await readStorageStatus({
      storage: manager({ estimate: vi.fn(async () => ({ usage: 300, quota: 100 })) }),
    });
    expect(capped.usagePercent).toBe(100);
    const noQuota = await readStorageStatus({
      storage: manager({ estimate: vi.fn(async () => ({ usage: 10, quota: 0 })) }),
    });
    expect(noQuota.usageBytes).toBe(10);
    expect(noQuota.quotaBytes).toBe(0);
    expect(noQuota.usagePercent).toBeUndefined();
    const partial = await readStorageStatus({
      storage: manager({ estimate: vi.fn(async () => ({ usage: Number.NaN, quota: 100 })) }),
    });
    expect(partial.usageBytes).toBeUndefined();
    expect(partial.quotaBytes).toBe(100);
    expect(partial.usagePercent).toBeUndefined();
    const thrown = await readStorageStatus({
      storage: manager({
        estimate: vi.fn(async () => {
          throw new Error("estimate boom");
        }),
      }),
    });
    expect(thrown.usageBytes).toBeUndefined();
    expect(thrown.quotaBytes).toBeUndefined();
    expect(thrown.usagePercent).toBeUndefined();
    expectIsoTimestamp(thrown.estimatedAt);
    const noEstimate = await readStorageStatus({ storage: manager({ estimate: undefined }) });
    expect(noEstimate.usageBytes).toBeUndefined();
    expectIsoTimestamp(noEstimate.estimatedAt);
  });

  it("uses navigator.storage by default when no dependency is injected", async () => {
    const storage = manager();
    vi.stubGlobal("navigator", { storage });
    const status = await readStorageStatus();
    expect(status).toMatchObject({
      persistenceSupported: true,
      persisted: true,
      permission: "granted",
      usageBytes: 25,
    });
    expect(storage.persisted).toHaveBeenCalledTimes(1);
    expect(storage.estimate).toHaveBeenCalledTimes(1);
    vi.stubGlobal("navigator", {});
    expect((await readStorageStatus()).permission).toBe("unsupported");
  });
});

describe("requestPersistentStorage", () => {
  it("reports granted, denied and error outcomes without treating failure as granted", async () => {
    const granted = await requestPersistentStorage({
      storage: manager({ persist: vi.fn(async () => true) }),
    });
    expect(granted).toMatchObject({
      persistenceSupported: true,
      persisted: true,
      permission: "granted",
    });
    const denied = await requestPersistentStorage({
      storage: manager({ persist: vi.fn(async () => false) }),
    });
    expect(denied).toMatchObject({
      persistenceSupported: true,
      persisted: false,
      permission: "denied",
    });
    expect(denied.usageBytes).toBe(25);
    const failed = await requestPersistentStorage({
      storage: manager({
        persist: vi.fn(async () => {
          throw new Error("blocked");
        }),
      }),
    });
    expect(failed).toMatchObject({
      persistenceSupported: true,
      persisted: null,
      permission: "error",
    });
    expect(failed.usageBytes).toBe(25);
  });

  it("reports unsupported when persist is missing", async () => {
    const status = await requestPersistentStorage({
      storage: { persisted: vi.fn(async () => false) },
    });
    expect(status).toMatchObject({
      persistenceSupported: false,
      persisted: null,
      permission: "unsupported",
    });
  });

  it("uses navigator.storage.persist by default and reflects thrown failures", async () => {
    const persist = vi.fn(async () => false);
    vi.stubGlobal("navigator", { storage: manager({ persist }) });
    const denied = await requestPersistentStorage();
    expect(denied).toMatchObject({ persisted: false, permission: "denied" });
    expect(persist).toHaveBeenCalledTimes(1);
    vi.stubGlobal("navigator", {
      storage: manager({
        persist: vi.fn(async () => {
          throw new Error("nope");
        }),
      }),
    });
    const failed = await requestPersistentStorage();
    expect(failed).toMatchObject({ persisted: null, permission: "error" });
  });
});

describe("createStoragePort", () => {
  it("routes getStatus, requestPersist and refreshEstimate to the right operations", async () => {
    const storage = manager();
    const port = createStoragePort({ storage });
    const initial = await port.getStatus();
    expect(initial).toMatchObject({ persisted: true, permission: "granted" });
    expect(storage.persist).not.toHaveBeenCalled();
    expect(storage.persisted).toHaveBeenCalledTimes(1);

    const requested = await port.getStatus({ requestPersist: true });
    expect(requested).toMatchObject({ persisted: true, permission: "granted" });
    expect(storage.persist).toHaveBeenCalledTimes(1);
    expect(storage.persisted).toHaveBeenCalledTimes(1);

    const denied = await port.requestPersist();
    expect(denied).toMatchObject({ persistenceSupported: true });
    expect(storage.persist).toHaveBeenCalledTimes(2);

    const refreshed = await port.refreshEstimate();
    expect(refreshed.usagePercent).toBeCloseTo(25);
    expect(storage.persist).toHaveBeenCalledTimes(2);
    expect(storage.persisted).toHaveBeenCalledTimes(2);
  });

  it("exposes unsupported and denied results through the port", async () => {
    const unsupported = await createStoragePort({ storage: {} }).requestPersist();
    expect(unsupported.permission).toBe("unsupported");
    const denied = await createStoragePort({
      storage: manager({ persist: vi.fn(async () => false) }),
    }).requestPersist();
    expect(denied).toMatchObject({ permission: "denied", persisted: false });
  });
});
