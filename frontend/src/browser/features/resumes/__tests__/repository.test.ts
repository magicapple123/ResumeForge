// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BrowserResumeDocument } from "../../../domain/resumeDocument";
import {
  createResumeFromProfile,
  getResume,
  listJobOptions,
  listResumes,
  restoreResume,
  softDeleteResume,
  updateResume,
} from "../repository";
import { formatResumeTime, parseSqlUtc, sqlUtcNow } from "../resumeTime";
import { resumeAiGeneratePath, resumeAiPolishPath } from "../resumeLinks";
import {
  createResumeTestDb,
  insertLegacyResume,
  readResume,
  seedDefaultProfile,
  seedJob,
  type ResumeTestDb,
} from "./resumeTestDb";

let harness: ResumeTestDb | null = null;

function minimalDoc(): BrowserResumeDocument {
  return { version: 2, language: "zh-CN", header: { items: [], contact_breaks: [] }, sections: [] };
}

async function activeIds(query?: string): Promise<number[]> {
  if (!harness) throw new Error("harness missing");
  const rows = await listResumes(harness.db, { view: "active", query });
  return rows.map((row) => row.id);
}

afterEach(() => {
  vi.useRealTimers();
  harness?.close();
  harness = null;
});

describe("resumes repository", () => {
  it("creates a record with every NOT NULL column populated and a v2 document from the profile", async () => {
    harness = await createResumeTestDb();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-28T13:42:30Z"));
    seedJob(harness, { id: 7, title: "Backend Engineer", company: "Acme" });
    seedDefaultProfile(harness);

    const created = await createResumeFromProfile(harness.db, {
      title: "  Ada Backend  ",
      jobId: 7,
      template: "modern",
      language: "en-US",
      note: "  tailored  ",
    });
    expect(created).toEqual({ id: 1, title: "Ada Backend" });

    const row = readResume(harness, 1) as Record<string, unknown>;
    expect(row).toMatchObject({
      id: 1,
      title: "Ada Backend",
      job_id: 7,
      job_title: "Backend Engineer",
      company: "Acme",
      warnings: "[]",
      source: "manual",
      favorite: 0,
      favorited_at: null,
      favorited_at_estimated: 0,
      draft: 0,
      revision: 0,
      document_mode: "resume",
      document_version: 2,
      model: "",
      tone: "standard",
      enhancement_enabled: 0,
      enhancement_level: "balanced",
      template: "modern",
      format_name: "",
      format_config: "{}",
      page_limit: 1,
      font_scale: "standard",
      language: "en-US",
      custom_instruction: "",
      note: "tailored",
      parse_error: "",
      coverage_notes: "[]",
      fact_annotations: "[]",
      rationale: "",
      created_at: "2026-12-28 13:42:30",
      updated_at: "2026-12-28 13:42:30",
      deleted_at: null,
      parent_revision_id: null,
      context_snapshot: null,
    });
    expect(Object.keys(row)).toHaveLength(36);

    const doc = JSON.parse(String(row.content)) as BrowserResumeDocument;
    expect(doc.version).toBe(2);
    expect(doc.language).toBe("en-US");
    expect(
      doc.header.items.some((item) => item.placement === "name" && item.value === "Ada Lovelace"),
    ).toBe(true);
    expect(
      doc.header.items.some(
        (item) => item.placement === "photo" && item.value.startsWith("data:image/png"),
      ),
    ).toBe(true);
    expect(doc.sections.map((section) => section.key)).toEqual([
      "summary",
      "experiences",
      "skills",
    ]);
    const experiences = doc.sections.find((section) => section.key === "experiences");
    expect(
      experiences?.entries[0]?.items.some(
        (item) => item.kind === "text" && item.text === "Built the difference engine pipeline",
      ),
    ).toBe(true);
    expect(doc.sections.find((section) => section.key === "skills")?.kind).toBe("inline");

    const listed = await listResumes(harness.db, { view: "active" });
    expect(listed).toHaveLength(1);
    expect(listed[0].document?.version).toBe(2);
    expect(listed[0].jobTitle).toBe("Backend Engineer");
    expect(listed[0].updatedAt).toBe("2026-12-28 13:42:30");
  });

  it("lists active records newest first, searches literal text, hides drafts and handles trash", async () => {
    harness = await createResumeTestDb();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-28T10:00:00Z"));
    seedJob(harness, { id: 7, title: "Backend Engineer", company: "Acme" });
    seedJob(harness, { id: 8, title: "Product Designer", company: "Globex" });
    seedDefaultProfile(harness);

    const a = await createResumeFromProfile(harness.db, {
      title: "100% Backend",
      jobId: 7,
      template: "classic",
      language: "zh-CN",
      note: "referral",
    });
    vi.setSystemTime(new Date("2026-12-28T10:00:05Z"));
    const b = await createResumeFromProfile(harness.db, {
      title: "Design 100X",
      jobId: 8,
      template: "classic",
      language: "zh-CN",
      note: "backend_lead",
    });
    vi.setSystemTime(new Date("2026-12-28T10:00:10Z"));
    const c = await createResumeFromProfile(harness.db, {
      title: "Backend Intern",
      jobId: null,
      template: "classic",
      language: "zh-CN",
      note: "note-search-token",
    });
    insertLegacyResume(harness, {
      title: "Draft hidden",
      content: "{}",
      draft: true,
      updatedAt: "2026-12-28 10:00:20",
    });

    expect(await activeIds()).toEqual([c.id, b.id, a.id]);
    expect(await activeIds("100%")).toEqual([a.id]);
    expect(await activeIds("backend_lead")).toEqual([b.id]);
    expect(await activeIds("acme")).toEqual([a.id]);
    expect(await activeIds("engineer")).toEqual([a.id]);
    expect(await activeIds("note-search-token")).toEqual([c.id]);
    expect(await activeIds("100_")).toEqual([]);

    vi.setSystemTime(new Date("2026-12-28T11:00:00Z"));
    expect(await softDeleteResume(harness.db, a.id)).toBe(true);
    const deletedRow = readResume(harness, a.id);
    expect(deletedRow?.deleted_at).toBe("2026-12-28 11:00:00");
    expect(deletedRow?.updated_at).toBe("2026-12-28 11:00:00");
    expect(await activeIds()).toEqual([c.id, b.id]);

    const trash = await listResumes(harness.db, { view: "trash" });
    expect(trash.map((row) => row.id)).toEqual([a.id]);
    expect(trash[0].deletedAt).toBe("2026-12-28 11:00:00");
    expect(trash[0].document).not.toBeNull();
    expect(
      (await listResumes(harness.db, { view: "trash", query: "100%" })).map((row) => row.id),
    ).toEqual([a.id]);
    expect((await listResumes(harness.db, { view: "trash", query: "Design" })).length).toBe(0);

    expect(await softDeleteResume(harness.db, a.id)).toBe(false);
    vi.setSystemTime(new Date("2026-12-28T12:00:00Z"));
    expect(await restoreResume(harness.db, a.id)).toBe(true);
    const restored = readResume(harness, a.id);
    expect(restored?.deleted_at).toBeNull();
    expect(restored?.updated_at).toBe("2026-12-28 12:00:00");
    expect(await activeIds()).toEqual([a.id, c.id, b.id]);
    expect((await listResumes(harness.db, { view: "trash" })).length).toBe(0);
    expect(await restoreResume(harness.db, a.id)).toBe(false);
  });

  it("updates metadata and document in one mutate, bumps revision, clears draft and refreshes updated_at", async () => {
    harness = await createResumeTestDb();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-28T10:00:00Z"));
    seedJob(harness, { id: 7, title: "Backend Engineer", company: "Acme" });
    seedDefaultProfile(harness);
    const created = await createResumeFromProfile(harness.db, {
      title: "First",
      jobId: 7,
      template: "classic",
      language: "zh-CN",
    });
    const [record] = await listResumes(harness.db, { view: "active" });
    const doc = record.document as BrowserResumeDocument;
    const experience = doc.sections.find((section) => section.key === "experiences");
    const target = experience?.entries[0]?.items.find((item) => item.kind === "text");
    if (target && target.kind === "text") target.text = "Shipped the engine";
    await harness.db.mutate((tx) =>
      tx.run("UPDATE resume_record SET draft = 1 WHERE id = ?", [created.id]),
    );

    vi.setSystemTime(new Date("2026-12-28T10:05:00Z"));
    const saved = await updateResume(
      harness.db,
      { id: created.id },
      {
        title: "Second",
        jobId: null,
        template: "scholar",
        language: "en-US",
        note: "edited note",
        document: doc,
      },
    );
    expect(saved.revision).toBe(1);
    const row = readResume(harness, created.id) as Record<string, unknown>;
    expect(row.title).toBe("Second");
    expect(row.job_id).toBeNull();
    expect(row.job_title).toBe("");
    expect(row.company).toBe("");
    expect(row.template).toBe("scholar");
    expect(row.language).toBe("en-US");
    expect(row.note).toBe("edited note");
    expect(row.draft).toBe(0);
    expect(row.revision).toBe(1);
    expect(row.updated_at).toBe("2026-12-28 10:05:00");
    const content = JSON.parse(String(row.content)) as BrowserResumeDocument;
    const exp = content.sections.find((section) => section.key === "experiences");
    expect(
      exp?.entries[0]?.items.some(
        (item) => item.kind === "text" && item.text === "Shipped the engine",
      ),
    ).toBe(true);
    expect(
      exp?.entries[0]?.items.some(
        (item) => item.kind === "text" && item.text === "Cut latency by half",
      ),
    ).toBe(true);

    vi.setSystemTime(new Date("2026-12-28T10:06:00Z"));
    const again = await updateResume(
      harness.db,
      { id: created.id },
      {
        title: "Third",
        jobId: 7,
        template: "modern",
        language: "zh-CN",
        note: "",
        document: content,
      },
    );
    expect(again.revision).toBe(2);
    const refreshed = readResume(harness, created.id) as Record<string, unknown>;
    expect(refreshed.job_title).toBe("Backend Engineer");
    expect(refreshed.company).toBe("Acme");
    expect(refreshed.revision).toBe(2);
  });

  it("preserves a legacy template name and non-v2 content untouched", async () => {
    harness = await createResumeTestDb();
    seedDefaultProfile(harness);
    const legacyTemplateId = insertLegacyResume(harness, {
      title: "Legacy template",
      content: JSON.stringify(minimalDoc()),
      template: "technical",
    });
    const [legacyTemplate] = await listResumes(harness.db, {
      view: "active",
      query: "Legacy template",
    });
    expect(legacyTemplate.template).toBe("technical");
    const doc = legacyTemplate.document as BrowserResumeDocument;
    await updateResume(harness.db, legacyTemplate, {
      title: "Legacy template",
      jobId: null,
      template: "technical",
      language: "zh-CN",
      note: "",
      document: doc,
    });
    expect(readResume(harness, legacyTemplateId)?.template).toBe("technical");
    await updateResume(harness.db, legacyTemplate, {
      title: "Legacy template",
      jobId: null,
      template: "classic",
      language: "zh-CN",
      note: "",
      document: doc,
    });
    expect(readResume(harness, legacyTemplateId)?.template).toBe("classic");

    const rawContent = '{ "version": 1, "name": "Legacy Person", "summary": "Old shape" }';
    const oldId = insertLegacyResume(harness, {
      title: "Old resume",
      content: rawContent,
      documentVersion: 1,
      template: "classic",
      language: "zh-CN",
    });
    const [oldRecord] = await listResumes(harness.db, { view: "active", query: "Old resume" });
    expect(oldRecord.document).toBeNull();
    expect(oldRecord.documentVersion).toBe(1);
    expect(oldRecord.rawContent).toEqual({
      version: 1,
      name: "Legacy Person",
      summary: "Old shape",
    });
    const saved = await updateResume(harness.db, oldRecord, {
      title: "Old resume renamed",
      jobId: null,
      template: "classic",
      language: "zh-CN",
      note: "note",
      document: minimalDoc(),
    });
    expect(saved.revision).toBe(1);
    const oldRow = readResume(harness, oldId) as Record<string, unknown>;
    expect(oldRow.content).toBe(rawContent);
    expect(oldRow.document_version).toBe(1);
    expect(oldRow.title).toBe("Old resume renamed");
    expect(oldRow.note).toBe("note");
  });

  it("lists live jobs newest first and drops unknown job references", async () => {
    harness = await createResumeTestDb();
    seedJob(harness, {
      id: 7,
      title: "Newest",
      company: "A",
      updatedAt: "2026-12-28 09:00:00",
    });
    seedJob(harness, {
      id: 8,
      title: "Older",
      company: "B",
      updatedAt: "2026-12-28 08:00:00",
    });
    seedJob(harness, {
      id: 9,
      title: "Gone",
      company: "C",
      updatedAt: "2026-12-28 10:00:00",
      deletedAt: "2026-12-28 10:30:00",
    });
    expect((await listJobOptions(harness.db)).map((job) => job.id)).toEqual([7, 8]);
    seedDefaultProfile(harness);
    const created = await createResumeFromProfile(harness.db, {
      title: "No job",
      jobId: 999,
      template: "classic",
      language: "zh-CN",
    });
    const row = readResume(harness, created.id) as Record<string, unknown>;
    expect(row.job_id).toBeNull();
    expect(row.job_title).toBe("");
    expect(row.company).toBe("");
  });

  it("loads a single resume by id for deep links and ignores missing or malformed ids", async () => {
    harness = await createResumeTestDb();
    seedDefaultProfile(harness);
    const created = await createResumeFromProfile(harness.db, {
      title: "Linked resume",
      jobId: null,
      template: "modern",
      language: "zh-CN",
      note: "deep-link",
    });
    const row = await getResume(harness.db, created.id);
    expect(row?.title).toBe("Linked resume");
    expect(row?.jobTitle).toBe("");
    expect(row?.deletedAt).toBeNull();
    expect(await getResume(harness.db, 999)).toBeNull();
    expect(await getResume(harness.db, 0)).toBeNull();
    expect(await getResume(harness.db, -3)).toBeNull();
  });
});

describe("resume time and AI links", () => {
  it("writes SQL UTC timestamps without T or Z and parses them back as UTC", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-28T13:42:30Z"));
    expect(sqlUtcNow()).toBe("2026-12-28 13:42:30");
    expect(parseSqlUtc("2026-12-28 13:42:30")?.toISOString()).toBe("2026-12-28T13:42:30.000Z");
    expect(parseSqlUtc("2026-12-28 13:42:30.250000")?.toISOString()).toBe(
      "2026-12-28T13:42:30.250Z",
    );
    expect(parseSqlUtc("not a date")).toBeNull();
    expect(formatResumeTime("2026-12-28 13:42:30")).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(formatResumeTime("")).toBe("");
  });

  it("builds the AI workspace links with workflow and optional job/resume ids", () => {
    expect(resumeAiGeneratePath()).toBe("/ai?workflow=resume_generate");
    expect(resumeAiGeneratePath(7)).toBe("/ai?workflow=resume_generate&jobId=7");
    expect(resumeAiPolishPath(5)).toBe("/ai?workflow=resume_polish&resumeId=5");
  });
});
