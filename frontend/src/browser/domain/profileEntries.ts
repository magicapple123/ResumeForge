// SPDX-License-Identifier: Apache-2.0
/** Helpers for desktop-compatible profile_entry rows and privacy-safe AI context. */
import type { BrowserDatabasePort } from "../platform/contracts";
import {
  PROFILE_SECTIONS,
  PROFILE_SECTION_BY_KEY,
  type ProfileSectionContract,
} from "../core/contract";

/** Field ids hidden via desktop's profile_field_preference table. */
export async function loadHiddenProfileFieldIds(db: BrowserDatabasePort): Promise<Set<string>> {
  try {
    const rows = await db.all<{ field_id: string }>(
      "SELECT field_id FROM profile_field_preference WHERE hidden = 1",
    );
    return new Set(rows.map((row) => row.field_id));
  } catch {
    // Older or partial databases may not have the preference table yet.
    return new Set();
  }
}

export interface ProfileEntryRow {
  id: number;
  entry_id: string;
  section_key: string;
  sort_order: number;
  values: string | Record<string, string>;
  revision?: number;
  deleted_at?: string | null;
}

export interface ProfileEntryView {
  id: number;
  entryId: string;
  sectionKey: string;
  sortOrder: number;
  values: Record<string, string>;
  revision: number;
}

export function parseValues(
  raw: string | Record<string, string> | null | undefined,
): Record<string, string> {
  if (!raw) return {};
  if (typeof raw === "object") {
    return Object.fromEntries(
      Object.entries(raw).map(([key, value]) => [key, String(value ?? "")]),
    );
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return Object.fromEntries(
        Object.entries(parsed as Record<string, unknown>).map(([key, value]) => [
          key,
          String(value ?? ""),
        ]),
      );
    }
  } catch {
    // Invalid legacy JSON is treated as empty; raw DB value remains untouched.
  }
  return {};
}

export function toEntryView(row: ProfileEntryRow): ProfileEntryView {
  return {
    id: row.id,
    entryId: row.entry_id,
    sectionKey: row.section_key,
    sortOrder: Number(row.sort_order ?? 0),
    values: parseValues(row.values),
    revision: Number(row.revision ?? 1),
  };
}

export function sortEntries(rows: ProfileEntryRow[]): ProfileEntryView[] {
  return rows
    .filter((row) => !row.deleted_at)
    .map(toEntryView)
    .sort(
      (left, right) =>
        left.sectionKey.localeCompare(right.sectionKey) ||
        left.sortOrder - right.sortOrder ||
        left.id - right.id,
    );
}

export function entriesBySection(rows: ProfileEntryRow[]): Record<string, ProfileEntryView[]> {
  const grouped: Record<string, ProfileEntryView[]> = {};
  for (const entry of sortEntries(rows)) {
    (grouped[entry.sectionKey] ??= []).push(entry);
  }
  return grouped;
}

export function sectionOf(key: string): ProfileSectionContract | undefined {
  return PROFILE_SECTION_BY_KEY.get(key);
}

export function fieldLabel(sectionKey: string, fieldId: string): string {
  const field = sectionOf(sectionKey)?.fields.find((item) => item.fieldId === fieldId);
  return field?.label ?? fieldId.split(".").slice(1).join(".");
}

export const BASIC_INFO_PRIVATE_KEYS = new Set([
  "name",
  "gender",
  "birth_month",
  "phone",
  "email",
  "city",
  "target_city",
  "homepage",
  "github",
  "photo",
  "portfolio_url",
  "political_status",
  "driver_license",
]);

/**
 * Only non-identifying, non-hidden profile fields are rendered for model prompts.
 * `hiddenFieldIds` carries `profile_field_preference.hidden = 1` field ids.
 */
export function buildProfileAiText(
  rows: ProfileEntryRow[],
  hiddenFieldIds: ReadonlySet<string> = new Set(),
): string {
  const grouped = entriesBySection(rows);
  const blocks: string[] = [];
  for (const section of PROFILE_SECTIONS) {
    const entries = grouped[section.key] ?? [];
    if (!entries.length) continue;
    const lines: string[] = [];
    for (const entry of entries) {
      const values: string[] = [];
      for (const field of section.fields) {
        if (hiddenFieldIds.has(field.fieldId) || hiddenFieldIds.has(`${section.key}.${field.key}`))
          continue;
        if (field.private || field.fieldType === "photo") continue;
        if (section.key === "basic_info" && BASIC_INFO_PRIVATE_KEYS.has(field.key)) continue;
        const value = (entry.values[field.fieldId] ?? "").trim();
        if (!value) continue;
        if (field.key === "content" && section.key === "summary") values.push(value);
        else values.push(`${field.label}: ${value.replace(/\n+/g, " / ")}`);
      }
      if (values.length) lines.push(`- ${values.join("; ")}`);
    }
    if (lines.length) blocks.push(`## ${section.name}\n${lines.join("\n")}`);
  }
  return blocks.join("\n\n");
}

export function emptyValuesForSection(sectionKey: string): Record<string, string> {
  const section = sectionOf(sectionKey);
  if (!section) return {};
  return Object.fromEntries(section.fields.map((field) => [field.fieldId, ""]));
}
