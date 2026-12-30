// SPDX-License-Identifier: Apache-2.0
/** Manifest schema constants and validation helpers shared by import and export. */
import { ASSET_CATEGORIES, BACKUP_FORMAT, DESKTOP_CONTRACT } from "../contract";
import { BrowserError } from "../errors";
import { assertSafeAssetName, normalizeNameKey } from "./archive";

export const KNOWN_MANIFEST_KEYS = new Set([
  "format",
  "app",
  "app_version",
  "exported_at",
  "source_edition",
  "source_contract",
  "tables",
  "api_key_included",
  "type",
  "global_llm",
  "global_assets",
  "global_services",
  "uncovered",
  "uncovered_count",
  "uncovered_truncated",
  "missing_tables",
  "asset_manifest",
  "api_key_note",
  "datasets",
  "active_id",
  "alembic_revision",
]);

export const KNOWN_GLOBAL_MEMBERS = new Set([
  "global_llm.json",
  "global_services.json",
  "global_assets.json",
  "fonts/active.json",
  "fonts/names.json",
]);
export const DATASET_ID_RE = /^(?:main|[0-9a-f]{16})$/;
export const HASH_RE = /^[0-9a-f]{64}$/i;

/** Minimum desktop release that can read a given backup format at the current schema. */
export function minimumDesktopVersion(format: number): string {
  if (format >= 7) return DESKTOP_CONTRACT.appVersion;
  return "2.0.0";
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function manifestExtrasOf(manifest: Record<string, unknown>): Record<string, unknown> {
  const extras: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(manifest)) {
    if (!KNOWN_MANIFEST_KEYS.has(key)) extras[key] = value;
  }
  return extras;
}

export function validateTableCounts(tables: unknown, label: string): Record<string, number> {
  if (!isRecord(tables))
    throw new BrowserError("backup.invalidManifest", { detail: `${label}: tables` });
  const result: Record<string, number> = {};
  for (const [key, value] of Object.entries(tables)) {
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
      throw new BrowserError("backup.invalidManifest", { detail: `${label}: invalid table count` });
    }
    result[key] = value;
  }
  return result;
}

export interface ManifestAssetEntry {
  name: string;
  sizeBytes: number;
  sha256: string;
}
export interface ManifestAssetSection {
  categories: Record<string, ManifestAssetEntry[]>;
  warnings: { category: string; kind: "missing" | "mismatched"; names: string[] }[];
  notes: { category: string; names: string[] }[];
}

export function parseAssetSection(section: unknown, label: string): ManifestAssetSection {
  if (!isRecord(section) || section.manifest_version !== 1) {
    throw new BrowserError("backup.invalidManifest", {
      detail: `${label}: asset manifest version`,
    });
  }
  const categories: Record<string, ManifestAssetEntry[]> = {};
  const warnings: ManifestAssetSection["warnings"] = [];
  const notes: ManifestAssetSection["notes"] = [];
  for (const category of ASSET_CATEGORIES) {
    const raw = section[category];
    if (raw === undefined) {
      categories[category] = [];
      continue;
    }
    if (!Array.isArray(raw))
      throw new BrowserError("backup.invalidManifest", { detail: `${label}: ${category}` });
    const seen = new Set<string>();
    const entries: ManifestAssetEntry[] = [];
    for (const item of raw) {
      if (!isRecord(item))
        throw new BrowserError("backup.invalidManifest", { detail: `${label}: asset entry` });
      const name = assertSafeAssetName(item.name, category);
      const size = item.size_bytes;
      const digest = item.sha256;
      if (
        typeof size !== "number" ||
        !Number.isInteger(size) ||
        size < 0 ||
        size > DESKTOP_CONTRACT.maxUncompressedBytes ||
        typeof digest !== "string" ||
        !HASH_RE.test(digest)
      ) {
        throw new BrowserError("backup.invalidManifest", { detail: `${label}: asset size/hash` });
      }
      const key = normalizeNameKey(name);
      if (seen.has(key))
        throw new BrowserError("backup.invalidManifest", { detail: `${label}: duplicate asset` });
      seen.add(key);
      entries.push({ name, sizeBytes: size, sha256: digest.toLowerCase() });
    }
    categories[category] = entries;
    for (const kind of ["missing", "mismatched"] as const) {
      const rawWarnings = section[`${category}_${kind}`];
      if (rawWarnings === undefined) continue;
      if (!Array.isArray(rawWarnings))
        throw new BrowserError("backup.invalidManifest", {
          detail: `${label}: ${category}_${kind}`,
        });
      const names = rawWarnings.map((name) => assertSafeAssetName(name, category));
      if (names.length) warnings.push({ category, kind, names });
    }
    const rawNotes = section[`${category}_missing_at_import`];
    if (rawNotes !== undefined) {
      if (!Array.isArray(rawNotes))
        throw new BrowserError("backup.invalidManifest", {
          detail: `${label}: ${category}_missing_at_import`,
        });
      const names = rawNotes.map((name) => assertSafeAssetName(name, category));
      if (names.length) notes.push({ category, names });
    }
    // Unknown future warning buckets must not be silently ignored.
    for (const key of Object.keys(section)) {
      const allowed = new Set([
        "manifest_version",
        ...ASSET_CATEGORIES,
        ...ASSET_CATEGORIES.flatMap((c) => [
          `${c}_missing`,
          `${c}_mismatched`,
          `${c}_missing_at_import`,
        ]),
      ]);
      if (!allowed.has(key))
        throw new BrowserError("backup.invalidManifest", {
          detail: `${label}: unknown asset section field ${key}`,
        });
    }
  }
  return { categories, warnings, notes };
}

/** Marker a browser Lite export writes into its manifest (desktop ignores unknown keys). */
export const LITE_SOURCE_EDITION = "lite";
export const LITE_SOURCE_CONTRACT = 1;

export type BackupSourceEdition = "lite" | "desktop" | "unknown";

export interface ValidatedManifest {
  formatVersion: number;
  type: "dataset" | "collection";
  appVersion: string;
  apiKeyIncluded: boolean;
  tables: Record<string, number>;
  datasetEntries: Record<string, unknown>[];
  activeId?: string;
  hasAssetManifest: boolean;
  sourceEdition: BackupSourceEdition;
  exportedAt: string | null;
}

function sourceEditionOf(manifest: Record<string, unknown>): BackupSourceEdition {
  const edition = manifest.source_edition;
  if (edition === undefined) return "desktop";
  if (edition !== LITE_SOURCE_EDITION) return "unknown";
  const contract = manifest.source_contract;
  if (contract !== LITE_SOURCE_CONTRACT) {
    throw new BrowserError("backup.unsupportedVersion", {
      params: {
        format: Number(manifest.format),
        maxFormat: BACKUP_FORMAT.current,
        minVersion: "?",
      },
      detail: `unsupported lite source contract: ${String(contract)}`,
    });
  }
  return "lite";
}

function exportedAtOf(manifest: Record<string, unknown>): string | null {
  const value = manifest.exported_at;
  if (typeof value !== "string" || !value.trim()) return null;
  return Number.isNaN(Date.parse(value)) ? null : value;
}

export function validateManifest(manifest: unknown, collection: boolean): ValidatedManifest {
  if (!isRecord(manifest)) throw new BrowserError("backup.invalidManifest");
  const format = manifest.format;
  if (typeof format !== "number" || !Number.isInteger(format) || format < 1) {
    throw new BrowserError("backup.invalidManifest", { detail: "format" });
  }
  if (format > BACKUP_FORMAT.current) {
    throw new BrowserError("backup.unsupportedVersion", {
      params: {
        format,
        maxFormat: BACKUP_FORMAT.current,
        minVersion: `> ${DESKTOP_CONTRACT.appVersion}`,
      },
    });
  }
  if (collection) {
    // Desktop collection manifests omit the top-level flag; each child package declares it.
    if (manifest.api_key_included !== undefined && typeof manifest.api_key_included !== "boolean") {
      throw new BrowserError("backup.invalidManifest", {
        detail: "api_key_included must be a boolean",
      });
    }
  } else if (typeof manifest.api_key_included !== "boolean") {
    throw new BrowserError("backup.invalidManifest", {
      detail: "api_key_included must be a boolean",
    });
  }
  const type = manifest.type;
  if (type !== "dataset" && type !== "collection") {
    throw new BrowserError("backup.invalidManifest", { detail: "type" });
  }
  if (collection && (type !== "collection" || ![4, 5, 6, 7].includes(format))) {
    throw new BrowserError("backup.invalidManifest", { detail: "collection manifest" });
  }
  const appVersion = typeof manifest.app_version === "string" ? manifest.app_version : "";
  const tables = validateTableCounts(manifest.tables ?? {}, "manifest");
  const datasetEntries: Record<string, unknown>[] = [];
  if (Array.isArray(manifest.datasets)) {
    for (const item of manifest.datasets) {
      if (!isRecord(item))
        throw new BrowserError("backup.invalidManifest", { detail: "datasets entry" });
      datasetEntries.push(item);
    }
  } else if (manifest.datasets !== undefined) {
    throw new BrowserError("backup.invalidManifest", { detail: "datasets" });
  }
  const assetSection = manifest.asset_manifest;
  if (assetSection !== undefined) parseAssetSection(assetSection, "manifest");
  return {
    formatVersion: format,
    type,
    appVersion,
    apiKeyIncluded: manifest.api_key_included === true,
    tables,
    datasetEntries,
    activeId: typeof manifest.active_id === "string" ? manifest.active_id : undefined,
    hasAssetManifest: assetSection !== undefined,
    sourceEdition: sourceEditionOf(manifest),
    exportedAt: exportedAtOf(manifest),
  };
}

export function validateGlobalSummary(manifest: Record<string, unknown>): void {
  for (const key of ["global_llm", "global_assets", "global_services"] as const) {
    if (manifest[key] === undefined) continue;
    if (!isRecord(manifest[key])) throw new BrowserError("backup.invalidManifest", { detail: key });
  }
  const assets = manifest.global_assets;
  if (isRecord(assets) && assets.version !== 1) {
    throw new BrowserError("backup.unsupportedVersion", {
      params: {
        format: 6,
        maxFormat: BACKUP_FORMAT.current,
        minVersion: `> ${DESKTOP_CONTRACT.appVersion}`,
      },
    });
  }
  const services = manifest.global_services;
  if (isRecord(services) && services.version !== 1) {
    throw new BrowserError("backup.unsupportedVersion", {
      params: {
        format: 7,
        maxFormat: BACKUP_FORMAT.current,
        minVersion: `> ${DESKTOP_CONTRACT.appVersion}`,
      },
    });
  }
}

export function safeDatasetId(value: unknown, label: string): string {
  if (typeof value !== "string" || !DATASET_ID_RE.test(value)) {
    throw new BrowserError("backup.invalidManifest", { detail: `${label}: dataset id` });
  }
  return value;
}
