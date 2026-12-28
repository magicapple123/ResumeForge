import { describe, expect, it } from "vitest";
import {
  SOURCE_LABEL_KEYS,
  formatFileSize,
  formatSqliteUtc,
  parseStoredUtc,
  shortSha,
} from "./format";

describe("SQLAlchemy-compatible UTC timestamps", () => {
  it("writes desktop SQLAlchemy UTC format without T or Z", () => {
    expect(formatSqliteUtc(new Date("2026-12-28T13:42:30.987Z"))).toBe("2026-12-28 13:42:30");
    expect(formatSqliteUtc(new Date("2026-01-02T03:04:05Z"))).toBe("2026-01-02 03:04:05");
  });

  it("parses stored timestamps as UTC and tolerates ISO zones", () => {
    expect(parseStoredUtc("2026-12-28 13:42:30")?.toISOString()).toBe("2026-12-28T13:42:30.000Z");
    expect(parseStoredUtc("2026-12-28 13:42:30.123456")?.toISOString()).toBe(
      "2026-12-28T13:42:30.123Z",
    );
    expect(parseStoredUtc("2026-12-28T13:42:30Z")?.toISOString()).toBe("2026-12-28T13:42:30.000Z");
    expect(parseStoredUtc("")).toBeNull();
    expect(parseStoredUtc("not a date")).toBeNull();
  });
});

describe("display helpers", () => {
  it("formats sizes like the desktop list", () => {
    expect(formatFileSize(0)).toBe("0 B");
    expect(formatFileSize(1023)).toBe("1023 B");
    expect(formatFileSize(1024)).toBe("1 KB");
    expect(formatFileSize(1536)).toBe("2 KB");
    expect(formatFileSize(25 * 1024 * 1024)).toBe("25.0 MB");
    expect(formatFileSize(Number.NaN)).toBe("—");
  });

  it("shows the first 12 sha256 characters and maps all known source types", () => {
    expect(shortSha("0123456789abcdef")).toBe("0123456789ab");
    expect(shortSha("")).toBe("");
    expect(Object.keys(SOURCE_LABEL_KEYS).sort()).toEqual(
      [
        "apply_greeting_image",
        "assistant_doc",
        "candidate_image",
        "chat_attachment",
        "external_resume",
        "job_note",
        "material",
        "photo",
      ].sort(),
    );
  });
});
