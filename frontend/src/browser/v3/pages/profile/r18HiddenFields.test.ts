// SPDX-License-Identifier: Apache-2.0
/** R18 hidden-field sentinel: hidden profile values never reach resume content or AI prompts. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildAiWorkflowInput, isAiInputReady } from "../../../domain/aiContext";
import {
  buildProfileAiText,
  loadHiddenProfileFieldIds,
  stripHiddenProfileFields,
  type ProfileEntryRow,
} from "../../../domain/profileEntries";
import { buildResumeDocumentFromProfile, resumeAiText } from "../../../domain/resumeDocument";
import { listAiProfileRows } from "../../../features/ai/aiRepository";
import { saveProfileEntries, setProfileFieldHidden } from "../../../features/profile/repository";
import { createResumeFromProfile } from "../../../features/resumes/repository";
import { closeConnection, openWorkspace, type Workspace } from "../../../test/env";
import { loadProfileRows, sourceWork } from "../resumes/workbenchSource";

const PHONE = "HIDDEN_PHONE_SENTINEL_13800000000";
const MAJOR = "HIDDEN_MAJOR_SENTINEL_量子力学";
const VISIBLE = "VISIBLE_DESC_SENTINEL_负责核心组件";
const SCHOOL = "甲大学";

const HIDDEN = new Set(["basic_info.phone", "educations.major"]);

function rawRows(): ProfileEntryRow[] {
  return [
    {
      id: 1,
      entry_id: "b1",
      section_key: "basic_info",
      sort_order: 0,
      values: JSON.stringify({
        "basic_info.name": "张三",
        "basic_info.phone": PHONE,
        "basic_info.email": "zhang@example.com",
        "basic_info.city": "杭州",
      }),
    },
    {
      id: 2,
      entry_id: "e1",
      section_key: "educations",
      sort_order: 0,
      values: JSON.stringify({
        "educations.school": SCHOOL,
        "educations.major": MAJOR,
        "educations.achievements": VISIBLE,
      }),
    },
  ];
}

describe("R18 stripHiddenProfileFields", () => {
  it("removes hidden keys while keeping visible values and the original rows intact", () => {
    const rows = rawRows();
    const stripped = stripHiddenProfileFields(rows, HIDDEN);
    const basic = JSON.parse(String(stripped[0].values)) as Record<string, string>;
    expect(basic["basic_info.phone"]).toBeUndefined();
    expect(basic["basic_info.name"]).toBe("张三");
    expect(basic["basic_info.email"]).toBe("zhang@example.com");
    const edu = JSON.parse(String(stripped[1].values)) as Record<string, string>;
    expect(edu["educations.major"]).toBeUndefined();
    expect(edu["educations.school"]).toBe(SCHOOL);
    expect(edu["educations.achievements"]).toBe(VISIBLE);
    // Stored rows are untouched (hiding is a projection, not a delete).
    expect(String(rows[0].values)).toContain(PHONE);
    expect(JSON.stringify(rows)).toContain(MAJOR);
  });

  it("returns the same row when nothing is hidden and matches short stored keys", () => {
    const plain: ProfileEntryRow = {
      id: 3,
      entry_id: "e2",
      section_key: "educations",
      sort_order: 1,
      values: JSON.stringify({ "educations.school": SCHOOL }),
    };
    expect(stripHiddenProfileFields([plain], HIDDEN)[0]).toBe(plain);
    expect(stripHiddenProfileFields([plain], new Set())[0]).toBe(plain);
    const shortKey: ProfileEntryRow = {
      id: 4,
      entry_id: "b2",
      section_key: "basic_info",
      sort_order: 0,
      values: JSON.stringify({ phone: PHONE, name: "李四" }),
    };
    const stripped = stripHiddenProfileFields([shortKey], HIDDEN);
    expect(JSON.parse(String(stripped[0].values))).toEqual({ name: "李四" });
  });
});

describe("R18 hidden values never leak into resume content or prompts", () => {
  it("keeps hidden fields out of the built resume document and its AI text", () => {
    const rows = stripHiddenProfileFields(rawRows(), HIDDEN);
    const doc = buildResumeDocumentFromProfile({ entries: rows, language: "zh-CN" });
    const json = JSON.stringify(doc);
    expect(json).not.toContain(PHONE);
    expect(json).not.toContain(MAJOR);
    expect(json).toContain(VISIBLE);
    expect(json).toContain(SCHOOL);
    expect(json).toContain("张三");
    const aiText = resumeAiText(doc);
    expect(aiText).not.toContain(PHONE);
    expect(aiText).not.toContain(MAJOR);
    expect(aiText).toContain(VISIBLE);
  });

  it("excludes hidden profile fields from the profile AI text and workflow prompt", () => {
    const text = buildProfileAiText(rawRows(), HIDDEN);
    expect(text).not.toContain(PHONE);
    expect(text).not.toContain(MAJOR);
    expect(text).toContain(SCHOOL);
    expect(text).toContain(VISIBLE);

    const input = buildAiWorkflowInput({
      workflow: "resume_generate",
      job: { title: "前端工程师" },
      profileRows: rawRows(),
      hiddenProfileFields: HIDDEN,
    });
    expect(input.profileText).not.toContain(PHONE);
    expect(input.profileText).not.toContain(MAJOR);
    expect(input.profileText).toContain(VISIBLE);
    expect(isAiInputReady("resume_generate", input)).toBe(true);
  });
});

describe("R18 loaders honour profile_field_preference.hidden", () => {
  let ws: Workspace;
  let db: Workspace["db"];

  beforeAll(async () => {
    ws = await openWorkspace();
    db = ws.db;
    const basic = await saveProfileEntries(db, "basic_info", [
      {
        values: {
          "basic_info.name": "张三",
          "basic_info.phone": PHONE,
          "basic_info.email": "zhang@example.com",
          "basic_info.city": "杭州",
        },
      },
    ]);
    await saveProfileEntries(db, "educations", [
      {
        values: {
          "educations.school": SCHOOL,
          "educations.major": MAJOR,
          "educations.achievements": VISIBLE,
        },
      },
    ]);
    await saveProfileEntries(db, "summary", [{ values: { "summary.content": "VISIBLE_SUMMARY" } }]);
    expect(basic).toHaveLength(1);
    await setProfileFieldHidden(db, "basic_info", "basic_info.phone", true);
    await setProfileFieldHidden(db, "educations", "educations.major", true);
  }, 60000);

  afterAll(() => {
    if (ws) closeConnection(ws);
  });

  beforeEach(async () => {
    // Only remove resumes between cases; profile + preferences stay seeded for the block.
    await db.run("DELETE FROM resume_record");
  });

  it("drops hidden fields in workbenchSource rows and the fill source document", async () => {
    const hidden = await loadHiddenProfileFieldIds(db);
    expect(hidden.has("basic_info.phone")).toBe(true);
    const rows = await loadProfileRows(db);
    const rowsJson = JSON.stringify(rows);
    expect(rowsJson).not.toContain(PHONE);
    expect(rowsJson).not.toContain(MAJOR);
    expect(rowsJson).toContain(VISIBLE);

    const source = sourceWork(rows);
    const docJson = JSON.stringify(source.doc);
    expect(docJson).not.toContain(PHONE);
    expect(docJson).not.toContain(MAJOR);
    expect(docJson).toContain(VISIBLE);
    expect(docJson).toContain("zhang@example.com");

    // Hidden values stay stored in profile_entry for the profile page.
    const stored = await db.get<{ values: string }>(
      'SELECT "values" AS "values" FROM profile_entry WHERE section_key = ?',
      ["basic_info"],
    );
    expect(String(stored?.values)).toContain(PHONE);
  });

  it("drops hidden fields in AI profile rows", async () => {
    const rows = await listAiProfileRows(db);
    const json = JSON.stringify(rows);
    expect(json).not.toContain(PHONE);
    expect(json).not.toContain(MAJOR);
    expect(json).toContain(VISIBLE);
    expect(json).toContain("VISIBLE_SUMMARY");
  });

  it("drops hidden fields when the legacy resumes repository builds a resume from profile", async () => {
    const created = await createResumeFromProfile(db, {
      title: "资料简历",
      template: "classic",
      language: "zh-CN",
    });
    const row = await db.get<{ content: string }>(
      "SELECT content FROM resume_record WHERE id = ?",
      [created.id],
    );
    const content = String(row?.content ?? "");
    expect(content).not.toContain(PHONE);
    expect(content).not.toContain(MAJOR);
    expect(content).toContain(VISIBLE);
    expect(content).toContain(SCHOOL);
  });
});
