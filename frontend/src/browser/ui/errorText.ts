// SPDX-License-Identifier: Apache-2.0
/** Map BrowserError codes to localized copy (page components never show raw error strings). */
import type { MessageKey } from "../../i18n";
import { BrowserError } from "../core/errors";

const KEYS: Record<string, MessageKey> = {
  "storage.unsupported": "browserCommon.error.storageUnsupported",
  "storage.openFailed": "browserCommon.error.storageOpenFailed",
  "storage.readFailed": "browserCommon.error.storageReadFailed",
  "storage.writeFailed": "browserCommon.error.storageWriteFailed",
  "storage.quotaExceeded": "browserCommon.error.storageQuotaExceeded",
  "storage.migrationFailed": "browserCommon.error.storageMigrationFailed",
  "storage.futureVersion": "browserCommon.error.storageFutureVersion",
  "storage.concurrentWrite": "browserCommon.error.storageConcurrentWrite",
  "dataset.notFound": "browserCommon.error.datasetNotFound",
  "dataset.lastOne": "browserCommon.error.datasetLastOne",
  "dataset.invalidName": "browserCommon.error.datasetInvalidName",
  "file.tooLarge": "browserCommon.error.fileTooLarge",
  "file.invalid": "browserCommon.error.fileInvalid",
  "backup.invalidArchive": "browserCommon.error.backupInvalidArchive",
  "backup.unsafePath": "browserCommon.error.backupUnsafePath",
  "backup.limitExceeded": "browserCommon.error.backupLimitExceeded",
  "backup.invalidManifest": "browserCommon.error.backupInvalidManifest",
  "backup.unsupportedVersion": "browserCommon.error.backupUnsupportedVersion",
  "backup.unsupportedSchema": "browserCommon.error.backupUnsupportedSchema",
  "backup.missingDatabase": "browserCommon.error.backupMissingDatabase",
  "backup.integrity": "browserCommon.error.backupIntegrity",
  "backup.rowMismatch": "browserCommon.error.backupRowMismatch",
  "backup.assetMismatch": "browserCommon.error.backupAssetMismatch",
  "backup.secretResidual": "browserCommon.error.backupSecretResidual",
  "backup.unsupportedCollection": "browserCommon.error.backupUnsupportedCollection",
  "backup.importFailed": "browserCommon.error.backupImportFailed",
  "ai.offline": "browserCommon.error.aiOffline",
  "ai.configMissing": "browserCommon.error.aiConfigMissing",
  "ai.consentRequired": "browserCommon.error.aiConsentRequired",
  "ai.cors": "browserCommon.error.aiCors",
  "ai.network": "browserCommon.error.aiNetwork",
  "ai.http": "browserCommon.error.aiHttp",
  "ai.auth": "browserCommon.error.aiAuth",
  "ai.rateLimit": "browserCommon.error.aiRateLimit",
  "ai.timeout": "browserCommon.error.aiTimeout",
  "ai.cancelled": "browserCommon.error.aiCancelled",
  "ai.invalidResponse": "browserCommon.error.aiInvalidResponse",
  "ai.parseError": "browserCommon.error.aiParseError",
  "update.failed": "browserCommon.error.updateFailed",
  "pwa.unsupported": "browserPwa.update.status.unsupported",
  "pwa.offline": "browserPwa.update.status.offline",
  "pwa.registerFailed": "browserPwa.update.status.error",
  "pwa.updateFailed": "browserPwa.update.status.error",
  "pwa.applyFailed": "browserPwa.update.applyFailed",
  "pwa.noWaitingWorker": "browserPwa.update.applyFailed",
  "pwa.activateTimeout": "browserPwa.update.applyFailed",
};

type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

export function browserErrorKey(code: string): MessageKey {
  return KEYS[code] ?? "browserCommon.error.generic";
}

/** Localized message for thrown errors; unknown errors fall back to a safe generic sentence. */
export function errorText(t: Translate, error: unknown): string {
  if (error instanceof BrowserError) return t(browserErrorKey(error.code), error.params);
  return t("browserCommon.error.generic");
}
