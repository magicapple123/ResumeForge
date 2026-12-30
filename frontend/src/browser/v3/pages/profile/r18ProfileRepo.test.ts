// SPDX-License-Identifier: Apache-2.0
/** R18 profile storage: field hide preferences, multi-entry reorder and draft helpers. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PROFILE_SECTION_BY_KEY } from "../../../core/contract";
import {
  deleteProfileEntry,
  listProfileEntries,
  reorderProfileEntries,
  saveProfileEntries,
  setProfileFieldHidden,
} from "../../../features/profile/repository";
import { loadHiddenProfileFieldIds } from "../../../domain/profileEntries";
import { closeConnection, openWorkspace, type Workspace } from "../../../test/env";
import { draftsFor, hiddenSectionFields, moveDraft, visibleSectionFields } from "./profileDrafts";

let ws: Workspace;
let db: Workspace["db"];

beforeAll(async () => {
  ws = await openWorkspace();
  db = ws.db;
}, 60000);

afterAll(() => {
  if (ws) closeConnection(ws);
});

beforeEach(async () => {
  await db.run("DELETE FROM profile_entry");
  await db.run("DELETE FROM profile_field_preference");
});

const educations = PROFILE_SECTION_BY_KEY.get("educations")!;
const basicInfo = PROFILE_SECTION_BY_KEY.get("basic_info")!;

describe("R18 profile field preferences", () => {
  it("persists hide/restore in profile_field_preference and bumps revision in place", async () => {
    await expect(
      setProfileFieldHidden(db, "educations", "educations.gpa", true),
    ).resolves.toBeUndefined();
    await expect(loadHiddenProfileFieldIds(db)).resolves.toEqual(new Set(["educations.gpa"]));

    let row = await db.get<{ hidden: number; revision: number }>(
      "SELECT hidden, revision FROM profile_field_preference WHERE field_id = ?",
      ["educations.gpa"],
    );
    expect(row).toEqual({ hidden: 1, revision: 1 });

    await setProfileFieldHidden(db, "educations", "educations.gpa", false);
    await expect(loadHiddenProfileFieldIds(db)).resolves.toEqual(new Set());
    row = await db.get<{ hidden: number; revision: number }>(
      "SELECT hidden, revision FROM profile_field_preference WHERE field_id = ?",
      ["educations.gpa"],
    );
    expect(row).toEqual({ hidden: 0, revision: 2 });
    const count = await db.get<{ total: number }>(
      "SELECT COUNT(*) AS total FROM profile_field_preference",
    );
    expect(Number(count?.total)).toBe(1);

    await setProfileFieldHidden(db, "basic_info", "basic_info.phone", true);
    await expect(loadHiddenProfileFieldIds(db)).resolves.toEqual(new Set(["basic_info.phone"]));
  });

  it("rejects unknown sections and fields", async () => {
    await expect(setProfileFieldHidden(db, "nope", "nope.x", true)).rejects.toThrow(
      "profile_section_unknown",
    );
    await expect(
      setProfileFieldHidden(db, "educations", "educations.not_a_field", true),
    ).rejects.toThrow("profile_field_unknown");
  });
});

describe("R18 multi-entry reorder", () => {
  it("rewrites sort_order for the exact active entry set under the unique index", async () => {
    const saved = await saveProfileEntries(db, "educations", [
      { values: { "educations.school": "甲大学" } }, // i18n-ok: 测试夹具数据
      { values: { "educations.school": "乙大学" } }, // i18n-ok: 测试夹具数据
      { values: { "educations.school": "丙大学" } }, // i18n-ok: 测试夹具数据
    ]);
    const [first, second, third] = saved.map((entry) => entry.entryId);

    await reorderProfileEntries(db, "educations", [third, first, second]);
    let schools = (await listProfileEntries(db)).map((entry) => entry.values["educations.school"]);
    expect(schools).toEqual(["丙大学", "甲大学", "乙大学"]); // i18n-ok: 测试夹具数据

    // Deleting a row leaves a gap; a later reorder still lands on 0..n-1.
    await deleteProfileEntry(db, "educations", first);
    await reorderProfileEntries(db, "educations", [second, third]);
    const rows = (await listProfileEntries(db)).filter(
      (entry) => entry.sectionKey === "educations",
    );
    expect(rows.map((entry) => entry.sortOrder)).toEqual([0, 1]);
    schools = rows.map((entry) => entry.values["educations.school"]);
    expect(schools).toEqual(["乙大学", "丙大学"]); // i18n-ok: 测试夹具数据
  });

  it("refuses duplicates, mismatched sets and singleton sections", async () => {
    const saved = await saveProfileEntries(db, "educations", [
      { values: { "educations.school": "甲大学" } }, // i18n-ok: 测试夹具数据
      { values: { "educations.school": "乙大学" } }, // i18n-ok: 测试夹具数据
    ]);
    const [first, second] = saved.map((entry) => entry.entryId);
    await expect(reorderProfileEntries(db, "educations", [first, first])).rejects.toThrow(
      "profile_reorder_duplicate",
    );
    await expect(reorderProfileEntries(db, "educations", [first])).rejects.toThrow(
      "profile_reorder_mismatch",
    );
    await expect(reorderProfileEntries(db, "educations", [first, "missing"])).rejects.toThrow(
      "profile_reorder_mismatch",
    );
    await expect(reorderProfileEntries(db, "basic_info", [first])).rejects.toThrow(
      "profile_reorder_singleton",
    );
    await expect(reorderProfileEntries(db, "unknown", [second])).rejects.toThrow(
      "profile_section_unknown",
    );
    // Failed attempts must leave the stored order untouched.
    const schools = (await listProfileEntries(db)).map(
      (entry) => entry.values["educations.school"],
    );
    expect(schools).toEqual(["甲大学", "乙大学"]); // i18n-ok: 测试夹具数据
  });
});

describe("R18 profile draft helpers", () => {
  it("moves drafts in bounds and returns the same array otherwise", () => {
    const drafts = draftsFor(
      educations,
      [
        {
          id: 1,
          entryId: "a",
          sectionKey: "educations",
          sortOrder: 0,
          values: {},
          revision: 1,
          updatedAt: null,
        },
        {
          id: 2,
          entryId: "b",
          sectionKey: "educations",
          sortOrder: 1,
          values: {},
          revision: 1,
          updatedAt: null,
        },
        {
          id: 3,
          entryId: "c",
          sectionKey: "educations",
          sortOrder: 2,
          values: {},
          revision: 1,
          updatedAt: null,
        },
      ],
      { n: 0 },
    );
    const moved = moveDraft(drafts, 0, 1);
    expect(moved.map((draft) => draft.entryId)).toEqual(["b", "a", "c"]);
    expect(moveDraft(drafts, 0, -1)).toBe(drafts);
    expect(moveDraft(drafts, 2, 1)).toBe(drafts);
    expect(drafts.map((draft) => draft.entryId)).toEqual(["a", "b", "c"]);
  });

  it("splits visible and hidden fields by preference, accepting qualified ids", () => {
    const hidden = new Set(["educations.major", "educations.gpa"]);
    expect(hiddenSectionFields(educations, hidden).map((field) => field.fieldId)).toEqual([
      "educations.major",
      "educations.gpa",
    ]);
    const visible = visibleSectionFields(educations, hidden).map((field) => field.fieldId);
    expect(visible).not.toContain("educations.major");
    expect(visible).toContain("educations.school");
    expect(visible).toHaveLength(educations.fields.length - 2);
    expect(visibleSectionFields(basicInfo, new Set()).length).toBe(basicInfo.fields.length);
  });
});
