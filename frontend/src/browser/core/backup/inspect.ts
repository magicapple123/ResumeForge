// SPDX-License-Identifier: Apache-2.0
/** Inspect desktop backups (single archive or nested collection) without mutating browser data. */
import { BrowserError } from "../errors";
import { sha256Hex } from "../hash";
import type { SqlJsStatic } from "../sqlite";
import { openArchive, type OpenedArchive } from "./archive";
import { prepareGlobals } from "./globals";
import {
  HASH_RE,
  manifestExtrasOf,
  minimumDesktopVersion,
  parseAssetSection,
  safeDatasetId,
  validateManifest,
  validateTableCounts,
} from "./manifest";
import { prepareSinglePackage, type SinglePackageResult } from "./single";
import { ROOT_SOURCE_ID } from "./types";
import type {
  BackupPreview,
  CredentialStrippingSummary,
  PreparedDataset,
  PreparedExtra,
  PreparedImport,
} from "./types";

const GLOBAL_OR_IGNORED = new Set(["manifest.json", "README.txt"]);

function parseManifest(text: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new BrowserError("backup.invalidManifest", { detail: "manifest.json is not valid JSON" });
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new BrowserError("backup.invalidManifest", { detail: "manifest.json must be an object" });
  }
  return parsed as Record<string, unknown>;
}

function isOuterGlobal(path: string): boolean {
  return (
    path === "global_llm.json" ||
    path === "global_services.json" ||
    path === "global_assets.json" ||
    path.startsWith("fonts/")
  );
}

function assertOuterAssetsMatch(dataset: PreparedDataset, raw: unknown, label: string): void {
  if (raw === undefined) return;
  const section = parseAssetSection(raw, label);
  if (section.warnings.length > 0) {
    const count = section.warnings.reduce((sum, item) => sum + item.names.length, 0);
    throw new BrowserError("backup.assetMismatch", { params: { count, label } });
  }
  const owners = new Map(dataset.assets.map((asset) => [`${asset.category}/${asset.name}`, asset]));
  for (const [category, entries] of Object.entries(section.categories)) {
    for (const entry of entries) {
      const asset = owners.get(`${category}/${entry.name}`);
      if (!asset || asset.size !== entry.sizeBytes || asset.sha256 !== entry.sha256) {
        throw new BrowserError("backup.assetMismatch", {
          params: { name: `${category}/${entry.name}` },
        });
      }
    }
  }
}

function assertOuterTablesMatch(dataset: PreparedDataset, raw: unknown, label: string): void {
  if (raw === undefined) return;
  const tables = validateTableCounts(raw, label);
  for (const [table, expected] of Object.entries(tables)) {
    if (dataset.originalTableCounts[table] !== expected) {
      throw new BrowserError("backup.rowMismatch", { params: { table, label } });
    }
  }
}

function strippingOf(
  apiKeyIncluded: boolean,
  databaseSecrets: number,
  globalSecrets: number,
  mailRemoved: number,
  mailMarked: number,
): CredentialStrippingSummary {
  return {
    apiKeyIncludedInSource: apiKeyIncluded,
    databaseSecretsStripped: databaseSecrets,
    globalSecretsStripped: globalSecrets,
    mailCredentialsRemoved: mailRemoved,
    mailAccountsMarkedReauth: mailMarked,
    apiKeysStripped: apiKeyIncluded || databaseSecrets > 0 || globalSecrets > 0,
  };
}

function assertNoInnerGlobals(archive: OpenedArchive, label: string): void {
  if ([...archive.preflight.files.keys()].some(isOuterGlobal)) {
    throw new BrowserError("backup.unsupportedCollection", {
      detail: `${label}: global members inside a nested dataset package`,
    });
  }
}

async function prepareCollection(
  outer: OpenedArchive,
  manifest: Record<string, unknown>,
  engine: SqlJsStatic,
): Promise<PreparedImport> {
  const validated = validateManifest(manifest, true);
  if (validated.datasetEntries.length === 0)
    throw new BrowserError("backup.invalidManifest", { detail: "empty collection" });
  const consumed = new Set<string>(["manifest.json", "README.txt"]);
  const extras: PreparedExtra[] = [];
  const warnings = new Set<string>();
  const globalFiles = new Map<string, Uint8Array>();
  for (const path of outer.preflight.files.keys()) {
    if (isOuterGlobal(path)) globalFiles.set(path, await outer.bytes(path));
  }
  const globals = await prepareGlobals(globalFiles, manifest);
  for (const name of globals.globals.keys()) consumed.add(name);
  for (const extra of globals.extras) {
    consumed.add(extra.path);
    extras.push({ scope: "global", path: extra.path, bytes: extra.bytes });
    warnings.add("unknown_members_preserved");
  }
  let globalSecrets = globals.globalSecrets.length;
  let databaseSecrets = 0;
  let mailRemoved = 0;
  let mailMarked = 0;
  let apiKeyIncluded = false;
  const datasets: PreparedDataset[] = [];
  const sourceIds = new Set<string>();
  for (const rawEntry of validated.datasetEntries) {
    const id = safeDatasetId(rawEntry.id, "datasets");
    if (sourceIds.has(id))
      throw new BrowserError("backup.invalidManifest", {
        detail: "duplicate collection dataset id",
      });
    if (rawEntry.file !== `datasets/${id}.zip`)
      throw new BrowserError("backup.invalidManifest", { detail: "collection member path" });
    if (!outer.has(rawEntry.file))
      throw new BrowserError("backup.invalidManifest", { detail: "collection member missing" });
    if (
      typeof rawEntry.size_bytes !== "number" ||
      !Number.isInteger(rawEntry.size_bytes) ||
      rawEntry.size_bytes < 0
    ) {
      throw new BrowserError("backup.invalidManifest", { detail: "collection size_bytes" });
    }
    const subBytes = await outer.bytes(rawEntry.file);
    consumed.add(rawEntry.file);
    if (subBytes.byteLength !== rawEntry.size_bytes)
      throw new BrowserError("backup.invalidManifest", {
        detail: "collection member size mismatch",
      });
    const digest = await sha256Hex(subBytes);
    const expectedDigest = rawEntry.sha256;
    if (expectedDigest === undefined || expectedDigest === "") {
      warnings.add("collection_without_sha256");
    } else if (typeof expectedDigest !== "string" || !HASH_RE.test(expectedDigest)) {
      throw new BrowserError("backup.invalidManifest", { detail: "collection member sha256" });
    } else if (digest !== expectedDigest.toLowerCase()) {
      throw new BrowserError("backup.invalidManifest", {
        detail: `collection member sha256 mismatch (${id})`,
      });
    }
    let inner: OpenedArchive;
    try {
      inner = await openArchive(subBytes);
    } catch (error) {
      if (error instanceof BrowserError)
        throw new BrowserError("backup.invalidArchive", {
          detail: `dataset ${id}: ${error.detail ?? error.code}`,
          cause: error,
        });
      throw error;
    }
    assertNoInnerGlobals(inner, `dataset ${id}`);
    const name =
      typeof rawEntry.name === "string" && rawEntry.name.trim() ? rawEntry.name.trim() : id;
    const single: SinglePackageResult = await prepareSinglePackage(inner, engine, {
      nameHint: name,
    });
    const root = single.datasets.find((item) => item.sourceId === ROOT_SOURCE_ID);
    if (!root)
      throw new BrowserError("backup.invalidArchive", {
        detail: `dataset ${id}: root database missing`,
      });
    root.sourceId = id;
    root.name = name;
    const entryExtras: Record<string, unknown> = {};
    const known = new Set([
      "id",
      "name",
      "file",
      "sha256",
      "size_bytes",
      "app_version",
      "alembic_revision",
      "api_key_included",
      "tables",
      "asset_manifest",
    ]);
    for (const [key, value] of Object.entries(rawEntry))
      if (!known.has(key)) entryExtras[key] = value;
    root.entryExtras = { ...root.entryExtras, ...entryExtras };
    assertOuterTablesMatch(root, rawEntry.tables, `dataset "${name}"`);
    assertOuterAssetsMatch(root, rawEntry.asset_manifest, `dataset "${name}"`);
    if (
      rawEntry.alembic_revision !== undefined &&
      rawEntry.alembic_revision !== root.schemaRevision
    ) {
      throw new BrowserError("backup.rowMismatch", {
        detail: `dataset ${id}: alembic revision mismatch`,
      });
    }
    if (rawEntry.api_key_included !== undefined) {
      if (
        typeof rawEntry.api_key_included !== "boolean" ||
        rawEntry.api_key_included !== single.apiKeyIncludedInSource
      ) {
        throw new BrowserError("backup.invalidManifest", {
          detail: "collection entry api_key_included mismatch",
        });
      }
    }
    apiKeyIncluded = apiKeyIncluded || single.apiKeyIncludedInSource;
    databaseSecrets += single.credentialStripping.databaseSecretsStripped;
    globalSecrets += single.credentialStripping.globalSecretsStripped;
    mailRemoved += single.credentialStripping.mailCredentialsRemoved;
    mailMarked += single.credentialStripping.mailAccountsMarkedReauth;
    for (const warning of single.warnings) warnings.add(warning);
    sourceIds.add(id);
    datasets.push(root);
    for (const extraDataset of single.datasets) {
      if (extraDataset === root) continue;
      if (sourceIds.has(extraDataset.sourceId))
        throw new BrowserError("backup.invalidManifest", { detail: "duplicate nested dataset id" });
      sourceIds.add(extraDataset.sourceId);
      datasets.push(extraDataset);
    }
    for (const extra of single.extras) {
      extras.push({
        scope: extra.scope === ROOT_SOURCE_ID ? id : extra.scope,
        path: extra.path,
        bytes: extra.bytes,
      });
    }
  }
  for (const path of outer.preflight.files.keys()) {
    if (consumed.has(path) || GLOBAL_OR_IGNORED.has(path)) continue;
    extras.push({ scope: "global", path, bytes: await outer.bytes(path) });
    consumed.add(path);
    warnings.add("unknown_members_preserved");
  }
  const preferred = validated.activeId;
  const activeSourceId =
    preferred && sourceIds.has(preferred)
      ? preferred
      : sourceIds.has("main")
        ? "main"
        : datasets[0].sourceId;
  return {
    shape: "collection",
    formatVersion: validated.formatVersion,
    sourceAppVersion: validated.appVersion,
    sourceEdition: validated.sourceEdition,
    createdAt: validated.exportedAt,
    activeSourceId,
    datasets,
    globals: globals.globals,
    globalExtras: globals.extras,
    extras,
    globalSummary: globals.summary,
    originalManifest: manifest,
    manifestExtras: manifestExtrasOf(manifest),
    credentialStripping: strippingOf(
      apiKeyIncluded,
      databaseSecrets,
      globalSecrets,
      mailRemoved,
      mailMarked,
    ),
    warnings: [...warnings],
  };
}

/** Full validation + preparation of a desktop backup, with no side effects. */
export async function inspectBackupBytes(
  bytes: Uint8Array,
  engine: SqlJsStatic,
): Promise<PreparedImport> {
  const outer = await openArchive(bytes);
  if (!outer.has("manifest.json"))
    throw new BrowserError("backup.invalidManifest", { detail: "manifest.json missing" });
  const manifest = parseManifest(await outer.text("manifest.json"));
  const isCollection = manifest.type === "collection";
  if (isCollection) return prepareCollection(outer, manifest, engine);
  const single = await prepareSinglePackage(outer, engine);
  const globalExtras = single.globals.extras;
  const apiKeyIncluded = single.apiKeyIncludedInSource;
  return {
    shape: "single",
    formatVersion: single.formatVersion,
    sourceAppVersion: single.sourceAppVersion,
    sourceEdition: single.sourceEdition,
    createdAt: single.createdAt,
    activeSourceId: single.activeSourceId,
    datasets: single.datasets,
    globals: single.globals.globals,
    globalExtras,
    extras: single.extras,
    globalSummary: single.globals.summary,
    originalManifest: manifest,
    manifestExtras: single.manifestExtras,
    credentialStripping: strippingOf(
      apiKeyIncluded,
      single.credentialStripping.databaseSecretsStripped,
      single.credentialStripping.globalSecretsStripped,
      single.credentialStripping.mailCredentialsRemoved,
      single.credentialStripping.mailAccountsMarkedReauth,
    ),
    warnings: single.warnings,
  };
}

export function previewFromPrepared(prepared: PreparedImport): BackupPreview {
  const totalAssetBytes = prepared.datasets.reduce(
    (sum, dataset) => sum + dataset.assets.reduce((inner, asset) => inner + asset.size, 0),
    0,
  );
  return {
    shape: prepared.shape,
    formatVersion: prepared.formatVersion,
    sourceAppVersion: prepared.sourceAppVersion,
    sourceEdition: prepared.sourceEdition,
    createdAt: prepared.createdAt,
    minDesktopVersion: minimumDesktopVersion(prepared.formatVersion),
    datasetCount: prepared.datasets.length,
    datasets: prepared.datasets.map((dataset) => ({
      sourceId: dataset.sourceId,
      name: dataset.name,
      rowCount: dataset.rowCount,
      assetCount: dataset.assetCount,
      tableCounts: dataset.tableCounts,
    })),
    activeSourceId: prepared.activeSourceId,
    globalSummary: prepared.globalSummary,
    totalAssets: prepared.datasets.reduce((sum, dataset) => sum + dataset.assetCount, 0),
    totalAssetBytes,
    apiKeyIncludedInSource: prepared.credentialStripping.apiKeyIncludedInSource,
    credentialStripping: prepared.credentialStripping,
    warnings: prepared.warnings,
  };
}

export async function inspectBrowserBackup(
  bytes: Uint8Array,
  engine: SqlJsStatic,
): Promise<{ prepared: PreparedImport; preview: BackupPreview }> {
  const prepared = await inspectBackupBytes(bytes, engine);
  return { prepared, preview: previewFromPrepared(prepared) };
}
