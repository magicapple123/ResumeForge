// SPDX-License-Identifier: Apache-2.0
/** Desktop-parity user_file naming plus upload checks. Pure so both the page and tests can use it. */

export const MAX_MATERIAL_UPLOAD_BYTES = 25 * 1024 * 1024;
export const USER_FILES_CATEGORY = "user_files";
export const MATERIAL_SOURCE_TYPE = "material";
export const MATERIAL_SOURCE_REF = "material:attachment";
export const MATERIAL_SOURCES_JSON = JSON.stringify([
  { source_type: MATERIAL_SOURCE_TYPE, source_ref: MATERIAL_SOURCE_REF },
]);

const MAX_NAME_CHARS = 120;
const MAX_STEM_CHARS = 100;
const MAX_DISK_CHARS = 160;
// Browser assets reject names above 255 UTF-8 bytes; keep the desktop shape and stay uploadable.
const MAX_DISK_BYTES = 255;
// Mirrors desktop services/user_files.py::_UNSAFE_NAME_CHARS (keep CJK, letters, digits, . _ -).
const UNSAFE_NAME_CHARS = /[^\w.\-\u4e00-\u9fff]+/g;

/** Basename-only, unsafe characters become "_", leading/trailing ._ removed, at most 120 chars. */
export function safeOriginalName(name: string): string {
  const base = (name || "").trim().split(/[/\\]/).pop() ?? "";
  const cleaned = base.replace(UNSAFE_NAME_CHARS, "_").replace(/^[._]+|[._]+$/g, "");
  return (cleaned || "file").slice(0, MAX_NAME_CHARS);
}

function utf8Length(value: string): number {
  return new TextEncoder().encode(value).length;
}

function truncateUtf8(value: string, maxBytes: number): string {
  if (maxBytes <= 0) return "";
  let used = 0;
  let kept = "";
  for (const char of value) {
    const size = utf8Length(char);
    if (used + size > maxBytes) break;
    kept += char;
    used += size;
  }
  return kept;
}

/**
 * Desktop shape: `<sha256[:16]>-<safe stem[:100]><extension>`, max 160 chars.
 * Desktop additionally slices to 160; browser assets also cap the UTF-8 byte length at 255 so
 * long CJK names still pass the asset-name guard while normal names stay byte-identical.
 */
export function materialDiskName(sha256: string, originalName: string): string {
  const safe = safeOriginalName(originalName);
  const prefix = `${(sha256 || "").toLowerCase().slice(0, 16)}-`;
  const dot = safe.lastIndexOf(".");
  let stem = dot > 0 ? safe.slice(0, dot) : safe;
  let extension = dot > 0 ? safe.slice(dot) : "";
  stem = stem.slice(0, MAX_STEM_CHARS);
  let composed = `${prefix}${stem}${extension}`;
  if (utf8Length(composed) > MAX_DISK_BYTES) {
    const extensionBudget = Math.max(0, MAX_DISK_BYTES - utf8Length(prefix) - 1);
    extension = truncateUtf8(extension, extensionBudget);
    if (extension === ".") extension = "";
    const stemBudget = Math.max(0, MAX_DISK_BYTES - utf8Length(prefix) - utf8Length(extension));
    stem = truncateUtf8(stem, Math.min(utf8Length(stem), stemBudget));
    composed = `${prefix}${stem}${extension}`;
    if (utf8Length(composed) > MAX_DISK_BYTES) composed = truncateUtf8(composed, MAX_DISK_BYTES);
    composed = composed.replace(/[ .]+$/u, "");
  }
  const limited = composed.slice(0, MAX_DISK_CHARS).replace(/[ .]+$/u, "");
  return limited.length > prefix.length ? limited : `${prefix}file`;
}

export function normalizeMaterialMime(mime: string): string {
  return (mime || "").trim().slice(0, 120).trim() || "application/octet-stream";
}

export type UploadSizeProblem = "empty" | "tooLarge";

/** Non-empty and at most 25 MB; pages check the File size before reading bytes. */
export function checkUploadSize(size: number): UploadSizeProblem | null {
  if (!Number.isFinite(size) || size <= 0) return "empty";
  if (size > MAX_MATERIAL_UPLOAD_BYTES) return "tooLarge";
  return null;
}
