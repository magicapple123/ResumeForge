// SPDX-License-Identifier: Apache-2.0
/** Public browser-platform contracts consumed by React pages and feature repositories. */
import type { BackupHistoryEntry, DatasetSummary, SaveStatus } from "../core/model";
import type {
  BackupExportResult,
  BackupImportOptions,
  BackupImportResult,
  BackupPreview,
} from "../core/backup/types";
import type { AiService } from "../core/ai/types";
import type { LiteOverwriteResult } from "../core/importOverwrite";
import type { RestoreExpectation } from "../core/dbGeneration";
import type { SqlParam } from "../core/sqlite";

export type { AiService } from "../core/ai/types";
export type {
  BackupAssetReport,
  BackupDatasetReport,
  BackupExportResult,
  BackupImportOptions,
  BackupImportResult,
  BackupPreview,
  CredentialStrippingSummary,
} from "../core/backup/types";
export type { BackupHistoryEntry, DatasetSummary, SaveStatus } from "../core/model";
export type { LiteOverwriteResult } from "../core/importOverwrite";
export type { RestoreExpectation } from "../core/dbGeneration";

export interface RunResult {
  changes: number;
  lastInsertRowid: number;
}

/** Transaction-scoped database operations passed to `db.mutate`. */
export interface DbSession {
  all<T = Record<string, SqlParam>>(sql: string, params?: SqlParam[]): Promise<T[]>;
  get<T = Record<string, SqlParam>>(sql: string, params?: SqlParam[]): Promise<T | undefined>;
  run(sql: string, params?: SqlParam[]): Promise<RunResult>;
  exec(sql: string): Promise<void>;
}

/** Active-dataset database port. Reads wait for in-flight writes; writes auto-save. */
export interface BrowserDatabasePort {
  all<T = Record<string, SqlParam>>(sql: string, params?: SqlParam[]): Promise<T[]>;
  get<T = Record<string, SqlParam>>(sql: string, params?: SqlParam[]): Promise<T | undefined>;
  run(sql: string, params?: SqlParam[]): Promise<RunResult>;
  mutate<T>(work: (tx: DbSession) => Promise<T> | T): Promise<T>;
  getSaveStatus(): SaveStatus;
  subscribeSave(listener: (status: SaveStatus) => void): () => void;
  activeDataset(): DatasetSummary;
  reload(): Promise<void>;
}

export interface DatasetController {
  list(): Promise<DatasetSummary[]>;
  activeId(): string;
  active(): DatasetSummary;
  /** Persists the active pointer, reloads the DB and notifies subscribers. */
  activate(id: string): Promise<void>;
  create(name: string): Promise<DatasetSummary>;
  rename(id: string, name: string): Promise<DatasetSummary>;
  remove(id: string): Promise<void>;
  refresh(): Promise<DatasetSummary[]>;
  subscribe(listener: () => void): () => void;
}

export interface BrowserFilesPort {
  put(
    datasetId: string,
    category: string,
    name: string,
    bytes: Uint8Array,
  ): Promise<{ name: string; size: number; sha256: string }>;
  read(datasetId: string, category: string, name: string): Promise<Uint8Array | null>;
  list(
    datasetId: string,
    category?: string,
  ): Promise<{ category: string; name: string; size: number; sha256: string }[]>;
  delete(datasetId: string, category: string, name: string): Promise<void>;
  sha256(bytes: Uint8Array): Promise<string>;
}

export interface LibrarySummary {
  jobs: number;
  resumes: number;
  profiles: number;
  questionBanks: number;
  interviewSessions: number;
  assets: number;
  assetBytes: number;
  lastModified: string | null;
}

export interface BackupPort {
  /** Validates the whole archive without mutating browser data; binds restoreToken. */
  inspect(bytes: Uint8Array): Promise<BackupPreview>;
  /** New mode creates new datasets and leaves the active dataset untouched. */
  import(bytes: Uint8Array, options: BackupImportOptions): Promise<BackupImportResult>;
  exportAll(options?: { fileName?: string }): Promise<BackupExportResult>;
  /**
   * Lite only: overwrite the single library in place. `expected` is the restore
   * token captured by `inspect`; the restore aborts on any change since then.
   */
  restoreOverwrite?(
    bytes: Uint8Array,
    fileName: string | undefined,
    expected: RestoreExpectation,
  ): Promise<LiteOverwriteResult>;
  /** Real counts of the active library, read from storage (never placeholders). */
  librarySummary?(): Promise<LibrarySummary>;
  history(): Promise<BackupHistoryEntry[]>;
}

export interface RecoveryPort {
  list(): Promise<
    {
      id: string;
      reason: string;
      label: string;
      createdAt: string;
      kind: "snapshot" | "backup-file";
      datasetName?: string;
      sizeBytes: number;
    }[]
  >;
  restoreAsNewDataset(id: string, name?: string): Promise<DatasetSummary>;
  downloadBackupFile(id: string): Promise<{ blob: Blob; filename: string }>;
  remove(id: string): Promise<void>;
}

export interface StorageStatus {
  persistenceSupported: boolean;
  persisted: boolean | null;
  permission: "granted" | "denied" | "prompt" | "unsupported" | "error";
  usageBytes?: number;
  quotaBytes?: number;
  usagePercent?: number;
  estimatedAt?: string;
}

export interface StoragePort {
  getStatus(options?: { requestPersist?: boolean }): Promise<StorageStatus>;
  requestPersist(): Promise<StorageStatus>;
  refreshEstimate(): Promise<StorageStatus>;
}

export interface PrefsPort {
  get<T>(key: string, fallback: T): Promise<T>;
  set<T>(key: string, value: T): Promise<void>;
  remove(key: string): Promise<void>;
}

export interface AutoBackupStatus {
  supported: boolean;
  enabled: boolean;
  targetName?: string;
  permission: "granted" | "prompt" | "denied" | "unsupported" | "error" | "none";
  overwritePolicyAcknowledged: boolean;
  lastAttemptAt?: string;
  lastSuccessAt?: string;
  lastErrorCode?: string;
  lastBackupAt?: string;
  lastBackupMethod?: "manual" | "auto";
  lastBackupFilename?: string;
  hasPendingChanges: boolean;
  canAutoWrite: boolean;
}

export interface AutoBackupPort {
  getStatus(): Promise<AutoBackupStatus>;
  /** Opens the file picker (requires a user gesture) and enables auto-write. */
  chooseTarget(): Promise<AutoBackupStatus>;
  reauthorize(): Promise<AutoBackupStatus>;
  disable(): Promise<void>;
  runAutoNow(): Promise<AutoBackupStatus>;
  acknowledgeOverwritePolicy(): Promise<void>;
  subscribe(listener: (status: AutoBackupStatus) => void): () => void;
}

export interface BrowserVersionInfo {
  schemaVersion: number;
  flavor: "browser";
  browserPreviewLabel: string;
  appVersion: string;
  browserVersion: string;
  commit: string;
  commitFull: string;
  builtAt: string;
  latestDesktopRelease: string;
  desktopReleaseUrl: string;
  minDataFormat: number;
  minDesktopVersion: string;
  summary: {
    source: string;
    items: string[];
    unreleasedItems: string[];
    commitSubjects: string[];
  };
  generatedAt: string;
}

export interface UpdateState {
  registered: boolean;
  updateAvailable: boolean;
  activating: boolean;
  lastCheckedAt?: string;
  errorCode?: string;
}

export interface PwaPort {
  isOffline(): boolean;
  subscribeOffline(listener: (offline: boolean) => void): () => void;
  getUpdateState(): UpdateState;
  subscribeUpdate(listener: (state: UpdateState) => void): () => void;
  init(): Promise<void>;
  checkForUpdate(): Promise<void>;
  /** Only call after confirming there are no unsaved edits; reloads the page. */
  applyUpdate(): Promise<void>;
  canInstall(): boolean;
  promptInstall(): Promise<void>;
  subscribeInstall(listener: (available: boolean) => void): () => void;
}

export interface VersionPort {
  getInfo(): Promise<BrowserVersionInfo>;
  desktopReleasesUrl: string;
}

export interface BrowserPlatform {
  db: BrowserDatabasePort;
  datasets: DatasetController;
  files: BrowserFilesPort;
  backup: BackupPort;
  recovery: RecoveryPort;
  storage: StoragePort;
  prefs: PrefsPort;
  autoBackup: AutoBackupPort;
  ai: AiService;
  version: VersionPort;
  pwa: PwaPort;
}
