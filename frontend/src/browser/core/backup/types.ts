// SPDX-License-Identifier: Apache-2.0
/** Shared types for backup inspection, import and export. */

import type { BackupSourceEdition } from "./manifest";
import type { RestoreExpectation } from "../dbGeneration";

export type { BackupSourceEdition, RestoreExpectation };

export const ROOT_SOURCE_ID = "__root__";

export interface PreparedAsset {
  category: string;
  name: string;
  bytes: Uint8Array;
  size: number;
  sha256: string;
}

export interface PreparedDataset {
  sourceId: string;
  name: string;
  dbBytes: Uint8Array;
  assets: PreparedAsset[];
  originalManifest: Record<string, unknown>;
  manifestExtras: Record<string, unknown>;
  entryExtras: Record<string, unknown>;
  extraMetadata?: Record<string, unknown>;
  formatVersion: number;
  appVersion: string;
  schemaRevision: string;
  originalTableCounts: Record<string, number>;
  tableCounts: Record<string, number>;
  rowCount: number;
  assetCount: number;
}

export interface GlobalSummary {
  llmProfiles: number;
  servicesSections: number;
  fonts: number;
  files: string[];
}

export interface CredentialStrippingSummary {
  apiKeyIncludedInSource: boolean;
  databaseSecretsStripped: number;
  globalSecretsStripped: number;
  mailCredentialsRemoved: number;
  mailAccountsMarkedReauth: number;
  apiKeysStripped: boolean;
}

export interface PreparedExtra {
  scope: "global" | string;
  path: string;
  bytes: Uint8Array;
}

export interface PreparedImport {
  shape: "single" | "collection";
  formatVersion: number;
  sourceAppVersion: string;
  sourceEdition: BackupSourceEdition;
  createdAt: string | null;
  activeSourceId: string;
  datasets: PreparedDataset[];
  globals: Map<string, Uint8Array>;
  globalExtras: { path: string; bytes: Uint8Array }[];
  extras: PreparedExtra[];
  globalSummary: GlobalSummary;
  originalManifest: Record<string, unknown>;
  manifestExtras: Record<string, unknown>;
  credentialStripping: CredentialStrippingSummary;
  warnings: string[];
}

export interface BackupPreview {
  shape: "single" | "collection";
  formatVersion: number;
  sourceAppVersion: string;
  sourceEdition: BackupSourceEdition;
  /** Real export time from the archive manifest; null when the archive does not declare it. */
  createdAt: string | null;
  minDesktopVersion: string;
  datasetCount: number;
  datasets: {
    sourceId: string;
    name: string;
    rowCount: number;
    assetCount: number;
    tableCounts: Record<string, number>;
  }[];
  activeSourceId: string;
  globalSummary: GlobalSummary;
  totalAssets: number;
  totalAssetBytes: number;
  apiKeyIncludedInSource: boolean;
  credentialStripping: CredentialStrippingSummary;
  warnings: string[];
  /** Library state captured when inspection started; bind restore to this, never re-read it. */
  restoreToken?: RestoreExpectation;
}

export interface BackupAssetReport {
  category: string;
  name: string;
  sizeBytes: number;
  sha256: string;
}

export interface BackupDatasetReport {
  id: string;
  name: string;
  rowCount: number;
  tableCounts: Record<string, number>;
  assetCount: number;
  assets: BackupAssetReport[];
}

export interface BackupExportResult {
  filename: string;
  formatVersion: number;
  bytes: Uint8Array;
  blob: Blob;
  sizeBytes: number;
  sha256: string;
  datasets: BackupDatasetReport[];
  globals: GlobalSummary;
  credentialStripping: CredentialStrippingSummary;
  warnings: string[];
  incomplete: boolean;
  assetWarnings: { category: string; name: string; kind: "missing" | "mismatched" }[];
  createdAt: string;
}

export interface BackupImportOptions {
  mode: "new" | "replace";
  replaceDatasetId?: string;
  /** Name for a single-dataset package. Collections use their own names. */
  name?: string;
  fileName?: string;
  /** Caller already showed preview; used in recovery point label. */
  sourceLabel?: string;
}

export interface BackupImportResult {
  mode: "new" | "replace";
  formatVersion: number;
  imported: { id: string; name: string; sourceId: string; rowCount: number; assetCount: number }[];
  activeDatasetId: string;
  replacedDatasetId?: string;
  recoveryPointId?: string;
  preview: BackupPreview;
}
