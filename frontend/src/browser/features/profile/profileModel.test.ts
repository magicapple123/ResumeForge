// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { PROFILE_SECTION_BY_KEY, PROFILE_SECTIONS } from "../../core/contract";
import { isPreviewablePhoto, MAX_PROFILE_PHOTO_BYTES, validatePhotoFile } from "./photo";
import {
  buildSectionDrafts,
  countDirtyDrafts,
  countFilledFields,
  draftFromRecord,
  formatLocalTimestamp,
  isDraftDirty,
  latestUpdatedAt,
  newDraft,
  parseDesktopUtcTimestamp,
  profileDeepLink,
  sameValues,
  sectionFromHash,
  totalFilledFields,
  withoutKey,
} from "./profileModel";
import {
  createEntryId,
  pickSectionValues,
  utcTimestamp,
  type ProfileEntryRecord,
} from "./repository";

function section(key: string) {
  const found = PROFILE_SECTION_BY_KEY.get(key);
  if (!found) throw new Error(`missing section ${key}`);
  return found;
}

function record(
  overrides: Partial<ProfileEntryRecord> &
    Pick<ProfileEntryRecord, "entryId" | "sectionKey" | "values">,
): ProfileEntryRecord {
  return { id: 1, sortOrder: 0, revision: 1, updatedAt: "2026-12-28 13:42:30", ...overrides };
}

describe("desktop UTC timestamps", () => {
  it("writes SQLAlchemy-compatible UTC text without T or Z", () => {
    expect(utcTimestamp(new Date(Date.UTC(2026, 11, 28, 13, 42, 30)))).toBe("2026-12-28 13:42:30");
    expect(utcTimestamp(new Date(Date.UTC(2026, 0, 5, 3, 4, 5)))).toBe("2026-01-05 03:04:05");
  });

  it("parses naive desktop timestamps as UTC and rejects blanks or garbage", () => {
    const parsed = parseDesktopUtcTimestamp("2026-12-28 13:42:30");
    expect(parsed?.getTime()).toBe(Date.UTC(2026, 11, 28, 13, 42, 30));
    const withMicros = parseDesktopUtcTimestamp("2026-12-28 13:42:30.123456");
    expect(withMicros?.getTime()).toBe(Date.UTC(2026, 11, 28, 13, 42, 30, 123));
    expect(parseDesktopUtcTimestamp("2026-12-28T13:42:30Z")?.getTime()).toBe(
      Date.UTC(2026, 11, 28, 13, 42, 30),
    );
    expect(parseDesktopUtcTimestamp("")).toBeNull();
    expect(parseDesktopUtcTimestamp(null)).toBeNull();
    expect(parseDesktopUtcTimestamp("not a date")).toBeNull();
  });

  it("formats parsed instants with local wall-clock components", () => {
    expect(formatLocalTimestamp(new Date(2026, 11, 28, 9, 5, 0))).toBe("2026-12-28 09:05");
  });
});

describe("profile draft model", () => {
  it("builds 24-char lowercase hex entry ids", () => {
    const first = createEntryId();
    const second = createEntryId();
    expect(first).toMatch(/^[0-9a-f]{24}$/);
    expect(second).toMatch(/^[0-9a-f]{24}$/);
    expect(second).not.toBe(first);
  });

  it("exposes the 13 built-in sections and resolves only their hash deep links", () => {
    expect(PROFILE_SECTIONS).toHaveLength(13);
    expect(sectionFromHash("#profile-section-educations")).toBe("educations");
    expect(sectionFromHash("#profile-section-custom%3Aabc")).toBeNull();
    expect(sectionFromHash("#profile-section-%E0%A4%A")).toBeNull();
    expect(sectionFromHash("#something-else")).toBeNull();
  });

  it("parses search and hash deep links, preferring a valid query section over the hash", () => {
    expect(profileDeepLink("?section=educations&entry=abc123", "")).toEqual({
      sectionKey: "educations",
      entryId: "abc123",
    });
    expect(profileDeepLink("?section=custom%3A1&entry=abc", "#profile-section-skills")).toEqual({
      sectionKey: "skills",
      entryId: "abc",
    });
    expect(profileDeepLink("?section=nope", "#profile-section-awards")).toEqual({
      sectionKey: "awards",
      entryId: null,
    });
    expect(profileDeepLink("", "#profile-section-summary")).toEqual({
      sectionKey: "summary",
      entryId: null,
    });
    expect(profileDeepLink("", "")).toEqual({ sectionKey: null, entryId: null });
  });

  it("treats new drafts as dirty only once they have content, and persisted drafts on any change", () => {
    const fresh = newDraft("educations", "draft-1");
    expect(isDraftDirty(fresh)).toBe(false);
    fresh.values["educations.school"] = "A";
    expect(isDraftDirty(fresh)).toBe(true);

    const persisted = draftFromRecord(
      record({
        entryId: "entry-a",
        sectionKey: "educations",
        values: { "educations.school": "A" },
      }),
    );
    expect(isDraftDirty(persisted)).toBe(false);
    persisted.values["educations.school"] = "B";
    expect(isDraftDirty(persisted)).toBe(true);
    expect(persisted.baseline?.["educations.school"]).toBe("A");
    persisted.values["educations.school"] = "A";
    expect(isDraftDirty(persisted)).toBe(false);
    persisted.values["educations.school"] = "";
    expect(isDraftDirty(persisted)).toBe(true);
  });

  it("compares values across missing, empty and extra keys", () => {
    expect(sameValues({ a: "1", b: "" }, { a: "1" })).toBe(true);
    expect(sameValues({ a: "1" }, { a: "1", extra: "x" })).toBe(false);
    expect(sameValues({ a: "1" }, { a: "2" })).toBe(false);
    expect(sameValues(null, {})).toBe(true);
  });

  it("groups records by built-in section, keeps imported extra keys and ignores custom sections", () => {
    const records: ProfileEntryRecord[] = [
      record({
        id: 1,
        entryId: "entry-a",
        sectionKey: "educations",
        sortOrder: 1,
        values: { "educations.school": "B" },
      }),
      record({
        id: 2,
        entryId: "entry-b",
        sectionKey: "educations",
        sortOrder: 0,
        values: { "educations.school": "A" },
      }),
      record({
        id: 3,
        entryId: "entry-c",
        sectionKey: "basic_info",
        values: { "basic_info.name": "Ada", "custom.keep": "x" },
      }),
      record({
        id: 4,
        entryId: "entry-d",
        sectionKey: "custom:abc",
        values: { "custom:abc.title": "Ignored" },
      }),
    ];
    let counter = 0;
    const drafts = buildSectionDrafts(records, () => `draft-${++counter}`);
    expect(Object.keys(drafts).sort()).toEqual(PROFILE_SECTIONS.map((item) => item.key).sort());
    expect(drafts.educations.map((draft) => draft.entryId)).toEqual(["entry-b", "entry-a"]);
    expect(drafts.basic_info).toHaveLength(1);
    expect(drafts.basic_info[0].values["basic_info.name"]).toBe("Ada");
    expect(drafts.basic_info[0].values["custom.keep"]).toBe("x");
    expect(drafts.summary).toHaveLength(1);
    expect(drafts.summary[0].entryId).toBeNull();
    expect(drafts.summary[0].key).toBe("draft-1");
    expect(drafts.skills).toEqual([]);
    expect(drafts["custom:abc"]).toBeUndefined();
  });

  it("counts filled fields, dirty drafts and the latest saved timestamp", () => {
    const records: ProfileEntryRecord[] = [
      record({
        id: 1,
        entryId: "e1",
        sectionKey: "basic_info",
        values: { "basic_info.name": "Ada", "basic_info.email": "a@example.com" },
      }),
      record({
        id: 2,
        entryId: "e2",
        sectionKey: "educations",
        sortOrder: 0,
        updatedAt: "2026-12-28 13:00:00",
        values: { "educations.school": "S", "educations.major": "M" },
      }),
      record({
        id: 3,
        entryId: "e3",
        sectionKey: "educations",
        sortOrder: 1,
        updatedAt: "2026-12-28 14:00:00",
        values: { "educations.school": "S2" },
      }),
    ];
    const drafts = buildSectionDrafts(records, () => "draft-1");
    expect(countFilledFields(section("basic_info"), drafts.basic_info)).toBe(2);
    expect(countFilledFields(section("educations"), drafts.educations)).toBe(3);
    expect(countFilledFields(section("skills"), drafts.skills)).toBe(0);
    expect(totalFilledFields(drafts)).toBe(5);
    expect(countDirtyDrafts(drafts)).toBe(0);
    expect(latestUpdatedAt(drafts.educations)).toBe("2026-12-28 14:00:00");
    drafts.educations[1].values["educations.school"] = "S2 changed";
    expect(countDirtyDrafts(drafts)).toBe(1);
    drafts.summary[0].values["summary.content"] = "Intro";
    expect(totalFilledFields(drafts)).toBe(6);
    expect(countDirtyDrafts(drafts)).toBe(2);
  });

  it("removes a key from a failure map without mutating the original", () => {
    const original = { a: 1, b: 2 };
    expect(withoutKey(original, "a")).toEqual({ b: 2 });
    expect(original).toEqual({ a: 1, b: 2 });
  });
});

describe("profile field value and photo rules", () => {
  it("submits only built-in field ids so imported extra keys stay untouched", () => {
    const basic = section("basic_info");
    const photo = "data:image/png;base64,iVBORw0KGgo=";
    const picked = pickSectionValues(basic, {
      "basic_info.name": "Ada",
      "basic_info.photo": photo,
      "custom.extra": "keep me out of inserts",
      "educations.school": "wrong section",
    });
    expect(picked).toEqual({ "basic_info.name": "Ada", "basic_info.photo": photo });
  });

  it("validates photo type, emptiness and the 2MB limit", () => {
    expect(MAX_PROFILE_PHOTO_BYTES).toBe(2 * 1024 * 1024);
    expect(validatePhotoFile({ type: "image/png", size: 10 })).toBeNull();
    expect(validatePhotoFile({ type: "image/jpeg", size: MAX_PROFILE_PHOTO_BYTES })).toBeNull();
    expect(validatePhotoFile({ type: "image/webp", size: 10 })).toBeNull();
    expect(validatePhotoFile({ type: "image/gif", size: 10 })).toBe("type");
    expect(validatePhotoFile({ type: "", size: 10 })).toBe("type");
    expect(validatePhotoFile({ type: "image/png", size: 0 })).toBe("empty");
    expect(validatePhotoFile({ type: "image/png", size: MAX_PROFILE_PHOTO_BYTES + 1 })).toBe(
      "size",
    );
  });

  it("previews only base64 JPEG/PNG/WebP data URLs, never desktop references or other images", () => {
    expect(isPreviewablePhoto("data:image/png;base64,iVBORw0KGgo=")).toBe(true);
    expect(isPreviewablePhoto("data:image/jpeg;base64,/9j/4AAQ")).toBe(true);
    expect(isPreviewablePhoto("data:image/webp;base64,UklGRg==")).toBe(true);
    expect(isPreviewablePhoto("profile_photo:12")).toBe(false);
    expect(isPreviewablePhoto("data:image/gif;base64,R0lGOD")).toBe(false);
    expect(isPreviewablePhoto("")).toBe(false);
    expect(isPreviewablePhoto(null)).toBe(false);
  });
});
