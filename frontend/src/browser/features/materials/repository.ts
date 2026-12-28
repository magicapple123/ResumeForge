// SPDX-License-Identifier: Apache-2.0
/** user_file + platform.files operations for the attachments page (no React, no direct IDB). */
import { BrowserError } from "../../core/errors";
import type { BrowserPlatform } from "../../platform/contracts";
import { MaterialFileError } from "./errors";
import { formatSqliteUtc } from "./format";
import {
  MATERIAL_SOURCE_REF,
  MATERIAL_SOURCE_TYPE,
  MATERIAL_SOURCES_JSON,
  USER_FILES_CATEGORY,
  checkUploadSize,
  materialDiskName,
  normalizeMaterialMime,
  safeOriginalName,
} from "./naming";

export interface MaterialRecord {
  id: number;
  sha256: string;
  diskName: string;
  originalName: string;
  mime: string;
  size: number;
  sourceType: string;
  sourceRef: string;
  sourcesJson: string;
  createdAt: string;
}

export interface MaterialAsset {
  name: string;
  size: number;
  sha256: string;
}

export interface MaterialLoadResult {
  records: MaterialRecord[];
  orphans: MaterialAsset[];
}

export interface MaterialUploadInput {
  name: string;
  mime: string;
  bytes: Uint8Array;
}

export type MaterialUploadOutcome =
  { status: "uploaded"; record: MaterialRecord } | { status: "duplicate"; record: MaterialRecord };

export interface MaterialDeleteOutcome {
  removed: boolean;
  diskName: string;
  referencesRemaining: number;
}

interface UserFileRow {
  id: number | string | null;
  sha256: string | null;
  disk_name: string | null;
  original_name: string | null;
  mime: string | null;
  size: number | string | null;
  source_type: string | null;
  source_ref: string | null;
  sources_json: string | null;
  created_at: string | null;
}

const USER_FILE_COLUMNS =
  "id, sha256, disk_name, original_name, mime, size, source_type, source_ref, sources_json, created_at";
const LIST_SQL = `SELECT ${USER_FILE_COLUMNS} FROM user_file ORDER BY created_at DESC, id DESC`;
const SELECT_BY_SHA_SQL = `SELECT ${USER_FILE_COLUMNS} FROM user_file WHERE sha256 = ? ORDER BY id ASC LIMIT 1`;
const SELECT_BY_DISK_NAME_SQL = "SELECT id FROM user_file WHERE disk_name = ? LIMIT 1";
const INSERT_SQL =
  "INSERT INTO user_file (sha256, disk_name, original_name, mime, size, source_type, source_ref, sources_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)";
const SELECT_FOR_DELETE_SQL = "SELECT id, disk_name FROM user_file WHERE id = ?";
const DELETE_SQL = "DELETE FROM user_file WHERE id = ?";
const COUNT_BY_DISK_NAME_SQL = "SELECT COUNT(*) AS count FROM user_file WHERE disk_name = ?";

function toRecord(row: UserFileRow): MaterialRecord {
  return {
    id: Number(row.id ?? 0),
    sha256: String(row.sha256 ?? ""),
    diskName: String(row.disk_name ?? ""),
    originalName: String(row.original_name ?? ""),
    mime: String(row.mime || "application/octet-stream"),
    size: Number(row.size ?? 0),
    sourceType: String(row.source_type ?? ""),
    sourceRef: String(row.source_ref ?? ""),
    sourcesJson: String(row.sources_json ?? "[]"),
    createdAt: String(row.created_at ?? ""),
  };
}

/** Rows are the source of truth; stored bytes without any row are surfaced as pending cleanup. */
export async function loadMaterials(
  platform: BrowserPlatform,
  datasetId: string,
): Promise<MaterialLoadResult> {
  const rows = await platform.db.all<UserFileRow>(LIST_SQL);
  const records = rows.map(toRecord);
  const referenced = new Set(records.map((record) => record.diskName));
  const assets = await platform.files.list(datasetId, USER_FILES_CATEGORY);
  const orphans = assets
    .filter((asset) => asset.category === USER_FILES_CATEGORY && !referenced.has(asset.name))
    .map((asset) => ({ name: asset.name, size: asset.size, sha256: asset.sha256 }))
    .sort((left, right) => left.name.localeCompare(right.name));
  return { records, orphans };
}

export async function readMaterialBytes(
  platform: BrowserPlatform,
  datasetId: string,
  diskName: string,
): Promise<Uint8Array | null> {
  return platform.files.read(datasetId, USER_FILES_CATEGORY, diskName);
}

export async function removeMaterialAsset(
  platform: BrowserPlatform,
  datasetId: string,
  diskName: string,
): Promise<void> {
  await platform.files.delete(datasetId, USER_FILES_CATEGORY, diskName);
}

async function discardUnreferencedAsset(
  platform: BrowserPlatform,
  datasetId: string,
  diskName: string,
): Promise<void> {
  const referenced = await platform.db.get<{ id: number | string }>(SELECT_BY_DISK_NAME_SQL, [
    diskName,
  ]);
  if (referenced) return;
  await platform.files.delete(datasetId, USER_FILES_CATEGORY, diskName);
}

/**
 * Sequence: validate -> hash -> duplicate check -> files.put -> db.mutate(INSERT).
 * The two stores have no shared transaction, so a failed insert (or a raced duplicate) tries to
 * remove the bytes just written; leftover bytes are found by loadMaterials() and shown for cleanup.
 */
export async function uploadMaterialFile(
  platform: BrowserPlatform,
  input: MaterialUploadInput,
  now: () => Date = () => new Date(),
): Promise<MaterialUploadOutcome> {
  const sizeProblem = checkUploadSize(input.bytes.byteLength);
  if (sizeProblem) throw new MaterialFileError(sizeProblem, input.name);
  const datasetId = platform.datasets.activeId();
  const safeName = safeOriginalName(input.name);
  const mime = normalizeMaterialMime(input.mime);
  const sha256 = (await platform.files.sha256(input.bytes)).toLowerCase();
  const existing = await platform.db.get<UserFileRow>(SELECT_BY_SHA_SQL, [sha256]);
  if (existing) return { status: "duplicate", record: toRecord(existing) };

  const diskName = materialDiskName(sha256, safeName);
  let storedName = diskName;
  try {
    const stored = await platform.files.put(datasetId, USER_FILES_CATEGORY, diskName, input.bytes);
    storedName = stored.name || diskName;
    const createdAt = formatSqliteUtc(now());
    const inserted = await platform.db.mutate(async (tx) => {
      const raced = await tx.get<UserFileRow>(SELECT_BY_SHA_SQL, [sha256]);
      if (raced) {
        return { status: "duplicate" as const, record: toRecord(raced) };
      }
      const result = await tx.run(INSERT_SQL, [
        sha256,
        storedName,
        safeName,
        mime,
        input.bytes.byteLength,
        MATERIAL_SOURCE_TYPE,
        MATERIAL_SOURCE_REF,
        MATERIAL_SOURCES_JSON,
        createdAt,
      ]);
      const record: MaterialRecord = {
        id: Number(result.lastInsertRowid),
        sha256,
        diskName: storedName,
        originalName: safeName,
        mime,
        size: input.bytes.byteLength,
        sourceType: MATERIAL_SOURCE_TYPE,
        sourceRef: MATERIAL_SOURCE_REF,
        sourcesJson: MATERIAL_SOURCES_JSON,
        createdAt,
      };
      return { status: "uploaded" as const, record };
    });
    if (inserted.status === "duplicate") {
      // A concurrent upload inserted the same sha; drop only the extra bytes we wrote.
      await discardUnreferencedAsset(platform, datasetId, storedName).catch(() => undefined);
      return { status: "duplicate", record: inserted.record };
    }
    return { status: "uploaded", record: inserted.record };
  } catch (error) {
    await discardUnreferencedAsset(platform, datasetId, storedName).catch(() => undefined);
    if (error instanceof BrowserError) throw error;
    throw new BrowserError("storage.writeFailed", {
      detail: "user_file insert failed after asset write",
      cause: error,
    });
  }
}

/**
 * Record first, bytes second (lead-confirmed order): deleting the row is one real transaction,
 * and the page only removes bytes when no other user_file row still references the same disk_name.
 */
export async function deleteMaterialRecord(
  platform: BrowserPlatform,
  id: number,
): Promise<MaterialDeleteOutcome> {
  return platform.db.mutate(async (tx) => {
    const row = await tx.get<{ id: number | string; disk_name: string | null }>(
      SELECT_FOR_DELETE_SQL,
      [id],
    );
    if (!row) return { removed: false, diskName: "", referencesRemaining: 0 };
    const diskName = String(row.disk_name ?? "");
    await tx.run(DELETE_SQL, [id]);
    const remaining = await tx.get<{ count: number | string | null }>(COUNT_BY_DISK_NAME_SQL, [
      diskName,
    ]);
    return {
      removed: true,
      diskName,
      referencesRemaining: Number(remaining?.count ?? 0),
    };
  });
}
