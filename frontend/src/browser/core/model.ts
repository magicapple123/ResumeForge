// SPDX-License-Identifier: Apache-2.0
/** Persistence models shared by the browser storage, backup and UI layers. */

export type DatasetSource = "blank" | "created" | "imported" | "desktop" | "replaced";

export interface DatasetSourceInfo {
  importedAt?: string;
  sourceAppVersion?: string;
  sourceId?: string;
  sourceFileName?: string;
  originalManifest?: Record<string, unknown>;
}

export interface DatasetRecord {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  source: DatasetSource;
  schemaRevision: string;
  schemaEpoch: number;
  backupFormat: number;
  browserSchemaVersion: number;
  dbBytes: ArrayBuffer;
  byteSize: number;
  assetCount: number;
  sourceInfo?: DatasetSourceInfo;
  manifestExtras?: Record<string, unknown>;
  entryExtras?: Record<string, unknown>;
  extraMetadata?: Record<string, unknown>;
}

export interface AssetRecord {
  key: string;
  datasetId: string;
  category: string;
  name: string;
  bytes: ArrayBuffer;
  size: number;
  sha256: string;
  mime?: string;
}

export interface GlobalRecord {
  name: string;
  bytes: ArrayBuffer;
  size: number;
  sha256: string;
}

export interface ArchiveExtraRecord {
  key: string;
  scope: "global" | string;
  path: string;
  bytes: ArrayBuffer;
  size: number;
  sha256: string;
}

export type RecoveryReason =
  "data-migration" | "import-replace" | "dataset-delete" | "manual" | "auto-backup-previous";

export interface SnapshotPayload {
  dataset: DatasetRecord;
  assets: AssetRecord[];
  globals: GlobalRecord[];
  extras: ArchiveExtraRecord[];
}

export interface BackupFilePayload {
  filename: string;
  bytes: ArrayBuffer;
  sha256: string;
  formatVersion: number;
}

export interface RecoveryPoint {
  id: string;
  reason: RecoveryReason;
  label: string;
  createdAt: string;
  kind: "snapshot" | "backup-file";
  datasetId?: string;
  datasetName?: string;
  sizeBytes: number;
  snapshot?: SnapshotPayload;
  backupFile?: BackupFilePayload;
}

export interface BackupHistoryEntry {
  id: string;
  createdAt: string;
  method: "manual" | "auto";
  status: "success" | "failed";
  filename?: string;
  sizeBytes?: number;
  sha256?: string;
  formatVersion?: number;
  datasetCount?: number;
  assetCount?: number;
  errorCode?: string;
}

export interface DatasetSummary {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  source: DatasetSource;
  isActive: boolean;
  byteSize: number;
  assetCount: number;
  schemaRevision: string;
  browserSchemaVersion: number;
}

export interface SaveStatus {
  status: "idle" | "saving" | "saved" | "error";
  at?: string;
  errorCode?: string;
}

export interface BrowserPreferencesShape {
  activeDatasetId: string;
  onboardingAcknowledgedAt?: string;
  theme?: "light" | "dark" | "system";
  lastDataChangeAt?: string;
  lastBackupAt?: string;
  lastBackupMethod?: "manual" | "auto";
  lastBackupFilename?: string;
  aiConfig?: Record<string, unknown>;
  aiConsents?: unknown[];
  autoBackupEnabled?: boolean;
  autoBackupTargetName?: string;
  autoBackupLastAttemptAt?: string;
  autoBackupLastSuccessAt?: string;
  autoBackupLastErrorCode?: string;
  autoBackupOverwritePolicy?: string;
}

export const BROWSER_DATA_VERSION = 2;
export const FALLBACK_DATABASE_ID = "main";
