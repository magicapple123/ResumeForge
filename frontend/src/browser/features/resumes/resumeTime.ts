// SPDX-License-Identifier: Apache-2.0
/** SQLAlchemy-compatible UTC timestamps and local display formatting. */

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/** Current UTC time as `YYYY-MM-DD HH:MM:SS` (SQLAlchemy SQLite DATETIME format, no T/Z). */
export function sqlUtcNow(now: Date = new Date()): string {
  return now.toISOString().slice(0, 19).replace("T", " ");
}

/** Parse a stored SQL UTC timestamp; values with an explicit offset are parsed as-is. */
export function parseSqlUtc(raw: string | null | undefined): Date | null {
  if (!raw) return null;
  const text = raw.trim();
  if (!text) return null;
  let iso = text;
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(text)) {
    iso = `${text.replace(" ", "T")}Z`;
  }
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Local `YYYY-MM-DD HH:mm` for a stored UTC timestamp; unparseable input falls back to raw text. */
export function formatResumeTime(raw: string | null | undefined): string {
  const date = parseSqlUtc(raw);
  if (!date) return (raw ?? "").trim();
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
