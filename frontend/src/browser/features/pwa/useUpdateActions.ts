// SPDX-License-Identifier: Apache-2.0
/** Shared check/apply handlers for UpdatePrompt and VersionDrawer (dirty-safe activation). */
import { useCallback, useState } from "react";
import type { MessageKey } from "../../../i18n";
import type { PwaPort } from "../../platform/contracts";
import { applyBrowserUpdateSafely, type UnsavedChangesInput } from "./updateGuard";
import { updateNoticeKey } from "./updateStatus";

export interface UpdateActionsOptions {
  pwa: Pick<PwaPort, "getUpdateState" | "applyUpdate" | "checkForUpdate">;
  hasUnsavedChanges?: UnsavedChangesInput;
  saveBeforeUpdate?: () => boolean | Promise<boolean>;
  otherTabUnsafe?: () => boolean | Promise<boolean>;
}

export interface UpdateActionsState {
  checking: boolean;
  applying: boolean;
  noticeKey: MessageKey | null;
  check: () => Promise<void>;
  apply: () => Promise<void>;
  clearNotice: () => void;
}

export function useUpdateActions(options: UpdateActionsOptions): UpdateActionsState {
  const { pwa, hasUnsavedChanges, saveBeforeUpdate, otherTabUnsafe } = options;
  const [checking, setChecking] = useState(false);
  const [applying, setApplying] = useState(false);
  const [noticeKey, setNoticeKey] = useState<MessageKey | null>(null);

  const check = useCallback(async () => {
    setChecking(true);
    setNoticeKey(null);
    try {
      await pwa.checkForUpdate();
    } catch {
      setNoticeKey("browserPwa.update.status.error");
    } finally {
      setChecking(false);
    }
  }, [pwa]);

  const apply = useCallback(async () => {
    setApplying(true);
    setNoticeKey(null);
    try {
      const outcome = await applyBrowserUpdateSafely({
        pwa,
        hasUnsavedChanges,
        saveBeforeUpdate,
        otherTabUnsafe,
      });
      setNoticeKey(updateNoticeKey(outcome));
    } catch {
      setNoticeKey("browserPwa.update.applyFailed");
    } finally {
      setApplying(false);
    }
  }, [pwa, hasUnsavedChanges, saveBeforeUpdate, otherTabUnsafe]);

  return { checking, applying, noticeKey, check, apply, clearNotice: () => setNoticeKey(null) };
}
