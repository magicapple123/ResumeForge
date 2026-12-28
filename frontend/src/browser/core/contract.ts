// SPDX-License-Identifier: Apache-2.0
/** Frozen desktop contract shared by the browser build (generated from the backend). */
import rawContract from "../generated/desktopContract.json";

export interface ProfileFieldContract {
  fieldId: string;
  key: string;
  label: string;
  fieldType: "single_line" | "multi_line" | "date_text" | "photo" | string;
  order: number;
  private: boolean;
  enumSuggestions: string[];
}

export interface ProfileSectionContract {
  key: string;
  name: string;
  form: "singleton" | "multi" | string;
  order: number;
  carrierFieldId: string | null;
  materialOnly: boolean;
  fields: ProfileFieldContract[];
}

export interface DesktopContract {
  appName: string;
  appVersion: string;
  desktopBackupFormatVersion: number;
  collectionFormatVersion: number;
  maxArchiveMembers: number;
  maxManifestBytes: number;
  maxUncompressedBytes: number;
  schemaEpoch: number;
  schemaRevision: string;
  tables: string[];
  assetCategories: string[];
  secretAppSettingPrefixes: string[];
  llmConfigKey: string;
  apiKeyMask: string;
  defaultDatasetName: string;
  importedSourceLabel: string;
  mailCredentialTable: string;
  mailAccountTable: string;
  mailReauthStatus: string;
  mailReauthReason: string;
  profileSections: ProfileSectionContract[];
  generatedAt: string;
}

export const DESKTOP_CONTRACT = rawContract as DesktopContract;

export const BACKUP_FORMAT = {
  single: 1,
  multiDataset: 2,
  withKeys: 3,
  nestedCollection: 4,
  globalConfig: 5,
  globalAssets: 6,
  globalServices: 7,
  current: DESKTOP_CONTRACT.desktopBackupFormatVersion,
} as const;

export const ASSET_CATEGORIES = DESKTOP_CONTRACT.assetCategories as readonly string[];
export type AssetCategory = (typeof ASSET_CATEGORIES)[number];
export const PROFILE_SECTIONS = [...DESKTOP_CONTRACT.profileSections].sort(
  (left, right) => left.order - right.order,
);
export const PROFILE_SECTION_BY_KEY = new Map(
  PROFILE_SECTIONS.map((section) => [section.key, section] as const),
);
export const DEFAULT_DATASET_NAME = DESKTOP_CONTRACT.defaultDatasetName;
export const MAX_ARCHIVE_MEMBERS = DESKTOP_CONTRACT.maxArchiveMembers;
export const MAX_MANIFEST_BYTES = DESKTOP_CONTRACT.maxManifestBytes;
export const MAX_UNCOMPRESSED_BYTES = DESKTOP_CONTRACT.maxUncompressedBytes;
