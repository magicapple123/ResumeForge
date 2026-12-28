// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { INTERVIEW_DIFFICULTIES, QUESTION_BANK_TYPES } from "../../../../types/interview";
import { EXPERIENCE_ROUND_TYPES } from "../../../../types/interviewExperience";
import { prepFormInitial, recordFormInitial, reviewFormInitial } from "../forms";
import {
  analysisFormValues,
  buildAiPrepPath,
  collectPrepGroups,
  isValidDateOnly,
  joinLines,
  mergeAnalysis,
  normalizePrepGroups,
  normalizeTab,
  parseAnalysis,
  parsePositiveInt,
  parseStringArray,
  parseTags,
  prepQuestionCount,
  reviewHasContent,
  splitLines,
  unknownAnalysisEntries,
} from "../helpers";
import {
  difficultyLabelKey,
  formatJobLabel,
  formatResumeLabel,
  formatSqlDateTime,
  jobOptionsWithSnapshot,
  nowSqlUtc,
  parseSqlUtc,
  prepTitle,
  recordTitle,
  relatedJobLabel,
  resumeOptionsWithSnapshot,
  reviewTitle,
  roundTypeLabelKey,
  prepTypeLabelKey,
} from "../labels";

const Q1 = {
  question: "How does the cache work?",
  purpose: "Check depth",
  answer_hint: "Start from eviction",
};

describe("line and tag parsing", () => {
  it("splits question lines, trims them and drops blank lines", () => {
    expect(splitLines("  first  \r\n\n second \n  \n third")).toEqual(["first", "second", "third"]);
    expect(splitLines("")).toEqual([]);
    expect(splitLines(undefined)).toEqual([]);
  });

  it("round-trips lines through joinLines", () => {
    expect(splitLines(joinLines(["a", "b"]))).toEqual(["a", "b"]);
  });

  it("splits tags on half/full-width commas, semicolons and newlines, then dedupes", () => {
    const raw = "Java\uFF0CReact; Java\nNode\uFF1BReact";
    expect(parseTags(raw)).toEqual(["Java", "React", "Node"]);
    expect(parseTags(" , ")).toEqual([]);
  });

  it("parses JSON string arrays defensively", () => {
    expect(parseStringArray(JSON.stringify(["a", 1, " b ", ""]))).toEqual(["a", "b"]);
    expect(parseStringArray("not-json")).toEqual([]);
    expect(parseStringArray(["already", "array"])).toEqual(["already", "array"]);
  });
});

describe("prep groups", () => {
  it("always returns the three known groups in QUESTION_BANK_TYPES order", () => {
    const stored = JSON.stringify([
      {
        type: QUESTION_BANK_TYPES[2],
        questions: [{ question: "HR Q", purpose: "", answer_hint: "" }],
      },
      {
        type: QUESTION_BANK_TYPES[0],
        questions: [Q1, { question: "  ", purpose: "", answer_hint: "" }],
      },
      { type: "unknown-type", questions: [{ question: "ignored", purpose: "", answer_hint: "" }] },
    ]);
    const groups = normalizePrepGroups(stored);
    expect(groups.map((group) => group.type)).toEqual([...QUESTION_BANK_TYPES]);
    expect(groups[0].questions).toHaveLength(1);
    expect(groups[0].questions[0]).toEqual(Q1);
    expect(groups[1].questions).toEqual([]);
    expect(groups[2].questions[0].question).toBe("HR Q");
    expect(prepQuestionCount(groups)).toBe(2);
  });

  it("falls back to three empty groups for malformed JSON", () => {
    const groups = normalizePrepGroups("not-json");
    expect(groups).toHaveLength(3);
    expect(groups.every((group) => group.questions.length === 0)).toBe(true);
  });

  it("drops fully empty rows and trims stored fields", () => {
    const result = collectPrepGroups([
      {
        questions: [
          { question: "  Q1  ", purpose: " P1 ", answer_hint: " H1 " },
          { question: " ", purpose: "", answer_hint: "" },
        ],
      },
      { questions: [] },
      { questions: [{ question: "Q3", purpose: "", answer_hint: "" }] },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.groups.map((group) => group.type)).toEqual([...QUESTION_BANK_TYPES]);
    expect(result.groups[0].questions).toEqual([
      { question: "Q1", purpose: "P1", answer_hint: "H1" },
    ]);
    expect(result.groups[1].questions).toEqual([]);
    expect(result.groups[2].questions[0].question).toBe("Q3");
  });

  it("requires at least one question overall", () => {
    expect(collectPrepGroups([{ questions: [] }, { questions: [] }, { questions: [] }])).toEqual({
      ok: false,
      errorKey: "browserInterview.prep.needQuestion",
    });
    expect(collectPrepGroups(undefined)).toEqual({
      ok: false,
      errorKey: "browserInterview.prep.needQuestion",
    });
  });

  it("rejects a row that has support text but no question", () => {
    const result = collectPrepGroups([
      { questions: [{ question: "", purpose: "Why", answer_hint: "" }] },
      { questions: [] },
      { questions: [] },
    ]);
    expect(result).toEqual({ ok: false, errorKey: "browserInterview.prep.itemNeedsQuestion" });
  });
});

describe("analysis merge", () => {
  it("keeps unknown analysis keys from imported records while overwriting known fields", () => {
    const existing = JSON.stringify({
      question: "old",
      framework: "old-framework",
      key_points: ["old"],
      follow_up: [],
      pitfalls: [],
      custom_flag: { nested: [1, 2] },
      legacy_note: "keep me",
    });
    const merged = mergeAnalysis(existing, {
      question: "  new question  ",
      framework: "new framework",
      keyPoints: "point one\n\n point two ",
      followUp: "follow one",
      pitfalls: "pitfall one\npitfall two",
    });
    expect(merged).toMatchObject({
      question: "new question",
      framework: "new framework",
      key_points: ["point one", "point two"],
      follow_up: ["follow one"],
      pitfalls: ["pitfall one", "pitfall two"],
      custom_flag: { nested: [1, 2] },
      legacy_note: "keep me",
    });
    expect(unknownAnalysisEntries(merged)).toEqual([
      ["custom_flag", { nested: [1, 2] }],
      ["legacy_note", "keep me"],
    ]);
  });

  it("creates the five known fields from an empty baseline", () => {
    const merged = mergeAnalysis(undefined, {
      question: "Q",
      framework: "F",
      keyPoints: "K",
      followUp: "",
      pitfalls: "",
    });
    expect(merged).toEqual({
      question: "Q",
      framework: "F",
      key_points: ["K"],
      follow_up: [],
      pitfalls: [],
    });
    expect(parseAnalysis(merged)).toEqual(merged);
  });

  it("round-trips analysis into multiline form values", () => {
    const analysis = parseAnalysis(
      JSON.stringify({
        question: "Q",
        framework: "F",
        key_points: ["K1", "K2"],
        follow_up: ["F1"],
        pitfalls: ["P1", "P2"],
      }),
    );
    expect(analysisFormValues(analysis)).toEqual({
      question: "Q",
      framework: "F",
      keyPoints: "K1\nK2",
      followUp: "F1",
      pitfalls: "P1\nP2",
    });
  });

  it("detects whether a review draft has any content", () => {
    expect(reviewHasContent("", "", [], {})).toBe(false);
    expect(reviewHasContent("Acme", "", [], {})).toBe(true);
    expect(reviewHasContent("", "", ["Q"], {})).toBe(true);
    expect(reviewHasContent("", "", [], { custom: 1 })).toBe(true);
  });
});

describe("date and time helpers", () => {
  it("accepts only real YYYY-MM-DD dates", () => {
    expect(isValidDateOnly("2024-02-29")).toBe(true);
    expect(isValidDateOnly(" 2026-12-28 ")).toBe(true);
    expect(isValidDateOnly("2025-02-29")).toBe(false);
    expect(isValidDateOnly("2025-13-01")).toBe(false);
    expect(isValidDateOnly("2025-00-10")).toBe(false);
    expect(isValidDateOnly("2025/01/01")).toBe(false);
    expect(isValidDateOnly("")).toBe(false);
    expect(isValidDateOnly(undefined)).toBe(false);
  });

  it("writes desktop-compatible UTC timestamps without T/Z", () => {
    const stamp = nowSqlUtc(new Date(Date.UTC(2026, 11, 28, 13, 42, 30)));
    expect(stamp).toBe("2026-12-28 13:42:30");
    expect(stamp).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    expect(parseSqlUtc(stamp)?.toISOString()).toBe("2026-12-28T13:42:30.000Z");
  });

  it("parses SQL UTC, fractional seconds and explicit offsets", () => {
    expect(parseSqlUtc("2026-12-28 13:42:30.123456")?.toISOString()).toBe(
      "2026-12-28T13:42:30.123Z",
    );
    expect(parseSqlUtc("2026-12-28T13:42:30Z")?.toISOString()).toBe("2026-12-28T13:42:30.000Z");
    expect(parseSqlUtc("not-a-date")).toBeNull();
    expect(parseSqlUtc("")).toBeNull();
  });

  it("formats readable local date-times and passes malformed input through", () => {
    expect(formatSqlDateTime("2026-12-28 13:42:30", "en-US")).toMatch(/2026/);
    expect(formatSqlDateTime("garbage", "en-US")).toBe("garbage");
    expect(formatSqlDateTime("", "en-US")).toBe("");
  });
});

describe("navigation, titles and labels", () => {
  it("normalizes tabs and parses positive ids", () => {
    expect(normalizeTab("records")).toBe("records");
    expect(normalizeTab("reviews")).toBe("reviews");
    expect(normalizeTab("prep")).toBe("prep");
    expect(normalizeTab("bogus")).toBe("prep");
    expect(normalizeTab(null)).toBe("prep");
    expect(parsePositiveInt("12")).toBe(12);
    expect(parsePositiveInt(" 7 ")).toBe(7);
    expect(parsePositiveInt("0")).toBeNull();
    expect(parsePositiveInt("-2")).toBeNull();
    expect(parsePositiveInt("12abc")).toBeNull();
    expect(parsePositiveInt(null)).toBeNull();
  });

  it("builds the AI prep deep link with workflow and optional jobId", () => {
    expect(buildAiPrepPath(123)).toBe("/ai?workflow=interview_prep&jobId=123");
    expect(buildAiPrepPath(null)).toBe("/ai?workflow=interview_prep");
  });

  it("maps protocol values to label keys without translating", () => {
    expect(prepTypeLabelKey(QUESTION_BANK_TYPES[0])).toBe("browserInterview.prep.type.basic");
    expect(roundTypeLabelKey(EXPERIENCE_ROUND_TYPES[4])).toBe("browserInterview.round.written");
    expect(difficultyLabelKey(INTERVIEW_DIFFICULTIES[2])).toBe(
      "browserInterview.difficulty.senior",
    );
    expect(roundTypeLabelKey("custom-round")).toBeUndefined();
  });

  it("falls back to snapshots or the localized default title", () => {
    expect(prepTitle({ job_title: "Platform", company: "Acme" }, "default")).toBe("Platform");
    expect(prepTitle({ job_title: "", company: "Acme" }, "default")).toBe("Acme");
    expect(prepTitle({ job_title: "", company: "" }, "default")).toBe("default");
    expect(recordTitle({ title: "", company: "Acme", position: "Engineer" }, "default")).toBe(
      "Acme",
    );
    expect(recordTitle({ title: "", company: "", position: "" }, "default")).toBe("default");
    expect(reviewTitle({ company: "Acme", job_title: "Engineer" }, "default")).toBe(
      "Acme \u00B7 Engineer",
    );
    expect(reviewTitle({ company: "", job_title: "" }, "default")).toBe("default");
  });

  it("formats job/resume labels and resolves linked snapshots", () => {
    expect(formatJobLabel({ id: 1, title: "Engineer", company: "Acme" })).toBe(
      "Acme \u00B7 Engineer",
    );
    expect(formatJobLabel({ id: 1, title: "", company: "" })).toBe("#1");
    expect(formatResumeLabel({ id: 2, title: "" })).toBe("#2");
    expect(formatResumeLabel({ id: 2, title: "Backend CV" })).toBe("Backend CV");
    const jobs = [{ id: 5, title: "Platform", company: "Acme" }];
    expect(relatedJobLabel({ job_id: 5, company: "", job_title: "" }, jobs)).toBe(
      "Acme \u00B7 Platform",
    );
    expect(relatedJobLabel({ job_id: 8, company: "OldCo", job_title: "Old role" }, jobs)).toBe(
      "OldCo \u00B7 Old role",
    );
    expect(relatedJobLabel({ job_id: null, company: "", job_title: "" }, jobs)).toBe("");
  });

  it("adds snapshot fallback options only when the linked row is missing", () => {
    const jobs = [{ id: 5, title: "Platform", company: "Acme" }];
    expect(
      jobOptionsWithSnapshot(jobs, { job_id: 5, company: "Acme", job_title: "Platform" }),
    ).toHaveLength(1);
    const withSnapshot = jobOptionsWithSnapshot(jobs, {
      job_id: 9,
      company: "GoneCo",
      job_title: "Gone role",
    });
    expect(withSnapshot).toHaveLength(2);
    expect(withSnapshot[1]).toEqual({ id: 9, title: "Gone role", company: "GoneCo" });
    const resumes = resumeOptionsWithSnapshot([{ id: 1, title: "CV" }], {
      resume_id: 4,
      resume_title: "Old CV",
    });
    expect(resumes[1]).toEqual({ id: 4, title: "Old CV" });
  });
});

describe("form initial values", () => {
  it("starts a new prep form with three empty groups", () => {
    const initial = prepFormInitial(null);
    expect(initial.groups).toHaveLength(3);
    expect(initial.groups?.every((group) => group.questions?.length === 0)).toBe(true);
    expect(initial.title).toBe("");
  });

  it("maps a prep record back into its form shape", () => {
    const initial = prepFormInitial({
      id: 1,
      job_id: 3,
      job_title: "Platform",
      company: "Acme",
      resume_id: 4,
      resume_title: "CV",
      groups: normalizePrepGroups([{ type: QUESTION_BANK_TYPES[0], questions: [Q1] }]),
      model: "manual",
      created_at: "",
      updated_at: "",
    });
    expect(initial.job_id).toBe(3);
    expect(initial.resume_id).toBe(4);
    expect(initial.groups?.[0].questions?.[0]).toEqual(Q1);
  });

  it("joins record questions/tags and review analysis lines for editing", () => {
    const recordInitial = recordFormInitial({
      id: 2,
      title: "Debrief",
      company: "Acme",
      position: "Engineer",
      job_id: null,
      content: "notes",
      questions: ["Q1", "Q2"],
      tags: ["java", "sql"],
      source: "self",
      difficulty: "mid",
      round_type: "tech",
      interview_date: "2026-12-01",
      created_at: "",
      updated_at: "",
    });
    expect(recordInitial.questions).toBe("Q1\nQ2");
    expect(recordInitial.tags).toBe("java, sql");
    expect(recordInitial.title).toBe("Debrief");
    const reviewInitial = reviewFormInitial({
      id: 3,
      job_id: null,
      job_title: "",
      company: "Acme",
      resume_id: null,
      resume_title: "",
      questions: ["Q1"],
      analysis: {
        question: "Focus",
        framework: "STAR",
        key_points: ["A", "B"],
        follow_up: ["C"],
        pitfalls: ["D"],
        custom: true,
      },
      suggestions: [],
      model: "manual",
      created_at: "",
      updated_at: "",
    });
    expect(reviewInitial.questions).toBe("Q1");
    expect(reviewInitial.analysis_question).toBe("Focus");
    expect(reviewInitial.key_points).toBe("A\nB");
    expect(reviewInitial.follow_up).toBe("C");
    expect(reviewInitial.pitfalls).toBe("D");
  });
});
