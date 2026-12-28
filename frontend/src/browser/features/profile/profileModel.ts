// SPDX-License-Identifier: Apache-2.0
/** Pure helpers for profile drafts: dirty tracking, completeness and SQLite-UTC timestamps. */
import {
  PROFILE_SECTION_BY_KEY,
  PROFILE_SECTIONS,
  type ProfileSectionContract,
} from "../../core/contract";
import { emptyValuesForSection } from "../../domain/profileEntries";
import type { ProfileEntryRecord } from "./repository";

export interface EntryDraft {
  /** Stable client key; survives the insert because the draft is updated in place after saving. */
  key: string;
  /** Null until the draft is persisted; the domain uses the 24-char hex entry_id everywhere else. */
  entryId: string | null;
  sortOrder: number;
  values: Record<string, string>;
  /** Last persisted values; null for a draft that has never been saved. */
  baseline: Record<string, string> | null;
  /** Desktop SQLite UTC timestamp (YYYY-MM-DD HH:MM:SS) of the last save, if any. */
  updatedAt: string | null;
}

export interface SectionFailure {
  kind: "save" | "delete";
  /** The entry a failed delete was targeting, when applicable. */
  entryId?: string;
  error: unknown;
}

export const SECTION_HASH_PREFIX = "#profile-section-";

export function isNonEmptyValue(value: string | null | undefined): boolean {
  return (value ?? "").trim().length > 0;
}

export function sameValues(
  left: Record<string, string> | null | undefined,
  right: Record<string, string> | null | undefined,
): boolean {
  const leftValues = left ?? {};
  const rightValues = right ?? {};
  const keys = new Set([...Object.keys(leftValues), ...Object.keys(rightValues)]);
  for (const key of keys) {
    if ((leftValues[key] ?? "") !== (rightValues[key] ?? "")) return false;
  }
  return true;
}

/**
 * A persisted entry is dirty when its built-in fields changed (clearing a field counts).
 * A brand-new draft only counts once it has content, so empty basic_info/summary drafts
 * created on an empty database do not look like unsaved edits; saving with content inserts them.
 */
export function isDraftDirty(draft: EntryDraft): boolean {
  if (draft.entryId !== null) return !sameValues(draft.values, draft.baseline);
  return Object.values(draft.values).some(isNonEmptyValue);
}

export function newDraft(sectionKey: string, key: string): EntryDraft {
  return {
    key,
    entryId: null,
    sortOrder: 0,
    values: emptyValuesForSection(sectionKey),
    baseline: null,
    updatedAt: null,
  };
}

export function draftFromRecord(record: ProfileEntryRecord): EntryDraft {
  // Missing built-in keys stay editable as ""; extra imported keys ride along untouched and
  // are re-merged by the repository, so custom fields in built-in sections are never dropped.
  const values = { ...emptyValuesForSection(record.sectionKey), ...record.values };
  return {
    key: `entry-${record.entryId}`,
    entryId: record.entryId,
    sortOrder: record.sortOrder,
    values,
    baseline: { ...values },
    updatedAt: record.updatedAt,
  };
}

export function buildSectionDrafts(
  records: ProfileEntryRecord[],
  nextDraftKey: () => string,
): Record<string, EntryDraft[]> {
  const grouped: Record<string, ProfileEntryRecord[]> = {};
  for (const record of records) {
    if (!PROFILE_SECTION_BY_KEY.has(record.sectionKey)) continue;
    (grouped[record.sectionKey] ??= []).push(record);
  }
  const drafts: Record<string, EntryDraft[]> = {};
  for (const section of PROFILE_SECTIONS) {
    const sectionRecords = (grouped[section.key] ?? [])
      .slice()
      .sort((left, right) => left.sortOrder - right.sortOrder || left.id - right.id);
    if (sectionRecords.length > 0) drafts[section.key] = sectionRecords.map(draftFromRecord);
    else if (section.form === "singleton")
      drafts[section.key] = [newDraft(section.key, nextDraftKey())];
    else drafts[section.key] = [];
  }
  return drafts;
}

export function countFilledFields(section: ProfileSectionContract, drafts: EntryDraft[]): number {
  let count = 0;
  for (const draft of drafts) {
    for (const field of section.fields) {
      if (isNonEmptyValue(draft.values[field.fieldId])) count += 1;
    }
  }
  return count;
}

export function totalFilledFields(draftsBySection: Record<string, EntryDraft[]>): number {
  return PROFILE_SECTIONS.reduce(
    (sum, section) => sum + countFilledFields(section, draftsBySection[section.key] ?? []),
    0,
  );
}

export function countDirtyDrafts(draftsBySection: Record<string, EntryDraft[]>): number {
  let count = 0;
  for (const drafts of Object.values(draftsBySection)) {
    count += drafts.filter(isDraftDirty).length;
  }
  return count;
}

export function latestUpdatedAt(drafts: EntryDraft[]): string | null {
  let latest: string | null = null;
  for (const draft of drafts) {
    if (draft.updatedAt && (latest === null || draft.updatedAt > latest)) latest = draft.updatedAt;
  }
  return latest;
}

/** Desktop timestamps are naive UTC strings from SQLAlchemy; append Z before parsing so they are not read as local time. */
export function parseDesktopUtcTimestamp(value: string | null | undefined): Date | null {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return null;
  // SQLAlchemy DateTime may include microseconds (imported desktop rows), while browser writes omit them.
  const sqlitePattern = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/;
  const iso = sqlitePattern.test(trimmed) ? `${trimmed.replace(" ", "T")}Z` : trimmed;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatLocalTimestamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function sectionFromHash(hash: string): string | null {
  if (!hash.startsWith(SECTION_HASH_PREFIX)) return null;
  let key: string;
  try {
    key = decodeURIComponent(hash.slice(SECTION_HASH_PREFIX.length));
  } catch {
    return null;
  }
  return PROFILE_SECTION_BY_KEY.has(key) ? key : null;
}

export interface ProfileDeepLink {
  sectionKey: string | null;
  entryId: string | null;
}

/**
 * Search results link to `/profile?section=<sectionKey>&entry=<entry_id>`; navigation uses
 * `#profile-section-<sectionKey>`. A valid query section wins, otherwise the hash is used;
 * an unknown/custom section yields null so the page simply lands at the top.
 */
export function profileDeepLink(search: string, hash: string): ProfileDeepLink {
  const params = new URLSearchParams(search.startsWith("?") ? search : `?${search}`);
  const rawSection = (params.get("section") ?? "").trim();
  const rawEntry = (params.get("entry") ?? "").trim();
  return {
    sectionKey: PROFILE_SECTION_BY_KEY.has(rawSection) ? rawSection : sectionFromHash(hash),
    entryId: rawEntry || null,
  };
}

export function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  const next = { ...record };
  delete next[key];
  return next;
}
