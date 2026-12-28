// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { BrowserError, isBrowserError, isQuotaError, toStorageWriteError } from "./errors";

function namedError(name: string, message = "failure"): Error {
  return Object.assign(new Error(message), { name });
}

function quotaError(message = "quota exceeded"): Error {
  return namedError("QuotaExceededError", message);
}

describe("isQuotaError", () => {
  it("recognizes quota error names, legacy codes and nested causes", () => {
    expect(isQuotaError(quotaError())).toBe(true);
    expect(isQuotaError(namedError("NS_ERROR_DOM_QUOTA_REACHED"))).toBe(true);
    expect(isQuotaError({ code: 22 })).toBe(true);
    expect(isQuotaError({ code: 1014 })).toBe(true);
    expect(isQuotaError(Object.assign(new Error("wrapped"), { cause: quotaError() }))).toBe(true);
    expect(isQuotaError({ cause: { cause: { code: 22 } } })).toBe(true);
  });

  it("rejects ordinary errors and non-objects", () => {
    expect(isQuotaError(new Error("disk broken"))).toBe(false);
    expect(isQuotaError({ code: 0 })).toBe(false);
    expect(isQuotaError({ name: "QuotaExceededError".toLowerCase() })).toBe(false);
    expect(isQuotaError(null)).toBe(false);
    expect(isQuotaError(undefined)).toBe(false);
    expect(isQuotaError("QuotaExceededError")).toBe(false);
    expect(isQuotaError(22)).toBe(false);
  });
});

describe("toStorageWriteError", () => {
  it("maps quota failures to storage.quotaExceeded and preserves cause/detail", () => {
    const cause = quotaError("disk full");
    const mapped = toStorageWriteError(cause);
    expect(mapped).toBeInstanceOf(BrowserError);
    expect(isBrowserError(mapped)).toBe(true);
    expect(mapped.code).toBe("storage.quotaExceeded");
    expect(mapped.detail).toBe("disk full");
    expect((mapped as { cause?: unknown }).cause).toBe(cause);
  });

  it("maps other failures to storage.writeFailed", () => {
    const cause = new Error("indexeddb put failed");
    const mapped = toStorageWriteError(cause);
    expect(mapped.code).toBe("storage.writeFailed");
    expect(mapped.detail).toBe("indexeddb put failed");
    expect((mapped as { cause?: unknown }).cause).toBe(cause);
    const fromString = toStorageWriteError("plain failure");
    expect(fromString.code).toBe("storage.writeFailed");
    expect(fromString.detail).toBe("plain failure");
  });

  it("returns existing BrowserErrors unchanged, even with a quota cause", () => {
    const original = new BrowserError("storage.writeFailed", { detail: "typed" });
    expect(toStorageWriteError(original)).toBe(original);
    const future = new BrowserError("storage.futureVersion");
    expect(toStorageWriteError(future)).toBe(future);
    const invalidName = new BrowserError("dataset.invalidName", { cause: quotaError() });
    expect(toStorageWriteError(invalidName)).toBe(invalidName);
  });
});
