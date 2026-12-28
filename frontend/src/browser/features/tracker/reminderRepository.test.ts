// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { initSqlEngine, type SqlEngine } from "../../core/sqlite";
import {
  createTrack,
  deleteTrack,
  listTrackEvents,
  listTracks,
  type TrackInput,
} from "./repository";
import {
  ReminderInputError,
  ReminderNotFoundError,
  completeReminder,
  createReminder,
  deleteReminder,
  listReminders,
  listRemindersForTrack,
  reopenReminder,
  updateReminder,
  type ReminderInput,
} from "./reminderRepository";
import { createTrackerTestDb, seedOptionRows } from "./repositoryTestSupport";

const T1 = new Date(Date.UTC(2026, 11, 28, 13, 42, 30));
const T2 = new Date(Date.UTC(2026, 11, 29, 8, 0, 0));
const STAMP1 = "2026-12-28 13:42:30";
const STAMP2 = "2026-12-29 08:00:00";

function trackInput(overrides: Partial<TrackInput> = {}): TrackInput {
  return {
    company: "Acme",
    title: "Backend Intern",
    status: "applied",
    stage_note: "",
    applied_at: "",
    status_date: "",
    next_action: "",
    next_action_date: "",
    channel: "unknown",
    link: "",
    note: "",
    job_id: null,
    resume_id: null,
    resume_title: "",
    ...overrides,
  };
}

function reminderInput(overrides: Partial<ReminderInput> = {}): ReminderInput {
  return {
    title: "  Interview  ",
    remind_at: "2026-12-29 01:30:00",
    kind: "interview",
    note: "Bring portfolio",
    track_id: null,
    job_id: null,
    resume_id: null,
    ...overrides,
  };
}

let engine: SqlEngine;
let db: ReturnType<typeof createTrackerTestDb>;

beforeEach(async () => {
  engine = await initSqlEngine();
  db = createTrackerTestDb(engine);
  await seedOptionRows(db);
});

afterEach(() => {
  db.close();
});

describe("reminder repository", () => {
  it("creates the plan with all columns and one pending occurrence", async () => {
    const trackId = await createTrack(db, trackInput(), T1);
    const id = await createReminder(
      db,
      reminderInput({ track_id: trackId, job_id: 1, resume_id: 1, kind: "assessment_deadline" }),
      T1,
    );
    const row = await db.get<Record<string, unknown>>("SELECT * FROM reminder WHERE id = ?", [id]);
    expect(row).toMatchObject({
      title: "Interview",
      remind_at: "2026-12-29 01:30:00",
      kind: "assessment_deadline",
      status: "active",
      track_id: trackId,
      job_id: 1,
      resume_id: 1,
      note: "Bring portfolio",
      created_at: STAMP1,
      updated_at: STAMP1,
      deleted_at: null,
      last_notified_at: null,
      recurrence: "none",
      recurrence_until: null,
      external_resume_id: null,
      source_mail_message_id: null,
    });
    const occurrence = await db.get<Record<string, unknown>>(
      "SELECT * FROM reminder_occurrence WHERE reminder_id = ?",
      [id],
    );
    expect(occurrence).toMatchObject({
      reminder_id: id,
      due_at: "2026-12-29 01:30:00",
      status: "pending",
      notified_at: null,
      snoozed_from: null,
      created_at: STAMP1,
      updated_at: STAMP1,
    });
  });

  it("rejects a blank title or malformed time before writing anything", async () => {
    await expect(createReminder(db, reminderInput({ title: "   " }), T1)).rejects.toBeInstanceOf(
      ReminderInputError,
    );
    await expect(
      createReminder(db, reminderInput({ remind_at: "not-a-stamp" }), T1),
    ).rejects.toBeInstanceOf(ReminderInputError);
    expect(await listReminders(db)).toEqual([]);
  });

  it("lists reminders by remind_at ascending with occurrence state", async () => {
    const late = await createReminder(db, reminderInput({ remind_at: "2026-12-30 10:00:00" }), T1);
    const early = await createReminder(db, reminderInput({ remind_at: "2026-12-29 01:30:00" }), T1);
    const middle = await createReminder(
      db,
      reminderInput({ remind_at: "2026-12-29 08:00:00" }),
      T1,
    );
    const rows = await listReminders(db);
    expect(rows.map((item) => item.id)).toEqual([early, middle, late]);
    expect(rows.every((item) => item.occurrence_status === "pending")).toBe(true);
  });

  it("updates plan fields and moves the pending occurrence due_at", async () => {
    const trackId = await createTrack(db, trackInput(), T1);
    const id = await createReminder(db, reminderInput(), T1);
    await updateReminder(
      db,
      id,
      reminderInput({
        title: "  Final interview  ",
        remind_at: "2027-01-02 02:00:00",
        kind: "hr_reply",
        note: " Ask about start date ",
        track_id: trackId,
        job_id: 1,
        resume_id: 1,
      }),
      T2,
    );
    const row = await db.get<Record<string, unknown>>("SELECT * FROM reminder WHERE id = ?", [id]);
    expect(row).toMatchObject({
      title: "Final interview",
      remind_at: "2027-01-02 02:00:00",
      kind: "hr_reply",
      note: "Ask about start date",
      track_id: trackId,
      job_id: 1,
      resume_id: 1,
      status: "active",
      created_at: STAMP1,
      updated_at: STAMP2,
    });
    const occurrence = await db.get<{ due_at: string; status: string; updated_at: string }>(
      "SELECT due_at, status, updated_at FROM reminder_occurrence WHERE reminder_id = ?",
      [id],
    );
    expect(occurrence).toEqual({
      due_at: "2027-01-02 02:00:00",
      status: "pending",
      updated_at: STAMP2,
    });
    await expect(updateReminder(db, 999, reminderInput(), T2)).rejects.toBeInstanceOf(
      ReminderNotFoundError,
    );
  });

  it("heals an imported active plan that has no pending occurrence on edit", async () => {
    await db.run(
      "INSERT INTO reminder (title, remind_at, kind, status, track_id, job_id, resume_id, note, created_at, updated_at, deleted_at, last_notified_at, recurrence, recurrence_until, external_resume_id, source_mail_message_id) VALUES (?, ?, ?, 'active', NULL, NULL, NULL, ?, ?, ?, NULL, NULL, 'none', NULL, NULL, NULL)",
      ["Legacy plan", "2027-01-03 00:00:00", "other", "", STAMP1, STAMP1],
    );
    const legacy = await db.get<{ id: number }>("SELECT id FROM reminder WHERE title = ?", [
      "Legacy plan",
    ]);
    await updateReminder(
      db,
      legacy!.id,
      reminderInput({ title: "Legacy plan", remind_at: "2027-01-04 00:00:00" }),
      T2,
    );
    const occurrence = await db.get<{ due_at: string; status: string }>(
      "SELECT due_at, status FROM reminder_occurrence WHERE reminder_id = ?",
      [legacy!.id],
    );
    expect(occurrence).toEqual({ due_at: "2027-01-04 00:00:00", status: "pending" });
  });

  it("completes in one transaction, then reopens with a fresh pending occurrence", async () => {
    const id = await createReminder(db, reminderInput(), T1);
    await completeReminder(db, id, T2);
    const row = await db.get<{ status: string; updated_at: string }>(
      "SELECT status, updated_at FROM reminder WHERE id = ?",
      [id],
    );
    expect(row).toEqual({ status: "archived", updated_at: STAMP2 });
    let occurrences = await db.all<{ status: string; due_at: string }>(
      "SELECT status, due_at FROM reminder_occurrence WHERE reminder_id = ? ORDER BY id",
      [id],
    );
    expect(occurrences).toEqual([{ status: "done", due_at: "2026-12-29 01:30:00" }]);
    let listed = await listReminders(db);
    expect(listed[0]?.occurrence_status).toBe("done");
    // idempotent second complete
    await completeReminder(db, id, T2);
    const afterSecondComplete = await db.all<{ status: string }>(
      "SELECT status FROM reminder_occurrence WHERE reminder_id = ?",
      [id],
    );
    expect(afterSecondComplete).toEqual([{ status: "done" }]);
    // editing a completed reminder keeps it completed and never creates a pending occurrence
    await updateReminder(db, id, reminderInput({ remind_at: "2027-02-01 00:00:00" }), T2);
    const afterEdit = await db.get<{ status: string }>("SELECT status FROM reminder WHERE id = ?", [
      id,
    ]);
    expect(afterEdit?.status).toBe("archived");
    expect(
      await db.get<{ count: number }>("SELECT COUNT(*) AS count FROM reminder_occurrence"),
    ).toEqual({ count: 1 });
    // reopen creates a pending occurrence at remind_at while keeping the done history
    expect(await reopenReminder(db, id, T2)).toBe(true);
    const reopened = await db.get<{ status: string }>("SELECT status FROM reminder WHERE id = ?", [
      id,
    ]);
    expect(reopened?.status).toBe("active");
    occurrences = await db.all<{ status: string; due_at: string }>(
      "SELECT status, due_at FROM reminder_occurrence WHERE reminder_id = ? ORDER BY id",
      [id],
    );
    expect(occurrences).toEqual([
      { status: "done", due_at: "2026-12-29 01:30:00" },
      { status: "pending", due_at: "2027-02-01 00:00:00" },
    ]);
    listed = await listReminders(db);
    expect(listed[0]?.occurrence_status).toBe("pending");
    expect(await reopenReminder(db, id, T2)).toBe(false);
  });

  it("deletes the plan and cascades its occurrences while keeping the track", async () => {
    const trackId = await createTrack(db, trackInput(), T1);
    const id = await createReminder(db, reminderInput({ track_id: trackId }), T1);
    expect(await deleteReminder(db, id)).toBe(true);
    expect(await db.get("SELECT id FROM reminder WHERE id = ?", [id])).toBeUndefined();
    expect(
      await db.get<{ count: number }>("SELECT COUNT(*) AS count FROM reminder_occurrence"),
    ).toEqual({ count: 0 });
    expect(
      await db.get<{ id: number }>("SELECT id FROM application_track WHERE id = ?", [trackId]),
    ).toEqual({ id: trackId });
    expect(await listTracks(db)).toHaveLength(1);
    await expect(completeReminder(db, 999, T2)).rejects.toBeInstanceOf(ReminderNotFoundError);
  });

  it("unlinks reminders when their track is deleted (reminder row and occurrence stay)", async () => {
    const trackId = await createTrack(db, trackInput(), T1);
    const reminderId = await createReminder(db, reminderInput({ track_id: trackId }), T1);
    expect(await deleteTrack(db, trackId)).toBe(true);
    expect(await listTrackEvents(db, trackId)).toEqual([]);
    const reminder = await db.get<{ track_id: number | null; title: string }>(
      "SELECT track_id, title FROM reminder WHERE id = ?",
      [reminderId],
    );
    expect(reminder).toEqual({ track_id: null, title: "Interview" });
    expect(await listRemindersForTrack(db, trackId)).toEqual([]);
    expect(await listReminders(db)).toHaveLength(1);
  });
});
