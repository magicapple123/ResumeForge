// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { QUESTION_BANK_TYPES } from "../../../../types/interview";
import { parseResumeDocument } from "../../../domain/resumeDocument";
import {
  createGeneratedResume,
  listAiJobs,
  listAiProfileRows,
  listAiResumes,
  saveInterviewPrepRecord,
  toQuestionBankGroups,
  updatePolishedField,
} from "../aiRepository";
import type { BrowserDatabasePort } from "../../../platform/contracts";
import type { InterviewPrepResult, ResumeGenerationResult } from "../../../core/ai/types";
import { FakeAiDb } from "./aiTestUtils";

function dbPort(db: FakeAiDb): BrowserDatabasePort {
  return db as unknown as BrowserDatabasePort;
}

const GENERATED: ResumeGenerationResult = {
  title: "Backend Resume",
  summary: "Engineer focused on reliable APIs",
  experience: [
    { company: "Acme", role: "Backend Engineer", bullets: ["Built APIs", "Led reviews"] },
  ],
  projects: [{ name: "Atlas", bullets: ["Designed schema"] }],
  skills: ["TypeScript", "SQL"],
};

const PREP_RESULT: InterviewPrepResult = {
  groups: [
    {
      type: QUESTION_BANK_TYPES[0],
      questions: [{ question: "Explain HTTP", purpose: "Basics", answerHint: "Lifecycle" }],
    },
  ],
  checklist: ["Bring resume"],
};

describe("option loading", () => {
  it("maps jobs without note images or source URLs", async () => {
    const db = new FakeAiDb({
      jobs: [
        {
          id: 3,
          title: " Backend ",
          company: "Acme",
          description: " JD ",
          requirements: "SQL",
          additional_info: "Remote",
        },
      ],
    });
    expect(await listAiJobs(dbPort(db))).toEqual([
      {
        id: 3,
        title: "Backend",
        company: "Acme",
        description: "JD",
        requirements: "SQL",
        additional_info: "Remote",
      },
    ]);
  });

  it("parses stored resume content and stringifies profile values", async () => {
    const db = new FakeAiDb({
      resumes: [{ id: 4, title: "Main", content: JSON.stringify({ version: 2, sections: [] }) }],
      profiles: [
        {
          id: 1,
          entry_id: "e1",
          section_key: "skills",
          sort_order: 0,
          values: { "skills.name": "SQL" },
          revision: 1,
          deleted_at: null,
        },
      ],
    });
    const resumes = await listAiResumes(dbPort(db));
    expect(resumes[0]).toMatchObject({ id: 4, title: "Main" });
    expect(resumes[0].content).toEqual({ version: 2, sections: [] });
    const rows = await listAiProfileRows(dbPort(db));
    expect(rows[0].values).toBe(JSON.stringify({ "skills.name": "SQL" }));
  });
});

describe("createGeneratedResume", () => {
  it("inserts a v2 resume with generated sections and job/model metadata", async () => {
    const db = new FakeAiDb({ jobs: [{ id: 7, title: "Backend Engineer", company: "Acme" }] });
    const created = await createGeneratedResume(dbPort(db), {
      title: "  Backend Resume  ",
      jobId: 7,
      generated: GENERATED,
      profileRows: [],
      language: "zh-CN",
      model: "deepseek-flash",
      instructions: " Focus on APIs ",
      now: new Date("2026-02-03T04:05:06.000Z"),
    });
    expect(created.title).toBe("Backend Resume");
    const row = db.resumes.find((resume) => resume.id === created.id);
    expect(row).toMatchObject({
      title: "Backend Resume",
      jobId: 7,
      jobTitle: "Backend Engineer",
      company: "Acme",
      model: "deepseek-flash",
      language: "zh-CN",
      customInstruction: "Focus on APIs",
      updatedAt: "2026-02-03 04:05:06",
      draft: 0,
    });
    const doc = parseResumeDocument(row?.content);
    expect(doc).not.toBeNull();
    const sectionKeys = doc?.sections.map((section) => section.key) ?? [];
    expect(sectionKeys).toContain("summary");
    expect(sectionKeys).toContain("experiences");
    expect(sectionKeys).toContain("projects");
    expect(sectionKeys).toContain("skills");
    const serialized = JSON.stringify(doc);
    expect(serialized).toContain("Engineer focused on reliable APIs");
    expect(serialized).toContain("Built APIs");
    expect(serialized).toContain("Atlas");
    expect(serialized).toContain("TypeScript");
    // No name/contact/photo is generated into the document.
    expect(serialized).not.toContain("phone");
    expect(serialized).not.toContain("photo");
  });

  it("drops a missing job instead of failing the insert and rejects empty titles", async () => {
    const db = new FakeAiDb();
    const created = await createGeneratedResume(dbPort(db), {
      title: "Fallback title",
      jobId: 99,
      generated: GENERATED,
      profileRows: [],
      language: "en-US",
      model: "",
    });
    const row = db.resumes.find((resume) => resume.id === created.id);
    expect(row).toMatchObject({ jobId: null, jobTitle: "", company: "", language: "en-US" });
    await expect(
      createGeneratedResume(dbPort(db), {
        title: "   ",
        jobId: null,
        generated: GENERATED,
        profileRows: [],
        language: "zh-CN",
        model: "m",
      }),
    ).rejects.toThrow();
  });

  it("can create a resume from generated output alone and then polish a field", async () => {
    const db = new FakeAiDb();
    const created = await createGeneratedResume(dbPort(db), {
      title: "Generated",
      jobId: null,
      generated: GENERATED,
      profileRows: [],
      language: "zh-CN",
      model: "m",
    });
    const row = db.resumes.find((resume) => resume.id === created.id);
    const docBefore = parseResumeDocument(row?.content);
    expect(docBefore).not.toBeNull();
    const summaryItem = docBefore!.sections[0].entries[0].items[0];
    const expectedValue = summaryItem.kind === "text" ? summaryItem.text : "";
    expect(expectedValue.length).toBeGreaterThan(0);
    const ref = { sectionIndex: 0, entryIndex: 0, itemIndex: 0 };
    const ok = await updatePolishedField(dbPort(db), {
      resumeId: created.id,
      ref,
      expectedValue,
      polished: "Polished summary",
    });
    expect(ok).toEqual({ ok: true, revision: 1 });
    const docAfter = parseResumeDocument(row?.content);
    const itemAfter = docAfter!.sections[0].entries[0].items[0];
    expect(itemAfter.kind === "text" ? itemAfter.text : "").toBe("Polished summary");
  });
});

describe("updatePolishedField guards", () => {
  async function seeded() {
    const db = new FakeAiDb();
    const created = await createGeneratedResume(dbPort(db), {
      title: "Polish target",
      jobId: null,
      generated: GENERATED,
      profileRows: [],
      language: "zh-CN",
      model: "m",
    });
    const row = db.resumes.find((resume) => resume.id === created.id)!;
    const doc = parseResumeDocument(row.content)!;
    const item = doc.sections[0].entries[0].items[0];
    const expectedValue = item.kind === "text" ? item.text : "";
    return {
      db,
      resumeId: created.id,
      ref: { sectionIndex: 0, entryIndex: 0, itemIndex: 0 },
      expectedValue,
    };
  }

  it("refuses when the target field value changed, the ref is stale, or the resume is missing", async () => {
    const { db, resumeId, ref, expectedValue } = await seeded();
    expect(
      await updatePolishedField(dbPort(db), {
        resumeId,
        ref,
        expectedValue: "something else",
        polished: "X",
      }),
    ).toEqual({ ok: false, reason: "ai.polish.changed" });
    expect(
      await updatePolishedField(dbPort(db), {
        resumeId,
        ref: { sectionIndex: 9, entryIndex: 0, itemIndex: 0 },
        expectedValue,
        polished: "X",
      }),
    ).toEqual({ ok: false, reason: "ai.polish.stale" });
    expect(
      await updatePolishedField(dbPort(db), { resumeId: 999, ref, expectedValue, polished: "X" }),
    ).toEqual({ ok: false, reason: "ai.polish.notFound" });
  });

  it("refuses a non-v2 resume document", async () => {
    const db = new FakeAiDb({ resumes: [{ id: 5, title: "Legacy", content: { old: true } }] });
    const result = await updatePolishedField(dbPort(db), {
      resumeId: 5,
      ref: { sectionIndex: 0, entryIndex: 0, itemIndex: 0 },
      expectedValue: "x",
      polished: "y",
    });
    expect(result).toEqual({ ok: false, reason: "ai.polish.invalidDocument" });
  });
});

describe("saveInterviewPrepRecord", () => {
  it("stores protocol answer_hint groups and the actual model name", async () => {
    const db = new FakeAiDb();
    const id = await saveInterviewPrepRecord(dbPort(db), {
      jobId: 3,
      jobTitle: "Backend Engineer",
      company: "Acme",
      resumeId: 4,
      resumeTitle: "Main resume",
      result: PREP_RESULT,
      model: " deepseek-flash ",
      now: new Date("2026-02-03T04:05:06.000Z"),
    });
    expect(id).toBe(1);
    expect(db.prepRows[0]).toMatchObject({
      id: 1,
      job_id: 3,
      job_title: "Backend Engineer",
      company: "Acme",
      resume_id: 4,
      resume_title: "Main resume",
      model: "deepseek-flash",
      created_at: "2026-02-03 04:05:06",
      updated_at: "2026-02-03 04:05:06",
    });
    expect(db.prepRows[0].groups).toEqual([
      {
        type: QUESTION_BANK_TYPES[0],
        questions: [{ question: "Explain HTTP", purpose: "Basics", answer_hint: "Lifecycle" }],
      },
    ]);
  });

  it("falls back to manual when the model is empty", async () => {
    const db = new FakeAiDb();
    await saveInterviewPrepRecord(dbPort(db), {
      jobId: null,
      jobTitle: "",
      company: "",
      resumeId: null,
      resumeTitle: "",
      result: PREP_RESULT,
      model: "   ",
    });
    expect(db.prepRows[0].model).toBe("manual");
  });

  it("maps answerHint to answer_hint without losing checklist-independent groups", () => {
    expect(toQuestionBankGroups(PREP_RESULT)).toEqual([
      {
        type: QUESTION_BANK_TYPES[0],
        questions: [{ question: "Explain HTTP", purpose: "Basics", answer_hint: "Lifecycle" }],
      },
    ]);
  });
});
