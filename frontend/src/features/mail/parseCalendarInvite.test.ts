// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { parseCalendarDate, parseCalendarInvite } from "./parseCalendarInvite";

const SAMPLE = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "METHOD:REQUEST",
  "BEGIN:VEVENT",
  "UID:1@example.com",
  "DTSTART:20261209T080000Z",
  "DTEND:20261209T084500Z",
  "SUMMARY:Interview invitation",
  "LOCATION:Online meeting",
  "ORGANIZER;CN=Example HR:talent@example.com",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

describe("parseCalendarInvite", () => {
  it("reads the first VEVENT into display fields", () => {
    const invite = parseCalendarInvite(SAMPLE);
    expect(invite).not.toBeNull();
    expect(invite?.summary).toBe("Interview invitation");
    expect(invite?.startIso).toBe("2026-12-09T08:00:00.000Z");
    expect(invite?.endIso).toBe("2026-12-09T08:45:00.000Z");
    expect(invite?.location).toBe("Online meeting");
    expect(invite?.organizer).toBe("Example HR");
    expect(invite?.allDay).toBe(false);
  });

  it("unfolds folded DESCRIPTION/SUMMARY lines", () => {
    const folded = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "DTSTART;TZID=Asia/Shanghai:20261209T160000",
      "DTEND;TZID=Asia/Shanghai:20261209T164500",
      "SUMMARY:Interview",
      "  invitation",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\n");
    const invite = parseCalendarInvite(folded);
    expect(invite?.summary).toBe("Interview invitation");
    expect(invite?.startIso).toBe("2026-12-09T08:00:00.000Z");
  });

  it("returns null for payloads without a usable VEVENT", () => {
    expect(parseCalendarInvite("hello")).toBeNull();
    expect(parseCalendarInvite("BEGIN:VCALENDAR\nEND:VCALENDAR")).toBeNull();
  });
});

describe("parseCalendarDate", () => {
  it("parses all-day dates without inventing a time", () => {
    expect(parseCalendarDate("20261209")).toEqual({
      iso: "2026-12-09T00:00:00Z",
      allDay: true,
    });
  });

  it("returns null for unknown formats", () => {
    expect(parseCalendarDate("next tuesday")).toBeNull();
  });
});
