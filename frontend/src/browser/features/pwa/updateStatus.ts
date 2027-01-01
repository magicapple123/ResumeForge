// SPDX-License-Identifier: Apache-2.0
/** Pure mappings from PWA update state / apply outcomes to localized message keys. */
import type { MessageKey } from "../../../i18n";
import { PWA_ERROR_CODES } from "../../core/pwa";
import type { UpdateState } from "../../platform/contracts";

export function updateStatusKey(update: UpdateState, offline: boolean): MessageKey {
  if (update.activating) return "browserPwa.update.status.activating";
  if (update.updateAvailable) return "browserPwa.update.status.available";
  if (update.errorCode === PWA_ERROR_CODES.unsupported)
    return "browserPwa.update.status.unsupported";
  if (update.errorCode === PWA_ERROR_CODES.offline) return "browserPwa.update.status.offline";
  if (
    update.errorCode === PWA_ERROR_CODES.applyFailed ||
    update.errorCode === PWA_ERROR_CODES.activateTimeout ||
    update.errorCode === PWA_ERROR_CODES.noWaitingWorker
  ) {
    return "browserPwa.update.status.applyError";
  }
  if (update.errorCode) return "browserPwa.update.status.error";
  if (offline) return "browserPwa.update.status.offline";
  if (update.lastCheckedAt) return "browserPwa.update.status.latest";
  return "browserPwa.update.status.idle";
}

export type UpdateNoticeOutcome =
  "applied" | "blocked" | "blockedOtherTab" | "saveFailed" | "failed" | "noUpdate";

export function updateNoticeKey(outcome: UpdateNoticeOutcome): MessageKey | null {
  if (outcome === "blocked") return "browserPwa.update.blockedDirty";
  if (outcome === "blockedOtherTab") return "browserPwa.update.blockedOtherTab";
  if (outcome === "saveFailed") return "browserPwa.update.saveFailed";
  if (outcome === "failed") return "browserPwa.update.applyFailed";
  return null;
}

export function isWarningNotice(key: MessageKey | null): boolean {
  return key === "browserPwa.update.blockedDirty" || key === "browserPwa.update.blockedOtherTab";
}
