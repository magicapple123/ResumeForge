// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { QUESTION_BANK_TYPES } from "../../../../types/interview";
import { normalizePrepGroups } from "../helpers";
import {
  createExperienceRecord,
  createPrepRecord,
  createReviewRecord,
  deleteExperienceRecord,
  deletePrepRecord,
  deleteReviewRecord,
  listExperienceRecords,
  listJobOptions,
  listPrepRecords,
  listResumeOptions,
  listReviewRecords,
  updateExperienceRecord,
  updatePrepRecord,
  updateReviewRecord,
} from "../repository";
import { FakeInterviewDb } from "./fakeInterviewDb";

const STAMP = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
const CREATED = "2026-12-28 10:00:00";
const UPDATED = "2026-12-28 11:00:00";

const groups = normalizePrepGroups([
  { type: QUESTION_BANK_TYPES[0], questions: [{ question: "Q1", purpose: "P", answer_hint: "H" }] },
]);
const prepInput = {
  job_id: 7,
  job_title: "Platform",
  company: "Acme",
  resume_id: null as number | null,
  resume_title: "",
  groups,
};
const experienceInput = {
  title: "Debrief",
  company: "Acme",
  position: "Engineer",
  job_id: null as number | null,
  content: "notes",
  questions: ["Q1", "Q2"],
  tags: ["java", "sql"],
  difficulty: "mid",
  round_type: "tech",
  interview_date: "2026-12-01",
};
const analysis = {
  question: "Q",
  framework: "F",
  key_points: ["K"],
  follow_up: ["F1"],
  pitfalls: ["P"],
  custom_flag: { nested: true },
};
const suggestion = {
  priority: "high",
  section: "skills",
  issue: "x",
  suggestion: "y",
  evidence: [],
};

const prepSeed = {
  id: 3,
  job_id: 7,
  job_title: "Platform",
  company: "Acme",
  resume_id: null,
  resume_title: "",
  groups: JSON.stringify([
    {
      type: QUESTION_BANK_TYPES[0],
      questions: [{ question: "Q1", purpose: "P1", answer_hint: "H1" }],
    },
  ]),
  model: "deepseek",
  created_at: CREATED,
  updated_at: UPDATED,
  deleted_at: null,
};

describe("question_bank_record repository", () => {
  it("lists only live rows, normalizes groups and filters with deleted_at IS NULL", async () => {
    const db = new FakeInterviewDb({
      preps: [
        prepSeed,
        { ...prepSeed, id: 4, job_title: "Deleted", deleted_at: "2026-12-28 12:00:00" },
      ],
    });
    const rows = await listPrepRecords(db);
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(3);
    expect(rows[0].groups.map((group) => group.type)).toEqual([...QUESTION_BANK_TYPES]);
    expect(rows[0].groups[0].questions[0]).toEqual({
      question: "Q1",
      purpose: "P1",
      answer_hint: "H1",
    });
    expect(db.calls[db.calls.length - 1]?.sql).toContain(
      "FROM question_bank_record WHERE deleted_at IS NULL",
    );
  });

  it("inserts with model manual, JSON groups and desktop UTC timestamps", async () => {
    const db = new FakeInterviewDb();
    const id = await createPrepRecord(db, prepInput);
    expect(id).toBe(1);
    const write = db.writes[db.writes.length - 1];
    expect(write?.sql).toContain(
      "INSERT INTO question_bank_record (job_id, job_title, company, resume_id, resume_title, groups, model, created_at, updated_at, deleted_at)",
    );
    expect(write?.sql).toContain("VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)");
    expect(write?.params).toEqual([
      7,
      "Platform",
      "Acme",
      null,
      "",
      JSON.stringify(groups),
      "manual",
      expect.stringMatching(STAMP),
      expect.stringMatching(STAMP),
    ]);
    expect(write?.params[7]).toBe(write?.params[8]);
    const rows = await listPrepRecords(db);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: 1,
      job_id: 7,
      job_title: "Platform",
      company: "Acme",
      model: "manual",
    });
    expect(rows[0].groups[0].questions[0].question).toBe("Q1");
  });

  it("updates by id, preserves created_at and keeps a passed model", async () => {
    const db = new FakeInterviewDb({ preps: [prepSeed] });
    const nextGroups = normalizePrepGroups([
      {
        type: QUESTION_BANK_TYPES[1],
        questions: [{ question: "Q2", purpose: "", answer_hint: "" }],
      },
    ]);
    await updatePrepRecord(db, 3, {
      ...prepInput,
      job_title: "Platform II",
      groups: nextGroups,
      model: "deepseek",
    });
    const write = db.writes[db.writes.length - 1];
    expect(write?.sql).toContain("UPDATE question_bank_record SET");
    expect(write?.sql).toContain("deleted_at = NULL WHERE id = ? AND deleted_at IS NULL");
    expect(write?.params[1]).toBe("Platform II");
    expect(write?.params[5]).toBe(JSON.stringify(nextGroups));
    expect(write?.params[6]).toBe("deepseek");
    expect(write?.params[7]).toEqual(expect.stringMatching(STAMP));
    expect(write?.params[8]).toBe(3);
    const rows = await listPrepRecords(db);
    expect(rows[0]).toMatchObject({
      job_title: "Platform II",
      created_at: CREATED,
      model: "deepseek",
    });
    expect(rows[0].groups[1].questions[0].question).toBe("Q2");
  });

  it("defaults the update model to manual and rejects a missing row", async () => {
    const db = new FakeInterviewDb({ preps: [prepSeed] });
    await updatePrepRecord(db, 3, prepInput);
    expect(db.writes[db.writes.length - 1]?.params[6]).toBe("manual");
    await expect(updatePrepRecord(db, 999, prepInput)).rejects.toThrow(/not_found/);
  });

  it("hard deletes with the specified SQL", async () => {
    const db = new FakeInterviewDb({ preps: [prepSeed] });
    await deletePrepRecord(db, 3);
    expect(db.writes[db.writes.length - 1]).toEqual({
      sql: "DELETE FROM question_bank_record WHERE id = ?",
      params: [3],
    });
    expect(await listPrepRecords(db)).toHaveLength(0);
  });
});

describe("interview_experience repository", () => {
  const experienceSeed = {
    id: 2,
    title: "Debrief",
    company: "Acme",
    position: "Engineer",
    job_id: null,
    content: "notes",
    questions: JSON.stringify(["Q1", "Q2"]),
    tags: JSON.stringify(["java"]),
    source: "peer",
    difficulty: "mid",
    round_type: "tech",
    interview_date: "2026-12-01",
    created_at: CREATED,
    updated_at: UPDATED,
    deleted_at: null,
  };

  it("lists live rows with parsed JSON arrays and deleted_at filtering", async () => {
    const db = new FakeInterviewDb({
      experiences: [
        experienceSeed,
        { ...experienceSeed, id: 3, deleted_at: "2026-12-28 12:00:00" },
      ],
    });
    const rows = await listExperienceRecords(db);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: 2,
      source: "peer",
      questions: ["Q1", "Q2"],
      tags: ["java"],
    });
    expect(db.calls[db.calls.length - 1]?.sql).toContain(
      "FROM interview_experience WHERE deleted_at IS NULL",
    );
  });

  it("inserts with source self, JSON arrays and desktop UTC timestamps", async () => {
    const db = new FakeInterviewDb();
    const id = await createExperienceRecord(db, experienceInput);
    expect(id).toBe(1);
    const write = db.writes[db.writes.length - 1];
    expect(write?.sql).toContain(
      "INSERT INTO interview_experience (title, company, position, job_id, content, questions, tags, source, difficulty, round_type, interview_date, created_at, updated_at, deleted_at)",
    );
    expect(write?.sql).toContain("VALUES (?, ?, ?, ?, ?, ?, ?, 'self', ?, ?, ?, ?, ?, NULL)");
    expect(write?.params).toEqual([
      "Debrief",
      "Acme",
      "Engineer",
      null,
      "notes",
      JSON.stringify(["Q1", "Q2"]),
      JSON.stringify(["java", "sql"]),
      "mid",
      "tech",
      "2026-12-01",
      expect.stringMatching(STAMP),
      expect.stringMatching(STAMP),
    ]);
    const rows = await listExperienceRecords(db);
    expect(rows[0]).toMatchObject({
      id: 1,
      source: "self",
      title: "Debrief",
      questions: ["Q1", "Q2"],
    });
  });

  it("updates with source self and preserves created_at", async () => {
    const db = new FakeInterviewDb({ experiences: [experienceSeed] });
    await updateExperienceRecord(db, 2, {
      ...experienceInput,
      title: "Debrief II",
      questions: ["Q3"],
      tags: [],
    });
    const write = db.writes[db.writes.length - 1];
    expect(write?.sql).toContain("UPDATE interview_experience SET");
    expect(write?.sql).toContain("source = 'self'");
    expect(write?.sql).toContain("updated_at = ?, deleted_at = NULL WHERE id = ?");
    expect(write?.params[0]).toBe("Debrief II");
    expect(write?.params[5]).toBe(JSON.stringify(["Q3"]));
    expect(write?.params[6]).toBe(JSON.stringify([]));
    expect(write?.params[10]).toEqual(expect.stringMatching(STAMP));
    expect(write?.params[11]).toBe(2);
    const rows = await listExperienceRecords(db);
    expect(rows[0]).toMatchObject({ title: "Debrief II", created_at: CREATED, source: "self" });
    expect(rows[0].questions).toEqual(["Q3"]);
  });

  it("rejects updates for missing rows and hard deletes", async () => {
    const db = new FakeInterviewDb({ experiences: [experienceSeed] });
    await expect(updateExperienceRecord(db, 999, experienceInput)).rejects.toThrow(/not_found/);
    await deleteExperienceRecord(db, 2);
    expect(db.writes[db.writes.length - 1]).toEqual({
      sql: "DELETE FROM interview_experience WHERE id = ?",
      params: [2],
    });
    expect(await listExperienceRecords(db)).toHaveLength(0);
  });
});

describe("interview_review_record repository", () => {
  const reviewSeed = {
    id: 5,
    job_id: 7,
    job_title: "Platform",
    company: "Acme",
    resume_id: null,
    resume_title: "",
    questions: JSON.stringify(["Q1"]),
    analysis: JSON.stringify(analysis),
    suggestions: JSON.stringify([suggestion]),
    model: "deepseek",
    created_at: CREATED,
    updated_at: UPDATED,
    deleted_at: null,
  };

  it("lists live rows, keeps unknown analysis keys and suggestions verbatim", async () => {
    const db = new FakeInterviewDb({
      reviews: [reviewSeed, { ...reviewSeed, id: 6, deleted_at: "2026-12-28 12:00:00" }],
    });
    const rows = await listReviewRecords(db);
    expect(rows).toHaveLength(1);
    expect(rows[0].questions).toEqual(["Q1"]);
    expect(rows[0].analysis).toEqual(analysis);
    expect(rows[0].suggestions).toEqual([suggestion]);
    expect(rows[0].model).toBe("deepseek");
    expect(db.calls[db.calls.length - 1]?.sql).toContain(
      "FROM interview_review_record WHERE deleted_at IS NULL",
    );
  });

  it("inserts manual reviews with empty suggestions and JSON analysis", async () => {
    const db = new FakeInterviewDb();
    const id = await createReviewRecord(db, {
      job_id: 7,
      job_title: "Platform",
      company: "Acme",
      resume_id: 8,
      resume_title: "CV",
      questions: ["Q1"],
      analysis,
    });
    expect(id).toBe(1);
    const write = db.writes[db.writes.length - 1];
    expect(write?.sql).toContain(
      "INSERT INTO interview_review_record (job_id, job_title, company, resume_id, resume_title, questions, analysis, suggestions, model, created_at, updated_at, deleted_at)",
    );
    expect(write?.sql).toContain("VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?, ?, NULL)");
    expect(write?.params).toEqual([
      7,
      "Platform",
      "Acme",
      8,
      "CV",
      JSON.stringify(["Q1"]),
      JSON.stringify(analysis),
      JSON.stringify([]),
      expect.stringMatching(STAMP),
      expect.stringMatching(STAMP),
    ]);
    const rows = await listReviewRecords(db);
    expect(rows[0]).toMatchObject({
      id: 1,
      model: "manual",
      suggestions: [],
      job_title: "Platform",
    });
    expect(rows[0].analysis).toEqual(analysis);
  });

  it("updates with model manual, preserved suggestions and merged analysis", async () => {
    const db = new FakeInterviewDb({ reviews: [reviewSeed] });
    const merged = { ...analysis, question: "Q new", key_points: ["K1", "K2"] };
    await updateReviewRecord(db, 5, {
      job_id: 7,
      job_title: "Platform",
      company: "Acme",
      resume_id: null,
      resume_title: "",
      questions: ["Q1", "Q2"],
      analysis: merged,
      suggestions: [suggestion],
    });
    const write = db.writes[db.writes.length - 1];
    expect(write?.sql).toContain("UPDATE interview_review_record SET");
    expect(write?.sql).toContain("model = 'manual'");
    expect(write?.sql).toContain("updated_at = ?, deleted_at = NULL WHERE id = ?");
    expect(write?.params[5]).toBe(JSON.stringify(["Q1", "Q2"]));
    expect(write?.params[6]).toBe(JSON.stringify(merged));
    expect(write?.params[7]).toBe(JSON.stringify([suggestion]));
    expect(write?.params[8]).toEqual(expect.stringMatching(STAMP));
    expect(write?.params[9]).toBe(5);
    const rows = await listReviewRecords(db);
    expect(rows[0]).toMatchObject({ model: "manual", created_at: CREATED });
    expect(rows[0].analysis.custom_flag).toEqual({ nested: true });
    expect(rows[0].suggestions).toEqual([suggestion]);
  });

  it("defaults omitted suggestions to an empty array, rejects missing rows and hard deletes", async () => {
    const db = new FakeInterviewDb({ reviews: [reviewSeed] });
    await updateReviewRecord(db, 5, {
      job_id: null,
      job_title: "",
      company: "",
      resume_id: null,
      resume_title: "",
      questions: [],
      analysis: {},
    });
    expect(db.writes[db.writes.length - 1]?.params[7]).toBe(JSON.stringify([]));
    await expect(
      updateReviewRecord(db, 999, {
        job_id: null,
        job_title: "",
        company: "",
        resume_id: null,
        resume_title: "",
        questions: [],
        analysis: {},
      }),
    ).rejects.toThrow(/not_found/);
    await deleteReviewRecord(db, 5);
    expect(db.writes[db.writes.length - 1]).toEqual({
      sql: "DELETE FROM interview_review_record WHERE id = ?",
      params: [5],
    });
    expect(await listReviewRecords(db)).toHaveLength(0);
  });
});

describe("reference options", () => {
  it("lists live jobs with company/title and excludes deleted rows", async () => {
    const db = new FakeInterviewDb({
      jobs: [
        { id: 1, title: "Platform", company: "Acme", deleted_at: null },
        { id: 2, title: "Gone", company: "OldCo", deleted_at: "2026-12-28 12:00:00" },
      ],
    });
    expect(await listJobOptions(db)).toEqual([{ id: 1, title: "Platform", company: "Acme" }]);
    expect(db.calls[db.calls.length - 1]?.sql).toContain("FROM job WHERE deleted_at IS NULL");
  });

  it("lists live resumes with id/title", async () => {
    const db = new FakeInterviewDb({
      resumes: [
        { id: 3, title: "CV", deleted_at: null },
        { id: 4, title: "Draft CV", deleted_at: null },
        { id: 5, title: "Gone CV", deleted_at: "2026-12-28 12:00:00" },
      ],
    });
    expect(await listResumeOptions(db)).toEqual([
      { id: 3, title: "CV" },
      { id: 4, title: "Draft CV" },
    ]);
    expect(db.calls[db.calls.length - 1]?.sql).toContain(
      "FROM resume_record WHERE deleted_at IS NULL",
    );
  });
});
