// SPDX-License-Identifier: Apache-2.0
/** Public exports for the browser-preview version & PWA surface (shell integration point). */
export { InstallButton } from "./InstallButton";
export type { InstallButtonProps } from "./InstallButton";
export { OfflineBanner } from "./OfflineBanner";
export type { OfflineBannerProps } from "./OfflineBanner";
export { UpdatePrompt } from "./UpdatePrompt";
export type { UpdatePromptProps } from "./UpdatePrompt";
export { VersionBadge } from "./VersionBadge";
export type { VersionBadgeProps } from "./VersionBadge";
export { VersionDrawer } from "./VersionDrawer";
export type { VersionDrawerProps } from "./VersionDrawer";
export { usePwaUi } from "./usePwaUi";
export type { PwaUiState } from "./usePwaUi";
export { useVersionInfo } from "./useVersionInfo";
export type { VersionInfoState } from "./useVersionInfo";
export { useUpdateActions } from "./useUpdateActions";
export type { UpdateActionsOptions, UpdateActionsState } from "./useUpdateActions";
export { applyBrowserUpdateSafely } from "./updateGuard";
export type {
  BrowserUpdateGuardOptions,
  BrowserUpdateOutcome,
  UnsavedChangesInput,
} from "./updateGuard";
export { isWarningNotice, updateNoticeKey, updateStatusKey } from "./updateStatus";
export type { UpdateNoticeOutcome } from "./updateStatus";

export { createUpdateTabCoordinator, interviewUpdateHold, isHoldActive } from "./updateTabs";
export type {
  UpdateBlockReason,
  UpdateHoldState,
  UpdateTabChannel,
  UpdateTabCoordinator,
  UpdateTabPeer,
} from "./updateTabs";
