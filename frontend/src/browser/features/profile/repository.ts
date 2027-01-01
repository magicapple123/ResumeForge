// SPDX-License-Identifier: Apache-2.0
/** Profile-entry persistence for the 13 built-in sections; writes desktop-compatible profile_entry rows. */
import type { BrowserDatabasePort, DbSession } from "../../platform/contracts";
import { PROFILE_SECTION_BY_KEY, type ProfileSectionContract } from "../../core/contract";
import { parseValues, type ProfileEntryView } from "../../domain/profileEntries";

/** Row view plus the desktop UTC updated_at used for the "last saved" hint. */
export interface ProfileEntryRecord extends ProfileEntryView {
  updatedAt: string | null;
}

export interface ProfileEntryDraftInput {
  /** Existing entry_id for UPDATE; null/omitted inserts (singleton sections upsert by row). */
  entryId?: string | null;
  values: Record<string, string>;
}

interface RawProfileEntryRow {
  id: number;
  entry_id: string;
  section_key: string;
  sort_order: number | null;
  values: string | Record<string, string> | null;
  revision: number | null;
  updated_at: string | null;
}

interface StoredEntryRow {
  id: number;
  entry_id: string;
  sort_order: number | null;
  values: string | Record<string, string> | null;
  revision: number | null;
}

/** SQLAlchemy's naive UTC DateTime text format: YYYY-MM-DD HH:MM:SS (no T, no Z). */
export function utcTimestamp(date: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  const day = `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  const time = `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
  return `${day} ${time}`;
}

/** 24 lowercase hex chars from uuid4().hex[:24], matching desktop entry_id values. */
export function createEntryId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi?.randomUUID) return cryptoApi.randomUUID().replace(/-/g, "").slice(0, 24);
  const bytes = new Uint8Array(12);
  if (cryptoApi?.getRandomValues) cryptoApi.getRandomValues(bytes);
  else
    for (let index = 0; index < bytes.length; index += 1)
      bytes[index] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

/** Only built-in field ids are editable in the browser; imported extra keys stay out of inserts/updates. */
export function pickSectionValues(
  section: ProfileSectionContract,
  values: Record<string, string>,
): Record<string, string> {
  const allowed = new Set(section.fields.map((field) => field.fieldId));
  const picked: Record<string, string> = {};
  for (const [fieldId, value] of Object.entries(values)) {
    if (allowed.has(fieldId)) picked[fieldId] = value ?? "";
  }
  return picked;
}

export async function listProfileEntries(db: BrowserDatabasePort): Promise<ProfileEntryRecord[]> {
  const rows = await db.all<RawProfileEntryRow>(
    'SELECT id, entry_id, section_key, sort_order, "values", revision, updated_at FROM profile_entry ' +
      "WHERE deleted_at IS NULL ORDER BY section_key ASC, sort_order ASC, id ASC",
  );
  return rows
    .map((row) => ({
      id: Number(row.id),
      entryId: String(row.entry_id),
      sectionKey: String(row.section_key),
      sortOrder: Number(row.sort_order ?? 0),
      values: parseValues(row.values ?? ""),
      revision: Number(row.revision ?? 1),
      updatedAt: typeof row.updated_at === "string" ? row.updated_at : null,
    }))
    .sort(
      (left, right) =>
        left.sectionKey.localeCompare(right.sectionKey) ||
        left.sortOrder - right.sortOrder ||
        left.id - right.id,
    );
}

async function saveEntry(
  tx: DbSession,
  section: ProfileSectionContract,
  input: ProfileEntryDraftInput,
): Promise<ProfileEntryRecord> {
  const timestamp = utcTimestamp();
  const submitted = pickSectionValues(section, input.values);
  const requestedId = (input.entryId ?? "").trim();

  let row: StoredEntryRow | undefined;
  if (requestedId) {
    row = await tx.get<StoredEntryRow>(
      'SELECT id, entry_id, sort_order, "values", revision FROM profile_entry ' +
        "WHERE entry_id = ? AND section_key = ? AND deleted_at IS NULL",
      [requestedId, section.key],
    );
    if (!row) throw new Error("profile_entry_not_found");
  } else if (section.form === "singleton") {
    row = await tx.get<StoredEntryRow>(
      'SELECT id, entry_id, sort_order, "values", revision FROM profile_entry ' +
        "WHERE section_key = ? AND deleted_at IS NULL ORDER BY sort_order ASC, id ASC LIMIT 1",
      [section.key],
    );
  }

  if (row) {
    // Merge instead of replacing so custom fields stored in this entry's JSON survive browser edits.
    const merged = { ...parseValues(row.values ?? ""), ...submitted };
    const nextRevision = Number(row.revision ?? 1) + 1;
    const result = await tx.run(
      'UPDATE profile_entry SET "values" = ?, revision = revision + 1, updated_at = ? ' +
        "WHERE id = ? AND deleted_at IS NULL",
      [JSON.stringify(merged), timestamp, Number(row.id)],
    );
    if (result.changes !== 1) throw new Error("profile_entry_update_conflict");
    return {
      id: Number(row.id),
      entryId: String(row.entry_id),
      sectionKey: section.key,
      sortOrder: Number(row.sort_order ?? 0),
      values: merged,
      revision: nextRevision,
      updatedAt: timestamp,
    };
  }

  let sortOrder = 0;
  if (section.form !== "singleton") {
    const maxRow = await tx.get<{ max_order: number | null }>(
      "SELECT MAX(sort_order) AS max_order FROM profile_entry WHERE section_key = ? AND deleted_at IS NULL",
      [section.key],
    );
    sortOrder =
      maxRow?.max_order === null || maxRow?.max_order === undefined
        ? 0
        : Number(maxRow.max_order) + 1;
  }
  const entryId = createEntryId();
  const values = submitted;
  const result = await tx.run(
    "INSERT INTO profile_entry " +
      '(entry_id, section_key, sort_order, "values", field_snapshot, revision, values_schema, deleted_at, created_at, updated_at) ' +
      "VALUES (?, ?, ?, ?, '[]', 1, 1, NULL, ?, ?)",
    [entryId, section.key, sortOrder, JSON.stringify(values), timestamp, timestamp],
  );
  if (result.changes !== 1) throw new Error("profile_entry_insert_failed");
  return {
    id: Number(result.lastInsertRowid),
    entryId,
    sectionKey: section.key,
    sortOrder,
    values,
    revision: 1,
    updatedAt: timestamp,
  };
}

/** Saves changed entries of one section in a single mutate/transaction; any failure rolls the whole section back. */
export async function saveProfileEntries(
  db: BrowserDatabasePort,
  sectionKey: string,
  entries: ProfileEntryDraftInput[],
): Promise<ProfileEntryRecord[]> {
  const section = PROFILE_SECTION_BY_KEY.get(sectionKey);
  if (!section) throw new Error("profile_section_unknown");
  if (entries.length === 0) return [];
  return db.mutate(async (tx) => {
    const saved: ProfileEntryRecord[] = [];
    for (const entry of entries) saved.push(await saveEntry(tx, section, entry));
    return saved;
  });
}

/**
 * Hide or restore one field (desktop `profile_field_preference`). The value stays in
 * profile_entry; hidden fields are only excluded from read-only views, fill and AI context.
 */
export async function setProfileFieldHidden(
  db: BrowserDatabasePort,
  sectionKey: string,
  fieldId: string,
  hidden: boolean,
): Promise<void> {
  const section = PROFILE_SECTION_BY_KEY.get(sectionKey);
  if (!section) throw new Error("profile_section_unknown");
  if (!section.fields.some((field) => field.fieldId === fieldId))
    throw new Error("profile_field_unknown");
  const timestamp = utcTimestamp();
  await db.mutate(async (tx) => {
    await tx.run(
      "INSERT INTO profile_field_preference " +
        "(section_key, field_id, hidden, collapsed_override, revision, created_at, updated_at) " +
        "VALUES (?, ?, ?, NULL, 1, ?, ?) " +
        "ON CONFLICT(section_key, field_id) DO UPDATE SET " +
        "hidden = excluded.hidden, revision = profile_field_preference.revision + 1, " +
        "updated_at = excluded.updated_at",
      [sectionKey, fieldId, hidden ? 1 : 0, timestamp, timestamp],
    );
  });
}

/**
 * Persist a new entry order for a multi-entry section. `entryIds` must list exactly the
 * section's active entries. Two passes (negative staging values, then 0..n-1) keep the
 * active `(section_key, sort_order)` unique index satisfied on every statement.
 */
export async function reorderProfileEntries(
  db: BrowserDatabasePort,
  sectionKey: string,
  entryIds: readonly string[],
): Promise<void> {
  const section = PROFILE_SECTION_BY_KEY.get(sectionKey);
  if (!section) throw new Error("profile_section_unknown");
  if (section.form !== "multi") throw new Error("profile_reorder_singleton");
  if (new Set(entryIds).size !== entryIds.length) throw new Error("profile_reorder_duplicate");
  const timestamp = utcTimestamp();
  await db.mutate(async (tx) => {
    const rows = await tx.all<{ entry_id: string }>(
      "SELECT entry_id FROM profile_entry WHERE section_key = ? AND deleted_at IS NULL ORDER BY sort_order ASC, id ASC",
      [sectionKey],
    );
    const current = rows.map((row) => String(row.entry_id));
    const wanted = new Set(entryIds);
    if (current.length !== entryIds.length || current.some((id) => !wanted.has(id)))
      throw new Error("profile_reorder_mismatch");
    const stage = current.length + 1;
    for (let index = 0; index < entryIds.length; index += 1) {
      const result = await tx.run(
        "UPDATE profile_entry SET sort_order = ? WHERE section_key = ? AND entry_id = ? AND deleted_at IS NULL",
        [-stage - index, sectionKey, entryIds[index]],
      );
      if (result.changes !== 1) throw new Error("profile_reorder_failed");
    }
    for (let index = 0; index < entryIds.length; index += 1) {
      const result = await tx.run(
        "UPDATE profile_entry SET sort_order = ?, updated_at = ? WHERE section_key = ? AND entry_id = ? AND deleted_at IS NULL",
        [index, timestamp, sectionKey, entryIds[index]],
      );
      if (result.changes !== 1) throw new Error("profile_reorder_failed");
    }
  });
}

/** Hard-deletes one active built-in entry (browser edition has no trash view for profile rows). */
export async function deleteProfileEntry(
  db: BrowserDatabasePort,
  sectionKey: string,
  entryId: string,
): Promise<void> {
  const id = (entryId ?? "").trim();
  if (!id) throw new Error("profile_entry_id_required");
  await db.mutate(async (tx) => {
    const result = await tx.run(
      "DELETE FROM profile_entry WHERE entry_id = ? AND section_key = ? AND deleted_at IS NULL",
      [id, sectionKey],
    );
    if (result.changes !== 1) throw new Error("profile_entry_not_found");
  });
}
