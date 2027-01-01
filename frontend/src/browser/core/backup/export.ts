// SPDX-License-Identifier: Apache-2.0
/** Build a desktop-importable single-archive full backup from browser storage. */
import JSZip from "jszip";
import { ASSET_CATEGORIES, BACKUP_FORMAT, DESKTOP_CONTRACT } from "../contract";
import { BrowserError } from "../errors";
import { sha256Hex, utf8Text } from "../hash";
import { openSqlite, type SqliteConnection, type SqlJsStatic } from "../sqlite";
import type { ArchiveExtraRecord, AssetRecord, DatasetRecord, GlobalRecord } from "../model";
import { assertSafeAssetName, normalizeNameKey, validateMemberPath } from "./archive";
import { LITE_SOURCE_CONTRACT, LITE_SOURCE_EDITION } from "./manifest";
import { summarizeGlobals } from "./globals";
import {
  assertMailCredentialsGone,
  assertNoResidualSecrets,
  collectDatabaseSecrets,
  sanitizeGlobalMembers,
  stripDatabaseSecrets,
  tableExists,
} from "./sanitize";
import type { BackupDatasetReport, BackupExportResult, BackupAssetReport } from "./types";

export interface ExportSource {
  datasets: { record: DatasetRecord; assets: AssetRecord[] }[];
  activeDatasetId: string;
  globals: GlobalRecord[];
  extras: ArchiveExtraRecord[];
}

interface PreparedExportDataset {
  record: DatasetRecord;
  dbBytes: Uint8Array;
  tableCounts: Record<string, number>;
  rowCount: number;
  assets: BackupAssetReport[];
  assetBytes: Map<string, Uint8Array>;
  assetManifest: Record<string, unknown>;
  assetWarnings: { category: string; name: string; kind: "missing" | "mismatched" }[];
  secrets: string[];
  mailRemoved: number;
  mailMarked: number;
}

function collectReferences(conn: SqliteConnection): {
  referenced: Map<string, Set<string>>;
  recorded: Map<string, string>;
} {
  const referenced = new Map<string, Set<string>>(
    ASSET_CATEGORIES.map((category) => [category, new Set<string>()]),
  );
  const recorded = new Map<string, string>();
  if (tableExists(conn, "user_file")) {
    for (const row of conn.all<{ disk_name: string | null; sha256: string | null }>(
      "SELECT disk_name, sha256 FROM user_file",
    )) {
      if (typeof row.disk_name === "string" && row.disk_name) {
        referenced.get("user_files")!.add(assertSafeAssetName(row.disk_name, "user_files"));
        if (typeof row.sha256 === "string" && row.sha256)
          recorded.set(`${row.disk_name}`, row.sha256);
      }
    }
  }
  if (tableExists(conn, "referral")) {
    for (const row of conn.all<{ note_images: string | null }>(
      "SELECT note_images FROM referral",
    )) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(row.note_images ?? "[]");
      } catch {
        parsed = [];
      }
      if (!Array.isArray(parsed)) continue;
      for (const entry of parsed) {
        if (typeof entry !== "string" || !entry.startsWith("referral_images/")) continue;
        const name = entry.slice("referral_images/".length);
        if (!name || name.includes("/") || name.includes("\\")) continue;
        referenced.get("referral_images")!.add(assertSafeAssetName(name, "referral_images"));
      }
    }
  }
  if (tableExists(conn, "resume_export_artifact")) {
    for (const row of conn.all<{ disk_name: string | null }>(
      "SELECT disk_name FROM resume_export_artifact",
    )) {
      if (typeof row.disk_name === "string" && row.disk_name) {
        referenced.get("export_archive")!.add(assertSafeAssetName(row.disk_name, "export_archive"));
      }
    }
  }
  return { referenced, recorded };
}

async function prepareExportDataset(
  engine: SqlJsStatic,
  record: DatasetRecord,
  assets: AssetRecord[],
): Promise<PreparedExportDataset> {
  let conn: SqliteConnection;
  try {
    conn = openSqlite(engine, new Uint8Array(record.dbBytes));
  } catch (error) {
    throw new BrowserError("backup.integrity", {
      detail: `dataset ${record.name}: cannot open database`,
      cause: error,
    });
  }
  let cleanBytes: Uint8Array;
  let tableCounts: Record<string, number>;
  let references: ReturnType<typeof collectReferences>;
  let secrets: string[];
  let mailRemoved = 0;
  let mailMarked = 0;
  try {
    secrets = collectDatabaseSecrets(conn);
    if (tableExists(conn, DESKTOP_CONTRACT.mailCredentialTable)) {
      mailRemoved = Number(
        conn.get<{ count: number }>(
          `SELECT COUNT(*) AS count FROM ${DESKTOP_CONTRACT.mailCredentialTable}`,
        )?.count ?? 0,
      );
    }
    if (tableExists(conn, DESKTOP_CONTRACT.mailAccountTable)) {
      mailMarked = Number(
        conn.get<{ count: number }>(
          `SELECT COUNT(*) AS count FROM ${DESKTOP_CONTRACT.mailAccountTable} WHERE status != ?`,
          [DESKTOP_CONTRACT.mailReauthStatus],
        )?.count ?? 0,
      );
    }
    stripDatabaseSecrets(conn);
    assertMailCredentialsGone(conn);
    cleanBytes = conn.exportBytes();
  } catch (error) {
    conn.close();
    throw error;
  } finally {
    conn.close();
  }
  const cleanConn = openSqlite(engine, cleanBytes);
  try {
    tableCounts = {};
    for (const table of DESKTOP_CONTRACT.tables) {
      const safe = table.replace(/"/g, '""');
      tableCounts[table] = Number(
        cleanConn.get<{ count: number }>(`SELECT COUNT(*) AS count FROM "${safe}"`)?.count ?? 0,
      );
    }
    references = collectReferences(cleanConn);
  } finally {
    cleanConn.close();
  }
  const stored = new Map<
    string,
    { category: string; name: string; bytes: Uint8Array; size: number; sha256: string }
  >();
  const assetBytes = new Map<string, Uint8Array>();
  for (const asset of assets) {
    const name = assertSafeAssetName(asset.name, asset.category);
    const bytes = new Uint8Array(asset.bytes);
    const digest = await sha256Hex(bytes);
    if (digest !== asset.sha256 || bytes.byteLength !== asset.size) {
      throw new BrowserError("backup.assetMismatch", {
        params: { name: `${asset.category}/${name}` },
      });
    }
    stored.set(`${asset.category}/${normalizeNameKey(name)}`, {
      category: asset.category,
      name,
      bytes,
      size: bytes.byteLength,
      sha256: digest,
    });
    assetBytes.set(`${asset.category}/${name}`, bytes);
  }
  const assetWarnings: PreparedExportDataset["assetWarnings"] = [];
  const missingByCategory = new Map<string, string[]>();
  const mismatchedByCategory = new Map<string, string[]>();
  for (const category of ASSET_CATEGORIES) {
    const wanted = references.referenced.get(category) ?? new Set<string>();
    for (const name of [...wanted].sort()) {
      const asset = stored.get(`${category}/${normalizeNameKey(name)}`);
      if (!asset) {
        assetWarnings.push({ category, name, kind: "missing" });
        missingByCategory.set(category, [...(missingByCategory.get(category) ?? []), name]);
        continue;
      }
      const expected = category === "user_files" ? references.recorded.get(name) : undefined;
      if (expected && expected.toLowerCase() !== asset.sha256) {
        assetWarnings.push({ category, name, kind: "mismatched" });
        mismatchedByCategory.set(category, [...(mismatchedByCategory.get(category) ?? []), name]);
      }
    }
  }
  const categories: Record<string, BackupAssetReport[]> = {};
  const manifestCategories: Record<string, unknown[]> = {};
  for (const category of ASSET_CATEGORIES) {
    const entries = [...stored.values()]
      .filter((item) => item.category === category)
      .sort((left, right) => left.name.localeCompare(right.name));
    categories[category] = entries.map((item) => ({
      category,
      name: item.name,
      sizeBytes: item.size,
      sha256: item.sha256,
    }));
    manifestCategories[category] = entries.map((item) => ({
      name: item.name,
      size_bytes: item.size,
      sha256: item.sha256,
    }));
  }
  const assetManifest: Record<string, unknown> = { manifest_version: 1, ...manifestCategories };
  for (const [category, names] of missingByCategory) assetManifest[`${category}_missing`] = names;
  for (const [category, names] of mismatchedByCategory)
    assetManifest[`${category}_mismatched`] = names;
  const allAssets = ASSET_CATEGORIES.flatMap((category) => categories[category] ?? []);
  return {
    record,
    dbBytes: cleanBytes,
    tableCounts,
    rowCount: Object.values(tableCounts).reduce((sum, value) => sum + value, 0),
    assets: allAssets,
    assetBytes,
    assetManifest,
    assetWarnings,
    secrets,
    mailRemoved,
    mailMarked,
  };
}

function extraPathFor(scope: string, path: string, collision: boolean): string {
  validateMemberPath(path);
  if (!collision) return path;
  const prefix = `browser-extras/${scope || "global"}/`;
  return prefix + path.replace(/^\/+/, "");
}

function tsStamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}-${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`;
}

/** Build a complete backup (single archive with extras), always stripping credentials. */
export async function buildBrowserBackup(
  source: ExportSource,
  engine: SqlJsStatic,
  options: { fileName?: string; now?: Date } = {},
): Promise<BackupExportResult> {
  if (source.datasets.length === 0)
    throw new BrowserError("backup.importFailed", { detail: "no datasets" });
  const active =
    source.datasets.find((item) => item.record.id === source.activeDatasetId) ?? source.datasets[0];
  const ordered = [
    active,
    ...source.datasets
      .filter((item) => item !== active)
      .sort(
        (a, b) =>
          a.record.createdAt.localeCompare(b.record.createdAt) ||
          a.record.id.localeCompare(b.record.id),
      ),
  ];
  const prepared: PreparedExportDataset[] = [];
  for (const item of ordered)
    prepared.push(await prepareExportDataset(engine, item.record, item.assets));

  const globalMap = new Map<string, Uint8Array>();
  for (const item of source.globals) globalMap.set(item.name, new Uint8Array(item.bytes));
  const sanitizedGlobals = sanitizeGlobalMembers(globalMap);
  const globalFiles = sanitizedGlobals.files;
  const globalSummary = summarizeGlobals(globalFiles);
  const hasServices = globalFiles.has("global_services.json");
  const hasAssets =
    globalFiles.has("global_assets.json") ||
    [...globalFiles.keys()].some(
      (name) =>
        name.startsWith("fonts/") && name !== "fonts/active.json" && name !== "fonts/names.json",
    );
  const hasLlm = globalFiles.has("global_llm.json");
  const hasExtras = prepared.length > 1;
  const formatVersion = hasServices
    ? BACKUP_FORMAT.globalServices
    : hasAssets
      ? BACKUP_FORMAT.globalAssets
      : hasLlm
        ? BACKUP_FORMAT.globalConfig
        : hasExtras
          ? BACKUP_FORMAT.multiDataset
          : BACKUP_FORMAT.single;
  const now = options.now ?? new Date();
  const exportedAt = now.toISOString();
  const fileStamp = tsStamp(now);
  const filename = options.fileName ?? `resumeforge-browser-backup-${fileStamp}.zip`;
  const globalJsonTexts = [...globalFiles.entries()]
    .filter(([name]) => name.endsWith(".json"))
    .map(([, bytes]) => utf8Text(bytes));
  const allSecrets = [
    ...new Set([...prepared.flatMap((item) => item.secrets), ...sanitizedGlobals.secrets]),
  ];
  for (const item of prepared) assertNoResidualSecrets(item.dbBytes, globalJsonTexts, allSecrets);
  const allAssetWarnings = prepared.flatMap((item) => item.assetWarnings);
  const warnings = new Set<string>();
  if (allAssetWarnings.some((item) => item.kind === "missing")) warnings.add("assets_missing");
  if (allAssetWarnings.some((item) => item.kind === "mismatched"))
    warnings.add("assets_mismatched");
  if (allSecrets.length > 0) warnings.add("credentials_stripped");

  const zip = new JSZip();
  const generatedPaths = new Set<string>(["manifest.json", "README.txt", "resume_forge.db"]);
  const root = prepared[0];
  zip.file("resume_forge.db", root.dbBytes);
  for (const category of ASSET_CATEGORIES) {
    for (const asset of root.assets.filter((item) => item.category === category)) {
      const path = `${category}/${asset.name}`;
      zip.file(path, root.assetBytes.get(`${category}/${asset.name}`)!);
      generatedPaths.add(path);
    }
  }
  const datasetEntries: Record<string, unknown>[] = [];
  for (const extra of prepared.slice(1)) {
    const id = extra.record.id;
    if (!/^(?:main|[0-9a-f]{16})$/.test(id)) {
      throw new BrowserError("backup.importFailed", {
        detail: `dataset id ${id} cannot be exported as extra`,
      });
    }
    const dbPath = `datasets/${id}.db`;
    const metadataPath = `datasets/${id}.json`;
    zip.file(dbPath, extra.dbBytes);
    const metadataManifest = {
      format: formatVersion,
      app: DESKTOP_CONTRACT.appName,
      app_version: DESKTOP_CONTRACT.appVersion,
      alembic_revision: DESKTOP_CONTRACT.schemaRevision,
      exported_at: exportedAt,
      tables: extra.tableCounts,
      api_key_included: false,
      type: "dataset",
      asset_manifest: extra.assetManifest,
      ...(extra.record.manifestExtras ?? {}),
    };
    const metadata = {
      source: DESKTOP_CONTRACT.importedSourceLabel,
      created_at: extra.record.createdAt,
      ...(extra.record.extraMetadata ?? {}),
      name: extra.record.name,
      manifest: metadataManifest,
    };
    zip.file(metadataPath, JSON.stringify(metadata, null, 2));
    generatedPaths.add(dbPath);
    generatedPaths.add(metadataPath);
    for (const category of ASSET_CATEGORIES) {
      for (const asset of extra.assets.filter((item) => item.category === category)) {
        const path = `datasets/${id}/${category}/${asset.name}`;
        zip.file(path, extra.assetBytes.get(`${category}/${asset.name}`)!);
        generatedPaths.add(path);
      }
    }
    datasetEntries.push({
      id,
      name: extra.record.name,
      file: dbPath,
      metadata_file: metadataPath,
      size_bytes: extra.dbBytes.byteLength,
      tables: extra.tableCounts,
      asset_manifest: extra.assetManifest,
      ...(extra.record.entryExtras ?? {}),
    });
  }
  for (const [name, bytes] of globalFiles) {
    zip.file(name, bytes);
    generatedPaths.add(name);
  }
  for (const extra of source.extras) {
    const candidate = extra.path;
    let emitted = candidate;
    try {
      validateMemberPath(candidate);
    } catch (error) {
      throw new BrowserError("backup.unsafePath", {
        detail: `preserved extra member path is unsafe: ${candidate}`,
        cause: error,
      });
    }
    if (generatedPaths.has(emitted) || emitted === "manifest.json" || emitted === "README.txt") {
      emitted = extraPathFor(extra.scope, candidate, true);
      if (generatedPaths.has(emitted))
        emitted = `browser-extras/${extra.scope || "global"}/${Date.now()}-${candidate.replace(/\//g, "_")}`;
    }
    if (generatedPaths.has(emitted)) {
      throw new BrowserError("backup.importFailed", {
        detail: `preserved member collision: ${candidate}`,
      });
    }
    zip.file(emitted, new Uint8Array(extra.bytes));
    generatedPaths.add(emitted);
    warnings.add("unknown_members_preserved");
  }
  const manifest: Record<string, unknown> = {
    format: formatVersion,
    app: DESKTOP_CONTRACT.appName,
    app_version: DESKTOP_CONTRACT.appVersion,
    // Explicit Lite provenance: desktop import ignores unknown keys, while the
    // Lite overwrite restore refuses archives that do not carry this marker.
    source_edition: LITE_SOURCE_EDITION,
    source_contract: LITE_SOURCE_CONTRACT,
    alembic_revision: DESKTOP_CONTRACT.schemaRevision,
    exported_at: exportedAt,
    tables: root.tableCounts,
    api_key_included: false,
    type: "dataset",
    asset_manifest: root.assetManifest,
    uncovered: [],
    uncovered_count: 0,
    ...(root.record.manifestExtras ?? {}),
  };
  if (hasLlm) manifest.global_llm = { profiles: globalSummary.llmProfiles };
  if (hasAssets) manifest.global_assets = { version: 1, fonts: globalSummary.fonts };
  if (hasServices)
    manifest.global_services = { version: 1, sections: globalSummary.servicesSections };
  if (datasetEntries.length > 0) manifest.datasets = datasetEntries;
  zip.file("manifest.json", JSON.stringify(manifest, null, 2));

  const bytes = await zip.generateAsync({
    type: "uint8array",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
  const digest = await sha256Hex(bytes);
  const blob = new Blob([bytes as unknown as BlobPart], { type: "application/zip" });
  const datasets: BackupDatasetReport[] = prepared.map((item) => ({
    id: item.record.id,
    name: item.record.name,
    rowCount: item.rowCount,
    tableCounts: item.tableCounts,
    assetCount: item.assets.length,
    assets: item.assets.map((asset) => ({
      category: asset.category,
      name: asset.name,
      sizeBytes: asset.sizeBytes,
      sha256: asset.sha256,
    })),
  }));
  return {
    filename,
    formatVersion,
    bytes,
    blob,
    sizeBytes: bytes.byteLength,
    sha256: digest,
    datasets,
    globals: globalSummary,
    credentialStripping: {
      apiKeyIncludedInSource: false,
      databaseSecretsStripped: prepared.reduce((sum, item) => sum + item.secrets.length, 0),
      globalSecretsStripped: sanitizedGlobals.secrets.length,
      mailCredentialsRemoved: prepared.reduce((sum, item) => sum + item.mailRemoved, 0),
      mailAccountsMarkedReauth: prepared.reduce((sum, item) => sum + item.mailMarked, 0),
      apiKeysStripped:
        prepared.some((item) => item.secrets.length > 0) || sanitizedGlobals.secrets.length > 0,
    },
    warnings: [...warnings],
    incomplete: allAssetWarnings.length > 0,
    assetWarnings: allAssetWarnings,
    createdAt: exportedAt,
  };
}
