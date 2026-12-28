// SPDX-License-Identifier: Apache-2.0
/** Build desktop-style single and nested collection backup archives from test fixtures. */
import JSZip from "jszip";
import { DESKTOP_CONTRACT } from "../core/contract";
import { sha256Hex } from "../core/hash";
import type { FixtureAsset } from "./desktopFixture";

function toBytes(value: string | Uint8Array): Uint8Array {
  return typeof value === "string" ? new TextEncoder().encode(value) : value;
}

function toMap(
  input: Map<string, Uint8Array> | Record<string, Uint8Array> | undefined,
): Map<string, Uint8Array> {
  if (!input) return new Map();
  return input instanceof Map ? input : new Map(Object.entries(input));
}

function parseObject(bytes: Uint8Array | undefined): Record<string, unknown> {
  if (!bytes) return {};
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export async function assetSectionOf(assets: FixtureAsset[]): Promise<Record<string, unknown>> {
  const section: Record<string, unknown> = { manifest_version: 1 };
  for (const category of DESKTOP_CONTRACT.assetCategories) section[category] = [];
  for (const asset of assets) {
    const list = section[asset.category] as Record<string, unknown>[];
    list.push({
      name: asset.name,
      size_bytes: asset.bytes.byteLength,
      sha256: await sha256Hex(asset.bytes),
    });
  }
  return section;
}

function addGlobalSummary(
  manifest: Record<string, unknown>,
  globals: Map<string, Uint8Array>,
): void {
  const llm = parseObject(globals.get("global_llm.json"));
  if (globals.has("global_llm.json")) {
    manifest.global_llm = { profiles: Array.isArray(llm.profiles) ? llm.profiles.length : 0 };
  }
  const services = parseObject(globals.get("global_services.json"));
  if (globals.has("global_services.json")) {
    const blocks =
      services.services &&
      typeof services.services === "object" &&
      !Array.isArray(services.services)
        ? services.services
        : {};
    manifest.global_services = { version: 1, sections: Object.keys(blocks).length };
  }
  const assets = parseObject(globals.get("global_assets.json"));
  const hasFonts = [...globals.keys()].some(
    (name) =>
      name.startsWith("fonts/") && name !== "fonts/active.json" && name !== "fonts/names.json",
  );
  if (globals.has("global_assets.json") || hasFonts) {
    manifest.global_assets = {
      version: typeof assets.version === "number" ? assets.version : 1,
      fonts: Array.isArray(assets.fonts) ? assets.fonts.length : 0,
    };
  }
}

export interface SinglePackageInput {
  dbBytes: Uint8Array;
  tables: Record<string, number>;
  format?: number;
  apiKeyIncluded?: boolean;
  assets?: FixtureAsset[];
  globals?: Map<string, Uint8Array> | Record<string, Uint8Array>;
  extras?: Record<string, string | Uint8Array>;
  includeReadme?: boolean;
  omitAssetManifest?: boolean;
  modifyManifest?: (manifest: Record<string, unknown>) => void;
}

export async function buildSinglePackage(input: SinglePackageInput): Promise<Uint8Array> {
  const assets = input.assets ?? [];
  const globals = toMap(input.globals);
  const manifest: Record<string, unknown> = {
    format: input.format ?? 1,
    app: DESKTOP_CONTRACT.appName,
    app_version: DESKTOP_CONTRACT.appVersion,
    alembic_revision: DESKTOP_CONTRACT.schemaRevision,
    exported_at: "2026-12-28T00:00:00.000Z",
    tables: input.tables,
    api_key_included: input.apiKeyIncluded ?? false,
    type: "dataset",
  };
  if (!input.omitAssetManifest) manifest.asset_manifest = await assetSectionOf(assets);
  addGlobalSummary(manifest, globals);
  input.modifyManifest?.(manifest);
  const zip = new JSZip();
  zip.file("resume_forge.db", input.dbBytes);
  zip.file("manifest.json", JSON.stringify(manifest, null, 2));
  if (input.includeReadme) zip.file("README.txt", "ResumeForge test backup\n");
  for (const asset of assets) zip.file(`${asset.category}/${asset.name}`, asset.bytes);
  for (const [name, bytes] of globals) zip.file(name, bytes);
  for (const [path, value] of Object.entries(input.extras ?? {})) zip.file(path, toBytes(value));
  return zip.generateAsync({
    type: "uint8array",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
}

export interface CollectionDatasetInput {
  id: string;
  name: string;
  dbBytes: Uint8Array;
  tables: Record<string, number>;
  assets?: FixtureAsset[];
  format?: number;
  apiKeyIncluded?: boolean;
  modifyInnerManifest?: (manifest: Record<string, unknown>) => void;
}

export interface CollectionPackageInput {
  format: number;
  datasets: CollectionDatasetInput[];
  globals?: Map<string, Uint8Array> | Record<string, Uint8Array>;
  extras?: Record<string, string | Uint8Array>;
  activeId?: string;
  omitEntrySha?: boolean;
  omitEntryAssetManifest?: boolean;
  modifyManifest?: (manifest: Record<string, unknown>) => void;
}

export async function buildCollectionPackage(input: CollectionPackageInput): Promise<Uint8Array> {
  const globals = toMap(input.globals);
  const zip = new JSZip();
  const entries: Record<string, unknown>[] = [];
  for (const dataset of input.datasets) {
    const assets = dataset.assets ?? [];
    const inner = await buildSinglePackage({
      dbBytes: dataset.dbBytes,
      tables: dataset.tables,
      format: dataset.format ?? 1,
      apiKeyIncluded: dataset.apiKeyIncluded ?? false,
      assets,
      modifyManifest: dataset.modifyInnerManifest,
    });
    zip.file(`datasets/${dataset.id}.zip`, inner);
    const entry: Record<string, unknown> = {
      id: dataset.id,
      name: dataset.name,
      file: `datasets/${dataset.id}.zip`,
      size_bytes: inner.byteLength,
      app_version: DESKTOP_CONTRACT.appVersion,
      alembic_revision: DESKTOP_CONTRACT.schemaRevision,
      api_key_included: dataset.apiKeyIncluded ?? false,
      tables: dataset.tables,
    };
    if (!input.omitEntrySha) entry.sha256 = await sha256Hex(inner);
    if (!input.omitEntryAssetManifest) entry.asset_manifest = await assetSectionOf(assets);
    entries.push(entry);
  }
  const manifest: Record<string, unknown> = {
    format: input.format,
    app: DESKTOP_CONTRACT.appName,
    app_version: DESKTOP_CONTRACT.appVersion,
    exported_at: "2026-12-28T00:00:00.000Z",
    type: "collection",
    active_id: input.activeId ?? input.datasets[0]?.id ?? "main",
    tables: {},
    datasets: entries,
  };
  addGlobalSummary(manifest, globals);
  input.modifyManifest?.(manifest);
  zip.file("manifest.json", JSON.stringify(manifest, null, 2));
  zip.file("README.txt", "ResumeForge collection test backup\n");
  for (const [name, bytes] of globals) zip.file(name, bytes);
  for (const [path, value] of Object.entries(input.extras ?? {})) zip.file(path, toBytes(value));
  return zip.generateAsync({
    type: "uint8array",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
}
