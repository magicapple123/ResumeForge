// SPDX-License-Identifier: Apache-2.0
/** Display helpers for user_file rows and desktop-compatible UTC timestamps. */
import type { MessageKey } from "../../../i18n";

export const SHORT_SHA_LENGTH = 12;

export function shortSha(sha256: string): string {
  return (sha256 || "").slice(0, SHORT_SHA_LENGTH);
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** Write timestamps the way SQLAlchemy stores SQLite DateTime: naive UTC, space separator. */
export function formatSqliteUtc(date: Date): string {
  return [
    `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`,
    `${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}:${pad2(date.getUTCSeconds())}`,
  ].join(" ");
}

const SQLITE_UTC = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/;
const ISO_WITHOUT_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/;

/** Parse desktop/browser stored timestamps as UTC; tolerate ISO values that already carry a zone. */
export function parseStoredUtc(value: string | null | undefined): Date | null {
  const raw = (value ?? "").trim();
  if (!raw) return null;
  let iso = raw;
  if (SQLITE_UTC.test(raw)) iso = `${raw.replace(" ", "T")}Z`;
  else if (ISO_WITHOUT_ZONE.test(raw)) iso = `${raw}Z`;
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatStoredDate(value: string | null | undefined, locale: string): string {
  const parsed = parseStoredUtc(value);
  if (!parsed) return (value ?? "").trim() || "—";
  return new Intl.DateTimeFormat(locale === "en-US" ? "en-US" : "zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(parsed);
}

/** Known user_file.source_type values (mirrors backend USER_FILE_SOURCE_TYPES). */
export const SOURCE_LABEL_KEYS: Record<string, MessageKey> = {
  material: "browserMaterials.source.material",
  photo: "browserMaterials.source.photo",
  job_note: "browserMaterials.source.jobNote",
  candidate_image: "browserMaterials.source.candidateImage",
  chat_attachment: "browserMaterials.source.chatAttachment",
  external_resume: "browserMaterials.source.externalResume",
  apply_greeting_image: "browserMaterials.source.greetingImage",
  assistant_doc: "browserMaterials.source.assistantDoc",
};
