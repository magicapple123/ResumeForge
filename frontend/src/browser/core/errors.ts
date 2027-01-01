// SPDX-License-Identifier: Apache-2.0
/** Typed errors for the browser platform. UI maps codes to localized copy. */

export type BrowserErrorCode =
  | "storage.unsupported"
  | "storage.openFailed"
  | "storage.readFailed"
  | "storage.writeFailed"
  | "storage.quotaExceeded"
  | "storage.migrationFailed"
  | "storage.futureVersion"
  | "storage.concurrentWrite"
  | "dataset.notFound"
  | "dataset.lastOne"
  | "dataset.invalidName"
  | "file.tooLarge"
  | "file.invalid"
  | "backup.invalidArchive"
  | "backup.unsafePath"
  | "backup.limitExceeded"
  | "backup.invalidManifest"
  | "backup.unsupportedVersion"
  | "backup.unsupportedSchema"
  | "backup.missingDatabase"
  | "backup.integrity"
  | "backup.rowMismatch"
  | "backup.assetMismatch"
  | "backup.secretResidual"
  | "backup.unsupportedCollection"
  | "backup.importFailed"
  | "ai.offline"
  | "ai.configMissing"
  | "ai.consentRequired"
  | "ai.cors"
  | "ai.network"
  | "ai.http"
  | "ai.auth"
  | "ai.rateLimit"
  | "ai.timeout"
  | "ai.cancelled"
  | "ai.invalidResponse"
  | "ai.parseError"
  | "update.failed";

export interface BrowserErrorOptions {
  params?: Record<string, string | number>;
  detail?: string;
  cause?: unknown;
}

export class BrowserError extends Error {
  readonly code: BrowserErrorCode;
  readonly params: Record<string, string | number>;
  readonly detail?: string;

  constructor(code: BrowserErrorCode, options: BrowserErrorOptions = {}) {
    super(options.detail ? `${code}: ${options.detail}` : code);
    this.name = "BrowserError";
    this.code = code;
    this.params = options.params ?? {};
    this.detail = options.detail;
    if (options.cause !== undefined) (this as { cause?: unknown }).cause = options.cause;
  }
}

export function isBrowserError(error: unknown): error is BrowserError {
  return error instanceof BrowserError;
}

/** Normalize DOMException / IDB errors to a stable browser error code. */
export function isQuotaError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { name?: unknown; code?: unknown; cause?: unknown };
  if (candidate.name === "QuotaExceededError") return true;
  if (candidate.name === "NS_ERROR_DOM_QUOTA_REACHED") return true;
  if (candidate.code === 22 || candidate.code === 1014) return true;
  return candidate.cause ? isQuotaError(candidate.cause) : false;
}

export function toStorageWriteError(error: unknown): BrowserError {
  if (isBrowserError(error)) return error;
  const detail = error instanceof Error ? error.message : String(error);
  return new BrowserError(isQuotaError(error) ? "storage.quotaExceeded" : "storage.writeFailed", {
    detail,
    cause: error,
  });
}
