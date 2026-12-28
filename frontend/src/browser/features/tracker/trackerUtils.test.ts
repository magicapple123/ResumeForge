// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { emptyReminderFormValues, reminderToFormValues, trackToFormValues } from "./formValues";
import {
  filterTracks,
  formatLocalInputFromDate,
  formatUtcStamp,
  isDateOverdue,
  isLocalDateTimeInput,
  isSafeHttpUrl,
  localInputToUtcStamp,
  normalizeTrackKey,
  parsePositiveIntParam,
  parseUtcStamp,
  reminderDisplayState,
  resolveReminderStamp,
  sortRemindersByDueAsc,
  sortTracksByUpdatedDesc,
  summarizeReminders,
  summarizeTracks,
  todayLocalStamp,
  trackLinkErrorKey,
  utcStampToLocalInput,
  type TrackFilterable,
} from "./trackerUtils";

const NOW = new Date(Date.UTC(2026, 11, 28, 12, 0, 0));

describe("normalizeTrackKey", () => {
  it("trims, removes whitespace, folds case and converts full-width ASCII", () => {
    expect(normalizeTrackKey("  Example Tech  ")).toBe("exampletech");
    expect(normalizeTrackKey("Acme\nGmbH")).toBe("acmegmbh");
    expect(normalizeTrackKey("\uFF21\uFF22\uFF23\u3000X")).toBe("abcx");
    expect(normalizeTrackKey("   \t ")).toBe("");
  });

  it("caps the key at 128 characters like the backend", () => {
    expect(normalizeTrackKey("x".repeat(200))).toHaveLength(128);
  });
});

describe("UTC reminder time conversion", () => {
  it("formats any instant as a naive UTC SQLAlchemy stamp", () => {
    expect(formatUtcStamp(new Date(Date.UTC(2026, 11, 28, 13, 42, 30)))).toBe(
      "2026-12-28 13:42:30",
    );
  });

  it("converts a local datetime-local value to UTC and round-trips", () => {
    const local = "2026-12-29T09:30";
    const expected = formatUtcStamp(new Date(2026, 11, 29, 9, 30, 0, 0));
    const stamp = localInputToUtcStamp(local);
    expect(stamp).toBe(expected);
    expect(stamp).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:00$/);
    expect(utcStampToLocalInput(stamp!)).toBe(local);
  });

  it("reads stored naive stamps as UTC, not local time", () => {
    const stamp = "2026-12-28 13:42:30";
    expect(parseUtcStamp(stamp)?.toISOString()).toBe("2026-12-28T13:42:30.000Z");
    expect(utcStampToLocalInput(stamp)).toBe(
      formatLocalInputFromDate(new Date("2026-12-28T13:42:30Z")),
    );
    expect(parseUtcStamp("2026-12-28T21:42:30+08:00")?.toISOString()).toBe(
      "2026-12-28T13:42:30.000Z",
    );
  });

  it("rejects impossible calendar days and malformed input", () => {
    expect(localInputToUtcStamp("2026-02-31T10:00")).toBeNull();
    expect(localInputToUtcStamp("not-a-date")).toBeNull();
    expect(localInputToUtcStamp("2026-12-29 09:30:00")).toBeNull();
    expect(isLocalDateTimeInput("2026-02-31T10:00")).toBe(false);
    expect(isLocalDateTimeInput("2026-12-29T09:30")).toBe(true);
    expect(parseUtcStamp("2026-02-31 10:00:00")).toBeNull();
  });

  it("keeps imported seconds when the minute field was not changed", () => {
    const original = "2026-12-28 13:42:30";
    const local = utcStampToLocalInput(original);
    expect(resolveReminderStamp(local, local, original)).toBe(original);
    const nextLocal = formatLocalInputFromDate(
      new Date(parseUtcStamp(original)!.getTime() + 60_000),
    );
    expect(resolveReminderStamp(nextLocal, local, original)).toBe(localInputToUtcStamp(nextLocal));
    expect(resolveReminderStamp("bad", local, original)).toBeNull();
  });
});

describe("link validation", () => {
  it("allows empty, http and https URLs with a host", () => {
    expect(trackLinkErrorKey("")).toBeNull();
    expect(trackLinkErrorKey("   ")).toBeNull();
    expect(trackLinkErrorKey("https://example.com/apply")).toBeNull();
    expect(trackLinkErrorKey("http://example.com")).toBeNull();
  });

  it("rejects other protocols, malformed URLs and over-long links", () => {
    expect(trackLinkErrorKey("example.com/apply")).toBe("browserTracker.trackForm.linkInvalid");
    expect(trackLinkErrorKey("https://")).toBe("browserTracker.trackForm.linkInvalid");
    expect(trackLinkErrorKey("javascript:alert(1)")).toBe("browserTracker.trackForm.linkProtocol");
    expect(trackLinkErrorKey("file:///etc/passwd")).toBe("browserTracker.trackForm.linkProtocol");
    expect(trackLinkErrorKey(`https://example.com/${"a".repeat(2048)}`)).toBe(
      "browserTracker.trackForm.linkTooLong",
    );
  });

  it("only treats non-empty http(s) URLs as safe hrefs", () => {
    expect(isSafeHttpUrl("https://example.com")).toBe(true);
    expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpUrl("")).toBe(false);
  });
});

describe("reminder states and summaries", () => {
  it("derives overdue, soon (24h), upcoming and completed", () => {
    expect(reminderDisplayState("active", "2026-12-28 11:59:59", NOW)).toBe("overdue");
    expect(reminderDisplayState("active", "2026-12-28 12:00:00", NOW)).toBe("soon");
    expect(reminderDisplayState("active", "2026-12-29 12:00:00", NOW)).toBe("soon");
    expect(reminderDisplayState("active", "2026-12-29 12:00:01", NOW)).toBe("upcoming");
    expect(reminderDisplayState("archived", "2026-12-28 11:00:00", NOW)).toBe("completed");
  });

  it("summarizes open, overdue, soon and completed reminders", () => {
    const summary = summarizeReminders(
      [
        { status: "active", remind_at: "2026-12-28 11:00:00" },
        { status: "active", remind_at: "2026-12-28 13:00:00" },
        { status: "active", remind_at: "2027-01-10 12:00:00" },
        { status: "archived", remind_at: "2026-01-01 00:00:00" },
      ],
      NOW,
    );
    expect(summary).toEqual({ total: 4, open: 3, overdue: 1, soon: 1, completed: 1 });
  });

  it("sorts reminders by due time ascending and keeps id order on ties", () => {
    const sorted = sortRemindersByDueAsc([
      { id: 3, remind_at: "2026-12-29 12:00:00" },
      { id: 2, remind_at: "2026-12-28 12:00:00" },
      { id: 1, remind_at: "2026-12-28 12:00:00" },
    ]);
    expect(sorted.map((item) => item.id)).toEqual([1, 2, 3]);
  });
});

describe("application filters and summaries", () => {
  const track = (overrides: Partial<TrackFilterable> & { id: number }): TrackFilterable => ({
    company: "Acme",
    title: "Engineer",
    status: "applied",
    stage_note: "",
    next_action: "",
    note: "",
    resume_title: "",
    applied_at: "2026-12-10",
    updated_at: "2026-12-20 10:00:00",
    job_id: null,
    ...overrides,
  });

  it("filters by status, job id and case-insensitive search text", () => {
    const rows = [
      track({ id: 1, company: "Acme", title: "Backend Intern", status: "applied", job_id: 7 }),
      track({
        id: 2,
        company: "Globex",
        title: "Platform Engineer",
        status: "interview",
        note: "Second round",
      }),
      track({
        id: 3,
        company: "Initech",
        title: "Data Analyst",
        status: "offer",
        resume_title: "Data resume",
      }),
    ];
    expect(
      filterTracks(rows, { query: "", status: "all", jobId: null }).map((item) => item.id),
    ).toEqual([1, 2, 3]);
    expect(
      filterTracks(rows, { query: "", status: "interview", jobId: null }).map((item) => item.id),
    ).toEqual([2]);
    expect(
      filterTracks(rows, { query: "", status: "all", jobId: 7 }).map((item) => item.id),
    ).toEqual([1]);
    expect(
      filterTracks(rows, { query: "second", status: "all", jobId: null }).map((item) => item.id),
    ).toEqual([2]);
    expect(
      filterTracks(rows, { query: "DATA RESUME", status: "all", jobId: null }).map(
        (item) => item.id,
      ),
    ).toEqual([3]);
  });

  it("sorts applications by updated_at descending with id tie-break", () => {
    const sorted = sortTracksByUpdatedDesc([
      { id: 1, updated_at: "2026-12-20 10:00:00" },
      { id: 2, updated_at: "2026-12-21 10:00:00" },
      { id: 3, updated_at: "2026-12-21 10:00:00" },
    ]);
    expect(sorted.map((item) => item.id)).toEqual([3, 2, 1]);
  });

  it("summarizes statuses and counts applications in the current local month", () => {
    const localNow = new Date(2026, 11, 15, 12, 0, 0);
    const summary = summarizeTracks(
      [
        { status: "applied", applied_at: "2026-12-01" },
        { status: "interview", applied_at: "2026-12-03" },
        { status: "offer", applied_at: "2026-11-30" },
        { status: "rejected", applied_at: "" },
      ],
      localNow,
    );
    expect(summary).toEqual({ total: 4, active: 2, offer: 1, closed: 1, month: 2 });
  });

  it("flags only past calendar dates as overdue", () => {
    const localNow = new Date(2026, 11, 28, 12, 0, 0);
    expect(todayLocalStamp(localNow)).toBe("2026-12-28");
    expect(isDateOverdue("2026-12-27", localNow)).toBe(true);
    expect(isDateOverdue("2026-12-28", localNow)).toBe(false);
    expect(isDateOverdue("2026-12-29", localNow)).toBe(false);
    expect(isDateOverdue("", localNow)).toBe(false);
  });
});

describe("query param and form helpers", () => {
  it("accepts only positive integer ids", () => {
    expect(parsePositiveIntParam("12")).toBe(12);
    expect(parsePositiveIntParam("0")).toBeNull();
    expect(parsePositiveIntParam("-1")).toBeNull();
    expect(parsePositiveIntParam("1.5")).toBeNull();
    expect(parsePositiveIntParam("abc")).toBeNull();
    expect(parsePositiveIntParam(null)).toBeNull();
  });

  it("builds reminder form defaults one hour ahead in local time", () => {
    const fixed = new Date(2026, 11, 28, 9, 15, 0);
    const values = emptyReminderFormValues(fixed);
    expect(values.remind_at_local).toBe(
      formatLocalInputFromDate(new Date(2026, 11, 28, 10, 15, 0)),
    );
    expect(values.kind).toBe("other");
    expect(values.track_id).toBeNull();
  });

  it("maps reminder rows back to local form values and falls back safely", () => {
    const stamp = "2026-12-28 13:42:00";
    const values = reminderToFormValues({
      title: "Interview",
      remind_at: stamp,
      kind: "not-a-kind",
      note: "note",
      track_id: 4,
      job_id: null,
      resume_id: null,
    });
    expect(values.remind_at_local).toBe(utcStampToLocalInput(stamp));
    expect(values.kind).toBe("other");
    expect(values.track_id).toBe(4);
  });

  it("normalizes unknown track status/channel and keeps the resume snapshot", () => {
    const values = trackToFormValues({
      company: "Acme",
      title: "Engineer",
      status: "weird",
      stage_note: "",
      applied_at: "",
      status_date: "",
      next_action: "",
      next_action_date: "",
      channel: "weird",
      link: "",
      note: "",
      job_id: null,
      resume_id: null,
      resume_title: "Frozen snapshot",
    });
    expect(values.status).toBe("unknown");
    expect(values.channel).toBe("unknown");
    expect(values.resume_title).toBe("Frozen snapshot");
  });
});
