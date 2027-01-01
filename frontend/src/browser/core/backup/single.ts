// SPDX-License-Identifier: Apache-2.0
/** Parse, validate and prepare a single-dataset desktop backup archive. */
import { ASSET_CATEGORIES, DESKTOP_CONTRACT } from "../contract";
import { BrowserError } from "../errors";
import { sha256Hex } from "../hash";
import type { SqlJsStatic } from "../sqlite";
import { openArchive, type OpenedArchive } from "./archive";
import { prepareGlobals, type PreparedGlobals } from "./globals";
import {
  manifestExtrasOf,
  parseAssetSection,
  safeDatasetId,
  validateManifest,
  validateTableCounts,
  type BackupSourceEdition,
  type ManifestAssetSection,
} from "./manifest";
import { validateAndSanitizeDatabase } from "./validateDb";
import {
  ROOT_SOURCE_ID,
  type PreparedAsset,
  type PreparedDataset,
  type PreparedExtra,
} from "./types";

const ENTRY_KEYS = new Set([
  "id",
  "name",
  "file",
  "metadata_file",
  "size_bytes",
  "tables",
  "asset_manifest",
]);
const IGNORED_MEMBERS = new Set(["manifest.json", "README.txt", "resume_forge.db"]);

export interface SinglePackageResult {
  datasets: PreparedDataset[];
  globals: PreparedGlobals;
  extras: PreparedExtra[];
  activeSourceId: string;
  manifestExtras: Record<string, unknown>;
  formatVersion: number;
  sourceAppVersion: string;
  sourceEdition: BackupSourceEdition;
  createdAt: string | null;
  apiKeyIncludedInSource: boolean;
  credentialStripping: {
    databaseSecretsStripped: number;
    globalSecretsStripped: number;
    mailCredentialsRemoved: number;
    mailAccountsMarkedReauth: number;
  };
  warnings: string[];
}

function parseJsonObject(text: string, label: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new BrowserError("backup.invalidManifest", { detail: `${label}: invalid JSON` });
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new BrowserError("backup.invalidManifest", { detail: `${label}: object expected` });
  }
  return parsed as Record<string, unknown>;
}

function isGlobalMember(path: string): boolean {
  return (
    path === "global_llm.json" ||
    path === "global_services.json" ||
    path === "global_assets.json" ||
    path.startsWith("fonts/")
  );
}

async function readAssetSet(
  archive: OpenedArchive,
  basePrefix: string,
  section: ManifestAssetSection | undefined,
  scope: string,
  label: string,
  consumed: Set<string>,
  extras: PreparedExtra[],
  warnings: Set<string>,
): Promise<PreparedAsset[]> {
  const assets: PreparedAsset[] = [];
  const prefixOf = (category: string) => `${basePrefix}${category}/`;
  if (section) {
    if (section.warnings.length > 0) {
      const count = section.warnings.reduce((sum, item) => sum + item.names.length, 0);
      throw new BrowserError("backup.assetMismatch", { params: { count, label } });
    }
    for (const category of ASSET_CATEGORIES) {
      for (const entry of section.categories[category] ?? []) {
        const path = `${prefixOf(category)}${entry.name}`;
        if (!archive.has(path))
          throw new BrowserError("backup.assetMismatch", { params: { name: path } });
        const bytes = await archive.bytes(path);
        const digest = await sha256Hex(bytes);
        if (bytes.byteLength !== entry.sizeBytes || digest !== entry.sha256) {
          throw new BrowserError("backup.assetMismatch", { params: { name: path } });
        }
        assets.push({ category, name: entry.name, bytes, size: bytes.byteLength, sha256: digest });
        consumed.add(path);
      }
    }
    if (section.notes.length > 0) warnings.add("assets_missing_at_import");
    // Unreferenced files in a declared section are preserved as extras instead of dropped.
    for (const path of archive.preflight.files.keys()) {
      if (consumed.has(path)) continue;
      if (ASSET_CATEGORIES.some((category) => path.startsWith(prefixOf(category)))) {
        extras.push({ scope, path, bytes: await archive.bytes(path) });
        consumed.add(path);
        warnings.add("unknown_members_preserved");
      }
    }
    return assets;
  }
  warnings.add("legacy_assets_collected");
  for (const path of archive.preflight.files.keys()) {
    for (const category of ASSET_CATEGORIES) {
      const prefix = prefixOf(category);
      if (!path.startsWith(prefix)) continue;
      const name = path.slice(prefix.length);
      if (!name || name.includes("/")) continue;
      const bytes = await archive.bytes(path);
      assets.push({
        category,
        name,
        bytes,
        size: bytes.byteLength,
        sha256: await sha256Hex(bytes),
      });
      consumed.add(path);
    }
  }
  return assets;
}

function emptyStripping() {
  return {
    databaseSecretsStripped: 0,
    globalSecretsStripped: 0,
    mailCredentialsRemoved: 0,
    mailAccountsMarkedReauth: 0,
  };
}

/** Prepare one single-dataset archive (root DB + optional extras + globals). */
export async function prepareSinglePackage(
  archive: OpenedArchive,
  engine: SqlJsStatic,
  options: { nameHint?: string; sourceFileName?: string } = {},
): Promise<SinglePackageResult> {
  if (!archive.has("manifest.json"))
    throw new BrowserError("backup.invalidManifest", { detail: "manifest.json missing" });
  if (!archive.has("resume_forge.db")) throw new BrowserError("backup.missingDatabase");
  const manifest = parseJsonObject(await archive.text("manifest.json"), "manifest.json");
  const validated = validateManifest(manifest, false);
  if (validated.type === "collection") {
    throw new BrowserError("backup.unsupportedCollection", {
      detail: "nested collections are not supported inside a single package",
    });
  }
  const consumed = new Set<string>(["manifest.json", "README.txt"]);
  const extras: PreparedExtra[] = [];
  const warnings = new Set<string>();
  const stripping = emptyStripping();

  const globalFiles = new Map<string, Uint8Array>();
  for (const path of archive.preflight.files.keys()) {
    if (isGlobalMember(path)) globalFiles.set(path, await archive.bytes(path));
  }
  const globals = await prepareGlobals(globalFiles, manifest);
  for (const name of globals.globals.keys()) consumed.add(name);
  for (const extra of globals.extras) {
    consumed.add(extra.path);
    extras.push({ scope: "global", path: extra.path, bytes: extra.bytes });
    warnings.add("unknown_members_preserved");
  }
  stripping.globalSecretsStripped += globals.globalSecrets.length;

  const rootBytes = await archive.bytes("resume_forge.db");
  consumed.add("resume_forge.db");
  const rootValidated = await validateAndSanitizeDatabase(engine, rootBytes, {
    label: "resume_forge.db",
    manifest,
    expectedTables: validated.tables,
  });
  stripping.databaseSecretsStripped += rootValidated.databaseSecrets.length;
  stripping.mailCredentialsRemoved += rootValidated.mailCredentialsRemoved;
  stripping.mailAccountsMarkedReauth += rootValidated.mailAccountsMarkedReauth;
  const rootSection =
    manifest.asset_manifest !== undefined
      ? parseAssetSection(manifest.asset_manifest, "manifest")
      : undefined;
  const rootAssets = await readAssetSet(
    archive,
    "",
    rootSection,
    ROOT_SOURCE_ID,
    "active dataset",
    consumed,
    extras,
    warnings,
  );
  const rootName =
    (options.nameHint ?? "").trim() ||
    (options.sourceFileName ?? "").replace(/\.zip$/i, "") ||
    DESKTOP_CONTRACT.defaultDatasetName;
  const datasets: PreparedDataset[] = [
    {
      sourceId: ROOT_SOURCE_ID,
      name: rootName,
      dbBytes: rootValidated.dbBytes,
      assets: rootAssets,
      originalManifest: manifest,
      manifestExtras: manifestExtrasOf(manifest),
      entryExtras: {},
      formatVersion: validated.formatVersion,
      appVersion: validated.appVersion,
      schemaRevision: String(manifest.alembic_revision ?? DESKTOP_CONTRACT.schemaRevision),
      originalTableCounts: rootValidated.originalTableCounts,
      tableCounts: rootValidated.tableCounts,
      rowCount: rootValidated.rowCount,
      assetCount: rootAssets.length,
    },
  ];

  const seenIds = new Set<string>();
  for (const rawEntry of validated.datasetEntries) {
    const id = safeDatasetId(rawEntry.id, "datasets");
    if (seenIds.has(id))
      throw new BrowserError("backup.invalidManifest", { detail: "duplicate dataset id" });
    seenIds.add(id);
    if (rawEntry.file !== `datasets/${id}.db`)
      throw new BrowserError("backup.invalidManifest", { detail: "dataset member path" });
    if (!archive.has(rawEntry.file))
      throw new BrowserError("backup.missingDatabase", { detail: `datasets/${id}.db` });
    if (
      typeof rawEntry.size_bytes !== "number" ||
      !Number.isInteger(rawEntry.size_bytes) ||
      rawEntry.size_bytes < 0
    ) {
      throw new BrowserError("backup.invalidManifest", { detail: "dataset size_bytes" });
    }
    const dbBytes = await archive.bytes(rawEntry.file);
    consumed.add(rawEntry.file);
    if (dbBytes.byteLength !== rawEntry.size_bytes)
      throw new BrowserError("backup.invalidManifest", { detail: "dataset size mismatch" });
    let metadata: Record<string, unknown> = {};
    const metadataFile =
      typeof rawEntry.metadata_file === "string" ? rawEntry.metadata_file : `datasets/${id}.json`;
    if (metadataFile !== `datasets/${id}.json`)
      throw new BrowserError("backup.invalidManifest", { detail: "dataset metadata path" });
    if (archive.has(metadataFile)) {
      metadata = parseJsonObject(await archive.text(metadataFile), metadataFile);
      consumed.add(metadataFile);
    }
    const originalManifest =
      metadata.manifest &&
      typeof metadata.manifest === "object" &&
      !Array.isArray(metadata.manifest)
        ? (metadata.manifest as Record<string, unknown>)
        : {};
    const expectedTables =
      rawEntry.tables !== undefined
        ? validateTableCounts(rawEntry.tables, `datasets.${id}`)
        : originalManifest.tables !== undefined
          ? validateTableCounts(originalManifest.tables, `datasets.${id}.manifest`)
          : {};
    const label = `dataset "${String(rawEntry.name ?? metadata.name ?? id)}"`;
    const validatedDb = await validateAndSanitizeDatabase(engine, dbBytes, {
      label,
      manifest: originalManifest,
      expectedTables,
    });
    stripping.databaseSecretsStripped += validatedDb.databaseSecrets.length;
    stripping.mailCredentialsRemoved += validatedDb.mailCredentialsRemoved;
    stripping.mailAccountsMarkedReauth += validatedDb.mailAccountsMarkedReauth;
    const section =
      rawEntry.asset_manifest !== undefined
        ? parseAssetSection(rawEntry.asset_manifest, label)
        : undefined;
    const assets = await readAssetSet(
      archive,
      `datasets/${id}/`,
      section,
      id,
      label,
      consumed,
      extras,
      warnings,
    );
    const entryExtras: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(rawEntry))
      if (!ENTRY_KEYS.has(key)) entryExtras[key] = value;
    datasets.push({
      sourceId: id,
      name: String(rawEntry.name || metadata.name || id),
      dbBytes: validatedDb.dbBytes,
      assets,
      originalManifest,
      manifestExtras: manifestExtrasOf(originalManifest),
      entryExtras,
      extraMetadata: metadata,
      formatVersion: validated.formatVersion,
      appVersion: validated.appVersion,
      schemaRevision:
        typeof originalManifest.alembic_revision === "string"
          ? originalManifest.alembic_revision
          : DESKTOP_CONTRACT.schemaRevision,
      originalTableCounts: validatedDb.originalTableCounts,
      tableCounts: validatedDb.tableCounts,
      rowCount: validatedDb.rowCount,
      assetCount: assets.length,
    });
  }

  for (const path of archive.preflight.files.keys()) {
    if (consumed.has(path) || IGNORED_MEMBERS.has(path)) continue;
    const datasetMatch = /^datasets\/([^/]+)\//.exec(path);
    const scope = datasetMatch && seenIds.has(datasetMatch[1]) ? datasetMatch[1] : ROOT_SOURCE_ID;
    extras.push({ scope, path, bytes: await archive.bytes(path) });
    consumed.add(path);
    warnings.add("unknown_members_preserved");
  }

  return {
    datasets,
    globals,
    extras,
    activeSourceId: ROOT_SOURCE_ID,
    manifestExtras: manifestExtrasOf(manifest),
    formatVersion: validated.formatVersion,
    sourceAppVersion: validated.appVersion,
    sourceEdition: validated.sourceEdition,
    createdAt: validated.exportedAt,
    apiKeyIncludedInSource: validated.apiKeyIncluded,
    credentialStripping: stripping,
    warnings: [...warnings],
  };
}

export async function prepareSingleArchive(
  bytes: Uint8Array,
  engine: SqlJsStatic,
  options: { nameHint?: string; sourceFileName?: string } = {},
): Promise<SinglePackageResult> {
  return prepareSinglePackage(await openArchive(bytes), engine, options);
}
