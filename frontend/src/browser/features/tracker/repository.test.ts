// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { initSqlEngine, type SqlEngine } from "../../core/sqlite";
import {
  TrackDuplicateError,
  TrackInputError,
  TrackNotFoundError,
  createTrack,
  deleteTrack,
  listJobOptions,
  listResumeOptions,
  listTrackEvents,
  listTracks,
  quickChangeTrackStatus,
  updateTrack,
  type TrackInput,
} from "./repository";
import { createTrackerTestDb, seedOptionRows } from "./repositoryTestSupport";
import { todayLocalStamp } from "./trackerUtils";

const T1 = new Date(Date.UTC(2026, 11, 28, 13, 42, 30));
const T2 = new Date(Date.UTC(2026, 11, 29, 8, 0, 0));
const STAMP1 = "2026-12-28 13:42:30";
const STAMP2 = "2026-12-29 08:00:00";

function trackInput(overrides: Partial<TrackInput> = {}): TrackInput {
  return {
    company: "  Acme  ",
    title: " Backend Intern ",
    status: "applied",
    stage_note: "Round 1",
    applied_at: "2026-12-20",
    status_date: "2026-12-21",
    next_action: "Follow up",
    next_action_date: "2027-01-05",
    channel: "referral",
    link: "https://example.com/apply",
    note: "First note",
    job_id: null,
    resume_id: null,
    resume_title: "",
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

describe("tracker options", () => {
  it("lists only live jobs and live non-draft resumes", async () => {
    const jobs = await listJobOptions(db);
    expect(jobs).toEqual([{ id: 1, title: "Backend Intern", company: "Acme" }]);
    const resumes = await listResumeOptions(db);
    expect(resumes.map((item) => item.id)).toEqual([1]);
  });
});

describe("application_track repository", () => {
  it("inserts every NOT NULL column, normalizes keys and writes the first event", async () => {
    const id = await createTrack(
      db,
      trackInput({ status: "interview", job_id: 1, resume_id: 1, resume_title: "Backend resume" }),
      T1,
    );
    const row = await db.get<Record<string, unknown>>(
      "SELECT * FROM application_track WHERE id = ?",
      [id],
    );
    expect(row).toMatchObject({
      id,
      company: "Acme",
      title: "Backend Intern",
      company_key: "acme",
      title_key: "backendintern",
      status: "interview",
      stage_note: "Round 1",
      applied_at: "2026-12-20",
      status_date: "2026-12-21",
      next_action: "Follow up",
      next_action_date: "2027-01-05",
      note: "First note",
      evidence: "",
      job_id: 1,
      resume_id: 1,
      resume_title: "Backend resume",
      channel: "referral",
      source: "manual",
      created_at: STAMP1,
      updated_at: STAMP1,
      deleted_at: null,
      link: "https://example.com/apply",
      external_resume_id: null,
      source_mail_message_id: null,
    });
    const events = await listTrackEvents(db, id);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      track_id: id,
      from_status: "",
      to_status: "interview",
      event_at: STAMP1,
      status_date: "2026-12-21",
      source: "manual",
      user_confirmed: true,
    });
  });

  it("rejects blank input and a duplicate company + role key with a pointer to the existing row", async () => {
    await expect(createTrack(db, trackInput({ company: "   " }), T1)).rejects.toBeInstanceOf(
      TrackInputError,
    );
    const first = await createTrack(db, trackInput(), T1);
    let caught: unknown;
    try {
      await createTrack(db, trackInput({ company: " acme ", title: "BACKEND   INTERN" }), T2);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(TrackDuplicateError);
    expect((caught as TrackDuplicateError).existingId).toBe(first);
    expect((caught as TrackDuplicateError).existingDeleted).toBe(false);
    const count = await db.get<{ count: number }>(
      "SELECT COUNT(*) AS count FROM application_track",
    );
    expect(Number(count?.count)).toBe(1);
    const events = await db.get<{ count: number }>(
      "SELECT COUNT(*) AS count FROM application_track_event",
    );
    expect(Number(events?.count)).toBe(1);
  });

  it("lists tracks by updated_at descending", async () => {
    const first = await createTrack(db, trackInput({ company: "Acme", title: "First" }), T1);
    const second = await createTrack(db, trackInput({ company: "Globex", title: "Second" }), T2);
    const rows = await listTracks(db);
    expect(rows.map((item) => item.id)).toEqual([second, first]);
  });

  it("updates fields, preserves created_at/source/evidence and appends an event only on status change", async () => {
    const id = await createTrack(db, trackInput({ job_id: 1, resume_id: 1 }), T1);
    await db.run(
      "UPDATE application_track SET evidence = ?, source_mail_message_id = ?, external_resume_id = ? WHERE id = ?",
      ["mail snippet", 42, null, id],
    );
    const changed = await updateTrack(
      db,
      id,
      trackInput({
        company: "Acme Labs",
        title: "Platform Engineer",
        status: "interview",
        status_date: "",
        channel: "official_website",
        link: "https://example.com/new",
        resume_title: "Snapshot v2",
      }),
      T2,
    );
    expect(changed).toEqual({ statusChanged: true, previousStatus: "applied" });
    const row = await db.get<Record<string, unknown>>(
      "SELECT * FROM application_track WHERE id = ?",
      [id],
    );
    expect(row).toMatchObject({
      company: "Acme Labs",
      title: "Platform Engineer",
      company_key: "acmelabs",
      title_key: "platformengineer",
      status: "interview",
      status_date: todayLocalStamp(T2),
      channel: "official_website",
      link: "https://example.com/new",
      resume_title: "Snapshot v2",
      source: "manual",
      created_at: STAMP1,
      updated_at: STAMP2,
      evidence: "mail snippet",
      source_mail_message_id: 42,
    });
    let events = await listTrackEvents(db, id);
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      from_status: "applied",
      to_status: "interview",
      event_at: STAMP2,
      status_date: todayLocalStamp(T2),
      source: "manual",
      user_confirmed: true,
    });
    const before = events.length;
    const unchanged = await updateTrack(
      db,
      id,
      trackInput({
        company: "Acme Labs",
        title: "Platform Engineer",
        status: "interview",
        status_date: "2026-12-25",
      }),
      new Date(Date.UTC(2026, 11, 30, 9, 0, 0)),
    );
    expect(unchanged.statusChanged).toBe(false);
    events = await listTrackEvents(db, id);
    expect(events).toHaveLength(before);
    const afterRow = await db.get<{ status_date: string; updated_at: string }>(
      "SELECT status_date, updated_at FROM application_track WHERE id = ?",
      [id],
    );
    expect(afterRow).toEqual({ status_date: "2026-12-25", updated_at: "2026-12-30 09:00:00" });
  });

  it("rejects updates that collide with another record and rolls the change back", async () => {
    const first = await createTrack(
      db,
      trackInput({ company: "Acme", title: "Backend Intern" }),
      T1,
    );
    const second = await createTrack(db, trackInput({ company: "Globex", title: "Analyst" }), T1);
    await expect(
      updateTrack(db, first, trackInput({ company: "globex", title: " analyst " }), T2),
    ).rejects.toBeInstanceOf(TrackDuplicateError);
    const row = await db.get<{ company: string; title: string; updated_at: string }>(
      "SELECT company, title, updated_at FROM application_track WHERE id = ?",
      [first],
    );
    expect(row).toEqual({ company: "Acme", title: "Backend Intern", updated_at: STAMP1 });
    await expect(updateTrack(db, 999, trackInput(), T2)).rejects.toBeInstanceOf(TrackNotFoundError);
    expect(second).toBeGreaterThan(first);
  });

  it("quick-changes only status/status_date/updated_at and appends a dated event", async () => {
    const id = await createTrack(
      db,
      trackInput({ job_id: 1, resume_id: 1, resume_title: "Backend resume" }),
      T1,
    );
    const before = await db.get<Record<string, unknown>>(
      "SELECT * FROM application_track WHERE id = ?",
      [id],
    );
    const result = await quickChangeTrackStatus(db, id, "interview", T2);
    expect(result).toEqual({ changed: true });
    const after = await db.get<Record<string, unknown>>(
      "SELECT * FROM application_track WHERE id = ?",
      [id],
    );
    expect(after).toMatchObject({
      status: "interview",
      status_date: todayLocalStamp(T2),
      updated_at: STAMP2,
      stage_note: before?.stage_note,
      next_action: before?.next_action,
      next_action_date: before?.next_action_date,
      note: before?.note,
      link: before?.link,
      resume_title: before?.resume_title,
      job_id: before?.job_id,
      resume_id: before?.resume_id,
      created_at: STAMP1,
    });
    const events = await listTrackEvents(db, id);
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      from_status: "applied",
      to_status: "interview",
      event_at: STAMP2,
      status_date: todayLocalStamp(T2),
      source: "manual",
      user_confirmed: true,
    });
    const later = new Date(Date.UTC(2026, 11, 30, 9, 0, 0));
    expect(await quickChangeTrackStatus(db, id, "interview", later)).toEqual({ changed: false });
    const same = await db.get<{ updated_at: string }>(
      "SELECT updated_at FROM application_track WHERE id = ?",
      [id],
    );
    expect(same?.updated_at).toBe(STAMP2);
    expect(await listTrackEvents(db, id)).toHaveLength(2);
  });

  it("deletes the track and cascades its events", async () => {
    const id = await createTrack(db, trackInput(), T1);
    expect(await deleteTrack(db, id)).toBe(true);
    expect(await deleteTrack(db, id)).toBe(false);
    expect(await db.get("SELECT id FROM application_track WHERE id = ?", [id])).toBeUndefined();
    expect(await listTrackEvents(db, id)).toEqual([]);
    expect(await listTracks(db)).toEqual([]);
  });
});
