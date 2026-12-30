// SPDX-License-Identifier: Apache-2.0
/**
 * Safe update activation gate. The shell passes the live dirty flag (or a getter) and an optional
 * save callback; SKIP_WAITING is sent only after the document is clean. UI components never read
 * IndexedDB directly - they rely on the shell's dirty/save contract.
 */
import type { PwaPort } from "../../platform/contracts";

export type BrowserUpdateOutcome =
  "applied" | "blocked" | "blockedOtherTab" | "saveFailed" | "failed" | "noUpdate";

export type UnsavedChangesInput = boolean | (() => boolean | Promise<boolean>);

export interface BrowserUpdateGuardOptions {
  pwa: Pick<PwaPort, "getUpdateState" | "applyUpdate">;
  hasUnsavedChanges?: UnsavedChangesInput;
  /** Must resolve true only after the pending edits were persisted successfully. */
  saveBeforeUpdate?: () => boolean | Promise<boolean>;
  /** Probes sibling tabs; resolves true while another tab has unsaved edits or an active interview. */
  otherTabUnsafe?: () => boolean | Promise<boolean>;
}

async function readDirty(value: UnsavedChangesInput | undefined): Promise<boolean> {
  if (typeof value === "function") {
    try {
      return Boolean(await value());
    } catch {
      return true;
    }
  }
  return Boolean(value);
}

export async function applyBrowserUpdateSafely(
  options: BrowserUpdateGuardOptions,
): Promise<BrowserUpdateOutcome> {
  const before = options.pwa.getUpdateState();
  if (!before.updateAvailable && !before.activating) return "noUpdate";
  const dirty = await readDirty(options.hasUnsavedChanges);
  if (dirty) {
    if (!options.saveBeforeUpdate) return "blocked";
    let saved: boolean;
    try {
      saved = Boolean(await options.saveBeforeUpdate());
    } catch {
      return "saveFailed";
    }
    if (!saved) return "saveFailed";
  }
  if (options.otherTabUnsafe) {
    let unsafe: boolean;
    try {
      unsafe = Boolean(await options.otherTabUnsafe());
    } catch {
      // Fail closed: if sibling tabs cannot be checked, never force a reload over their work.
      unsafe = true;
    }
    if (unsafe) return "blockedOtherTab";
  }
  try {
    await options.pwa.applyUpdate();
  } catch {
    return "failed";
  }
  return options.pwa.getUpdateState().errorCode ? "failed" : "applied";
}
