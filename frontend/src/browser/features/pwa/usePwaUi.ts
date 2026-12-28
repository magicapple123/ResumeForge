// SPDX-License-Identifier: Apache-2.0
/** React binding for the PwaPort: offline flag, update state and install availability. */
import { useSyncExternalStore } from "react";
import type { PwaPort, UpdateState } from "../../platform/contracts";

const getFalse = () => false;

export interface PwaUiState {
  offline: boolean;
  update: UpdateState;
  canInstall: boolean;
  checkForUpdate: () => Promise<void>;
  applyUpdate: () => Promise<void>;
  promptInstall: () => Promise<void>;
}

export function usePwaUi(pwa: PwaPort): PwaUiState {
  const offline = useSyncExternalStore(pwa.subscribeOffline, pwa.isOffline, getFalse);
  const update = useSyncExternalStore(pwa.subscribeUpdate, pwa.getUpdateState, pwa.getUpdateState);
  const canInstall = useSyncExternalStore(pwa.subscribeInstall, pwa.canInstall, getFalse);
  return {
    offline,
    update,
    canInstall,
    checkForUpdate: pwa.checkForUpdate,
    applyUpdate: pwa.applyUpdate,
    promptInstall: pwa.promptInstall,
  };
}
