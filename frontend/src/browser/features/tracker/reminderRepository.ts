// SPDX-License-Identifier: Apache-2.0
/** SQL access for reminder + reminder_occurrence. Timestamps are naive UTC stamps. */
import type { BrowserDatabasePort } from "../../platform/contracts";
import type { ReminderKind } from "../../../types/reminder";
import { formatUtcStamp, parseUtcStamp } from "./trackerUtils";

export type ReminderDatabase = Pick<BrowserDatabasePort, "all" | "get" | "run" | "mutate">;

export interface ReminderRow {
  id: number;
  title: string;
  remind_at: string;
  kind: string;
  status: string;
  track_id: number | null;
  job_id: number | null;
  resume_id: number | null;
  note: string;
  recurrence: string;
  recurrence_until: string | null;
  last_notified_at: string | null;
  external_resume_id: number | null;
  source_mail_message_id: number | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  /** Latest relevant occurrence: pending wins while active, otherwise the newest done/skipped. */
  occurrence_status: string | null;
}

export interface ReminderInput {
  title: string;
  remind_at: string;
  kind: ReminderKind;
  note: string;
  track_id: number | null;
  job_id: number | null;
  resume_id: number | null;
}

export class ReminderInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReminderInputError";
  }
}

export class ReminderNotFoundError extends Error {
  constructor(reminderId: number) {
    super(`reminder not found: ${reminderId}`);
    this.name = "ReminderNotFoundError";
  }
}

const REMINDER_COLUMNS =
  "r.id, r.title, r.remind_at, r.kind, r.status, r.track_id, r.job_id, r.resume_id, r.note, r.recurrence, r.recurrence_until, r.last_notified_at, r.external_resume_id, r.source_mail_message_id, r.created_at, r.updated_at, r.deleted_at, (SELECT o.status FROM reminder_occurrence o WHERE o.reminder_id = r.id ORDER BY CASE o.status WHEN 'pending' THEN 0 WHEN 'done' THEN 1 ELSE 2 END, o.due_at DESC, o.id DESC LIMIT 1) AS occurrence_status";

function cleanReminderInput(input: ReminderInput): ReminderInput {
  return {
    ...input,
    title: (input.title ?? "").trim(),
    note: (input.note ?? "").trim(),
    track_id: input.track_id ?? null,
    job_id: input.job_id ?? null,
    resume_id: input.resume_id ?? null,
  };
}

function assertReminderInput(input: ReminderInput): void {
  if (!input.title) throw new ReminderInputError("reminder title is required");
  if (!parseUtcStamp(input.remind_at)) throw new ReminderInputError("reminder time is invalid");
}

export async function listReminders(db: ReminderDatabase): Promise<ReminderRow[]> {
  return db.all<ReminderRow>(
    `SELECT ${REMINDER_COLUMNS} FROM reminder r WHERE r.deleted_at IS NULL ORDER BY r.remind_at ASC, r.id ASC`,
  );
}

export async function listRemindersForTrack(
  db: ReminderDatabase,
  trackId: number,
): Promise<ReminderRow[]> {
  return db.all<ReminderRow>(
    `SELECT ${REMINDER_COLUMNS} FROM reminder r WHERE r.deleted_at IS NULL AND r.track_id = ? ORDER BY r.remind_at ASC, r.id ASC`,
    [trackId],
  );
}

export async function createReminder(
  db: ReminderDatabase,
  rawInput: ReminderInput,
  now: Date = new Date(),
): Promise<number> {
  const input = cleanReminderInput(rawInput);
  assertReminderInput(input);
  const stamp = formatUtcStamp(now);
  return db.mutate(async (tx) => {
    const inserted = await tx.run(
      "INSERT INTO reminder (title, remind_at, kind, status, track_id, job_id, resume_id, note, created_at, updated_at, deleted_at, last_notified_at, recurrence, recurrence_until, external_resume_id, source_mail_message_id) VALUES (?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, NULL, NULL, 'none', NULL, NULL, NULL)",
      [
        input.title,
        input.remind_at,
        input.kind,
        input.track_id,
        input.job_id,
        input.resume_id,
        input.note,
        stamp,
        stamp,
      ],
    );
    const reminderId = inserted.lastInsertRowid;
    await tx.run(
      "INSERT INTO reminder_occurrence (reminder_id, due_at, status, notified_at, snoozed_from, created_at, updated_at) VALUES (?, ?, 'pending', NULL, NULL, ?, ?)",
      [reminderId, input.remind_at, stamp, stamp],
    );
    return reminderId;
  });
}

export async function updateReminder(
  db: ReminderDatabase,
  reminderId: number,
  rawInput: ReminderInput,
  now: Date = new Date(),
): Promise<void> {
  const input = cleanReminderInput(rawInput);
  assertReminderInput(input);
  const stamp = formatUtcStamp(now);
  await db.mutate(async (tx) => {
    const existing = await tx.get<{ id: number; status: string }>(
      "SELECT id, status FROM reminder WHERE id = ? AND deleted_at IS NULL",
      [reminderId],
    );
    if (!existing) throw new ReminderNotFoundError(reminderId);
    await tx.run(
      "UPDATE reminder SET title = ?, remind_at = ?, kind = ?, note = ?, track_id = ?, job_id = ?, resume_id = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL",
      [
        input.title,
        input.remind_at,
        input.kind,
        input.note,
        input.track_id,
        input.job_id,
        input.resume_id,
        stamp,
        reminderId,
      ],
    );
    const moved = await tx.run(
      "UPDATE reminder_occurrence SET due_at = ?, updated_at = ? WHERE reminder_id = ? AND status = 'pending'",
      [input.remind_at, stamp, reminderId],
    );
    if (moved.changes === 0 && existing.status === "active") {
      // Imported active plans may predate the occurrence table; heal them on edit.
      await tx.run(
        "INSERT INTO reminder_occurrence (reminder_id, due_at, status, notified_at, snoozed_from, created_at, updated_at) VALUES (?, ?, 'pending', NULL, NULL, ?, ?)",
        [reminderId, input.remind_at, stamp, stamp],
      );
    }
  });
}

/** Complete in one transaction: archive the plan and settle pending occurrences as done. */
export async function completeReminder(
  db: ReminderDatabase,
  reminderId: number,
  now: Date = new Date(),
): Promise<void> {
  const stamp = formatUtcStamp(now);
  await db.mutate(async (tx) => {
    const existing = await tx.get<{ id: number }>(
      "SELECT id FROM reminder WHERE id = ? AND deleted_at IS NULL",
      [reminderId],
    );
    if (!existing) throw new ReminderNotFoundError(reminderId);
    await tx.run("UPDATE reminder SET status = 'archived', updated_at = ? WHERE id = ?", [
      stamp,
      reminderId,
    ]);
    await tx.run(
      "UPDATE reminder_occurrence SET status = 'done', updated_at = ? WHERE reminder_id = ? AND status = 'pending'",
      [stamp, reminderId],
    );
  });
}

/** Optional reopen: back to active and ensure one pending occurrence exists. */
export async function reopenReminder(
  db: ReminderDatabase,
  reminderId: number,
  now: Date = new Date(),
): Promise<boolean> {
  const stamp = formatUtcStamp(now);
  return db.mutate(async (tx) => {
    const existing = await tx.get<{ id: number; status: string; remind_at: string }>(
      "SELECT id, status, remind_at FROM reminder WHERE id = ? AND deleted_at IS NULL",
      [reminderId],
    );
    if (!existing) throw new ReminderNotFoundError(reminderId);
    if (existing.status !== "archived") return false;
    await tx.run("UPDATE reminder SET status = 'active', updated_at = ? WHERE id = ?", [
      stamp,
      reminderId,
    ]);
    const pending = await tx.get<{ id: number }>(
      "SELECT id FROM reminder_occurrence WHERE reminder_id = ? AND status = 'pending' LIMIT 1",
      [reminderId],
    );
    if (pending) {
      await tx.run(
        "UPDATE reminder_occurrence SET due_at = ?, updated_at = ? WHERE reminder_id = ? AND status = 'pending'",
        [existing.remind_at, stamp, reminderId],
      );
    } else {
      await tx.run(
        "INSERT INTO reminder_occurrence (reminder_id, due_at, status, notified_at, snoozed_from, created_at, updated_at) VALUES (?, ?, 'pending', NULL, NULL, ?, ?)",
        [reminderId, existing.remind_at, stamp, stamp],
      );
    }
    return true;
  });
}

/** Hard delete: occurrence rows cascade. Linked tracks, jobs and resumes are unaffected. */
export async function deleteReminder(db: ReminderDatabase, reminderId: number): Promise<boolean> {
  return db.mutate(async (tx) => {
    const result = await tx.run("DELETE FROM reminder WHERE id = ?", [reminderId]);
    return result.changes > 0;
  });
}
