// SPDX-License-Identifier: Apache-2.0
/** Pure helpers for the browser tracker: merge keys, UTC stamps, filters, summaries and links. */
import type { MessageKey } from "../../../i18n";
import { REMINDER_KINDS, type ReminderKind } from "../../../types/reminder";
import {
  ACTIVE_TRACK_STATUSES,
  TRACK_CHANNELS,
  TRACK_STATUSES,
  type TrackChannel,
  type TrackStatus,
} from "../../../types/tracker";

/** Mirrors application_track.link column width (see backend schemas/tracker.py). */
export const MAX_TRACK_LINK_CHARS = 2048;
const MAX_TRACK_KEY_CHARS = 128;
const SOON_WINDOW_MS = 24 * 60 * 60 * 1000;

export type ReminderDisplayState = "overdue" | "soon" | "upcoming" | "completed";
export type ReminderFilter = "all" | "active" | "completed";

export function isTrackStatus(value: string): value is TrackStatus {
  return (TRACK_STATUSES as readonly string[]).includes(value);
}

export function isTrackChannel(value: string): value is TrackChannel {
  return (TRACK_CHANNELS as readonly string[]).includes(value);
}

export function isReminderKind(value: string): value is ReminderKind {
  return (REMINDER_KINDS as readonly string[]).includes(value);
}

/**
 * Merge key for company + role, matching backend `models/tracker.py:normalize_key`.
 * Trim, map full-width ASCII to half width, drop all whitespace, fold case, cap at 128.
 */
export function normalizeTrackKey(value: string): string {
  const trimmed = (value ?? "").trim();
  let halfWidth = "";
  for (const ch of trimmed) {
    const code = ch.codePointAt(0) ?? 0;
    halfWidth += code >= 0xff01 && code <= 0xff5e ? String.fromCodePoint(code - 0xfee0) : ch;
  }
  const folded = halfWidth.replace(/\s+/gu, "").toLowerCase();
  return Array.from(folded).slice(0, MAX_TRACK_KEY_CHARS).join("");
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** SQLAlchemy-compatible naive UTC storage stamp: `YYYY-MM-DD HH:MM:SS`. */
export function formatUtcStamp(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())} ${pad2(
    date.getUTCHours(),
  )}:${pad2(date.getUTCMinutes())}:${pad2(date.getUTCSeconds())}`;
}

/** Local wall-clock input value for `<input type="datetime-local">`. */
export function formatLocalInputFromDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(
    date.getHours(),
  )}:${pad2(date.getMinutes())}`;
}

/** Local business date `YYYY-MM-DD` (status dates, overdue checks). */
export function todayLocalStamp(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

const ZONED_STAMP_RE =
  /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?(?:\.(\d{1,9}))?(Z|[+-]\d{2}:?\d{2})$/i;
const NAIVE_STAMP_RE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?(?:\.(\d{1,9}))?$/;

/** Parse a stored stamp as UTC. Naive stamps are UTC (desktop convention). */
export function parseUtcStamp(value: string): Date | null {
  const text = (value ?? "").trim();
  if (!text) return null;
  const zoned = ZONED_STAMP_RE.exec(text);
  let date: Date;
  if (zoned) {
    const zoneRaw = zoned[8];
    const zone =
      zoneRaw.toUpperCase() === "Z"
        ? "Z"
        : zoneRaw.includes(":")
          ? zoneRaw
          : `${zoneRaw.slice(0, 3)}:${zoneRaw.slice(3)}`;
    const fraction = zoned[7] ? `.${zoned[7].slice(0, 3).padEnd(3, "0")}` : "";
    date = new Date(
      `${zoned[1]}-${zoned[2]}-${zoned[3]}T${zoned[4]}:${zoned[5]}:${zoned[6] ?? "00"}${fraction}${zone}`,
    );
  } else {
    const naive = NAIVE_STAMP_RE.exec(text);
    if (!naive) return null;
    const [year, month, day, hour, minute, second] = [
      Number(naive[1]),
      Number(naive[2]),
      Number(naive[3]),
      Number(naive[4]),
      Number(naive[5]),
      Number(naive[6] ?? "0"),
    ];
    date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day ||
      date.getUTCHours() !== hour ||
      date.getUTCMinutes() !== minute ||
      date.getUTCSeconds() !== second
    ) {
      return null;
    }
  }
  return Number.isNaN(date.getTime()) ? null : date;
}

const LOCAL_INPUT_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

function localInputParts(value: string): number[] | null {
  const match = LOCAL_INPUT_RE.exec((value ?? "").trim());
  if (!match) return null;
  return [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    Number(match[6] ?? "0"),
  ];
}

/** True when the string is a real local date-time accepted by datetime-local. */
export function isLocalDateTimeInput(value: string): boolean {
  const parts = localInputParts(value);
  if (!parts) return false;
  const [year, month, day, hour, minute, second] = parts;
  const date = new Date(year, month - 1, day, hour, minute, second);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day &&
    date.getHours() === hour &&
    date.getMinutes() === minute &&
    date.getSeconds() === second
  );
}

/** Convert a local datetime-local value into the naive UTC storage stamp. */
export function localInputToUtcStamp(value: string): string | null {
  const parts = localInputParts(value);
  if (!parts || !isLocalDateTimeInput(value)) return null;
  const [year, month, day, hour, minute, second] = parts;
  return formatUtcStamp(new Date(year, month - 1, day, hour, minute, second));
}

/** Show a stored UTC stamp in the local datetime-local format (minute precision). */
export function utcStampToLocalInput(value: string): string {
  const date = parseUtcStamp(value);
  return date ? formatLocalInputFromDate(date) : "";
}

/**
 * Resolve the stamp to save for a reminder time input. If the user did not touch the
 * minute-precision field, keep the original stamp so imported seconds are not lost.
 */
export function resolveReminderStamp(
  localValue: string,
  initialLocalValue: string,
  initialStamp: string,
): string | null {
  if (!isLocalDateTimeInput(localValue)) return null;
  if (initialStamp && localValue === initialLocalValue && parseUtcStamp(initialStamp)) {
    return initialStamp;
  }
  return localInputToUtcStamp(localValue);
}

/** Localized display of a stored UTC stamp. */
export function formatUtcStampLocal(stamp: string, locale: string): string {
  const date = parseUtcStamp(stamp);
  if (!date) return "";
  try {
    return new Intl.DateTimeFormat(locale, {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

/** Validates the optional track link. Returns the i18n key of the problem, or null. */
export function trackLinkErrorKey(value: string | undefined): MessageKey | null {
  const cleaned = (value ?? "").trim();
  if (!cleaned) return null;
  if (cleaned.length > MAX_TRACK_LINK_CHARS) return "browserTracker.trackForm.linkTooLong";
  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    return "browserTracker.trackForm.linkInvalid";
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return "browserTracker.trackForm.linkProtocol";
  }
  if (!parsed.hostname) return "browserTracker.trackForm.linkInvalid";
  return null;
}

/** True only for a non-empty http/https URL with a host (safe for href). */
export function isSafeHttpUrl(value: string | undefined): boolean {
  return Boolean((value ?? "").trim()) && trackLinkErrorKey(value) === null;
}

export function isDateOverdue(dateText: string, now: Date = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText)) return false;
  return dateText < todayLocalStamp(now);
}

/** Derived reminder state: completed (archived) / overdue / due within 24h / upcoming. */
export function reminderDisplayState(
  status: string,
  remindAt: string,
  now: Date = new Date(),
): ReminderDisplayState {
  if (status === "archived") return "completed";
  const due = parseUtcStamp(remindAt);
  if (!due) return "upcoming";
  const diff = due.getTime() - now.getTime();
  if (diff < 0) return "overdue";
  if (diff <= SOON_WINDOW_MS) return "soon";
  return "upcoming";
}

export function parsePositiveIntParam(value: string | null | undefined): number | null {
  if (!value) return null;
  const text = value.trim();
  if (!/^[1-9]\d*$/.test(text)) return null;
  const parsed = Number(text);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export interface TrackFilterInput {
  query: string;
  status: TrackStatus | "all";
  jobId: number | null;
}

export interface TrackFilterable {
  id: number;
  company: string;
  title: string;
  status: string;
  stage_note: string;
  next_action: string;
  note: string;
  resume_title: string;
  applied_at: string;
  updated_at: string;
  job_id: number | null;
}

export function filterTracks<T extends TrackFilterable>(
  tracks: readonly T[],
  filters: TrackFilterInput,
): T[] {
  const needle = filters.query.trim().toLowerCase();
  return tracks.filter((track) => {
    if (filters.status !== "all" && track.status !== filters.status) return false;
    if (filters.jobId !== null && track.job_id !== filters.jobId) return false;
    if (!needle) return true;
    return [
      track.company,
      track.title,
      track.stage_note,
      track.next_action,
      track.note,
      track.resume_title,
    ].some((value) => (value ?? "").toLowerCase().includes(needle));
  });
}

export function sortTracksByUpdatedDesc<T extends { id: number; updated_at: string }>(
  tracks: readonly T[],
): T[] {
  return [...tracks].sort((left, right) => {
    const leftTime = parseUtcStamp(left.updated_at)?.getTime() ?? 0;
    const rightTime = parseUtcStamp(right.updated_at)?.getTime() ?? 0;
    if (leftTime !== rightTime) return rightTime - leftTime;
    return right.id - left.id;
  });
}

export function sortRemindersByDueAsc<T extends { id: number; remind_at: string }>(
  reminders: readonly T[],
): T[] {
  return [...reminders].sort((left, right) => {
    const leftTime = parseUtcStamp(left.remind_at)?.getTime() ?? Number.MAX_SAFE_INTEGER;
    const rightTime = parseUtcStamp(right.remind_at)?.getTime() ?? Number.MAX_SAFE_INTEGER;
    if (leftTime !== rightTime) return leftTime - rightTime;
    return left.id - right.id;
  });
}

export interface TrackSummary {
  total: number;
  active: number;
  offer: number;
  closed: number;
  month: number;
}

export function summarizeTracks(
  tracks: readonly { status: string; applied_at: string }[],
  now: Date = new Date(),
): TrackSummary {
  const month = todayLocalStamp(now).slice(0, 7);
  const summary: TrackSummary = { total: tracks.length, active: 0, offer: 0, closed: 0, month: 0 };
  for (const track of tracks) {
    if ((ACTIVE_TRACK_STATUSES as readonly string[]).includes(track.status)) summary.active += 1;
    if (track.status === "offer") summary.offer += 1;
    if (track.status === "rejected") summary.closed += 1;
    if (/^\d{4}-\d{2}/.test(track.applied_at) && track.applied_at.slice(0, 7) === month) {
      summary.month += 1;
    }
  }
  return summary;
}

export interface ReminderSummary {
  total: number;
  open: number;
  overdue: number;
  soon: number;
  completed: number;
}

export function summarizeReminders(
  reminders: readonly { status: string; remind_at: string }[],
  now: Date = new Date(),
): ReminderSummary {
  const summary: ReminderSummary = {
    total: reminders.length,
    open: 0,
    overdue: 0,
    soon: 0,
    completed: 0,
  };
  for (const reminder of reminders) {
    const state = reminderDisplayState(reminder.status, reminder.remind_at, now);
    if (state === "completed") {
      summary.completed += 1;
      continue;
    }
    summary.open += 1;
    if (state === "overdue") summary.overdue += 1;
    else if (state === "soon") summary.soon += 1;
  }
  return summary;
}
