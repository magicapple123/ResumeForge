// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { QUESTION_BANK_TYPES } from "../../../../types/interview";
import { parseWorkflowResult } from "../parsing";
import type {
  InterviewPrepResult,
  JdAnalysisResult,
  JobMatchResult,
  ResumeGenerationResult,
  ResumePolishResult,
} from "../types";

function jd(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    summary: "Solid backend role",
    responsibilities: ["Build APIs"],
    requirements: ["5 years experience"],
    keywords: ["TypeScript", "SQL"],
    risks: ["Scope unclear"],
    questions: ["What does success look like?"],
    ...overrides,
  });
}

describe("jd_analysis parsing", () => {
  it("parses plain JSON and all list fields", () => {
    const parsed = parseWorkflowResult("jd_analysis", jd());
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const value = parsed.value as JdAnalysisResult;
    expect(value.summary).toBe("Solid backend role");
    expect(value.responsibilities).toEqual(["Build APIs"]);
    expect(value.keywords).toEqual(["TypeScript", "SQL"]);
  });

  it("extracts JSON from markdown fences and surrounding prose", () => {
    const raw = "Here is the analysis:\n```json\n" + jd() + "\n```\nHope this helps.";
    const parsed = parseWorkflowResult("jd_analysis", raw);
    expect(parsed.ok).toBe(true);
  });

  it("tolerates trailing commas and a BOM", () => {
    const raw = '\uFEFF{\n  "summary": "Role",\n  "responsibilities": ["A", "B",],\n}';
    const parsed = parseWorkflowResult("jd_analysis", raw);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const value = parsed.value as JdAnalysisResult;
      expect(value.responsibilities).toEqual(["A", "B"]);
      expect(value.requirements).toEqual([]);
    }
  });

  it("normalizes string arrays, bullets, inline keywords and object entries", () => {
    const raw = JSON.stringify({
      summary: ["Line one", "Line two"],
      responsibilities: "- Build APIs\n2. Review code\r\n\n- Own on-call",
      requirements: [{ text: "Distributed systems" }, 42, null, "  SQL  "],
      keywords: "TypeScript, SQL\uFF0CGo\u3001Redis",
      risks: { text: "Scope unclear" },
      questions: ["Q1", { question: "Q2" }],
    });
    const parsed = parseWorkflowResult("jd_analysis", raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const value = parsed.value as JdAnalysisResult;
    expect(value.summary).toBe("Line one\nLine two");
    expect(value.responsibilities).toEqual(["Build APIs", "Review code", "Own on-call"]);
    expect(value.requirements).toEqual(["Distributed systems", "42", "SQL"]);
    expect(value.keywords).toEqual(["TypeScript", "SQL", "Go", "Redis"]);
    expect(value.risks).toEqual(["Scope unclear"]);
    expect(value.questions).toEqual(["Q1", "Q2"]);
  });

  it("accepts common alias fields", () => {
    const raw = JSON.stringify({
      overview: "Alias summary",
      duties: ["Duty"],
      qualifications: ["Qual"],
      skills: ["Rust"],
      concerns: ["Risk"],
      interviewQuestions: ["Ask"],
    });
    const parsed = parseWorkflowResult("jd_analysis", raw);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const value = parsed.value as JdAnalysisResult;
      expect(value.summary).toBe("Alias summary");
      expect(value.keywords).toEqual(["Rust"]);
      expect(value.questions).toEqual(["Ask"]);
    }
  });

  it("fails when the anchor field is missing or empty and preserves rawText", () => {
    const raw = jd({ summary: "   " });
    const parsed = parseWorkflowResult("jd_analysis", raw);
    expect(parsed).toMatchObject({
      ok: false,
      errorCode: "ai.parseError",
      detail: "missing:summary",
      rawText: raw,
    });
  });
});

describe("job_match parsing", () => {
  it("parses and normalizes aliases", () => {
    const raw = JSON.stringify({
      overall: "Partial match",
      strengths: ["TypeScript"],
      missing: "Kubernetes\nTerraform",
      advice: ["Add metrics"],
      skills: ["K8s"],
    });
    const parsed = parseWorkflowResult("job_match", raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const value = parsed.value as JobMatchResult;
    expect(value.overall).toBe("Partial match");
    expect(value.matched).toEqual(["TypeScript"]);
    expect(value.gaps).toEqual(["Kubernetes", "Terraform"]);
    expect(value.suggestions).toEqual(["Add metrics"]);
    expect(value.keywords).toEqual(["K8s"]);
  });

  it("fails without overall", () => {
    const raw = JSON.stringify({ matched: ["A"] });
    expect(parseWorkflowResult("job_match", raw)).toMatchObject({
      ok: false,
      errorCode: "ai.parseError",
      detail: "missing:overall",
      rawText: raw,
    });
  });
});

describe("resume_generate parsing", () => {
  it("parses the full structure and normalizes lists and aliases", () => {
    const raw = JSON.stringify({
      title: "Backend Resume",
      summary: "Engineer with 5 years experience",
      experience: [
        { company: "Acme", role: "Engineer", bullets: "- Built APIs\n- Led team" },
        { name: "Beta", title: "Intern", highlights: ["Shipped tool"] },
        { role: "Orphan role" },
      ],
      projects: [{ name: "Atlas", description: "- Designed schema" }],
      skills: "TypeScript, SQL, Go",
    });
    const parsed = parseWorkflowResult("resume_generate", raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const value = parsed.value as ResumeGenerationResult;
    expect(value.title).toBe("Backend Resume");
    expect(value.experience).toEqual([
      { company: "Acme", role: "Engineer", bullets: ["Built APIs", "Led team"] },
      { company: "Beta", role: "Intern", bullets: ["Shipped tool"] },
    ]);
    expect(value.projects).toEqual([{ name: "Atlas", bullets: ["Designed schema"] }]);
    expect(value.skills).toEqual(["TypeScript", "SQL", "Go"]);
  });

  it("accepts a single project object and requires at least one content field", () => {
    const single = parseWorkflowResult(
      "resume_generate",
      JSON.stringify({ projects: { name: "One", bullets: ["Did work"] } }),
    );
    expect(single.ok).toBe(true);
    if (single.ok) {
      const value = single.value as ResumeGenerationResult;
      expect(value.projects).toEqual([{ name: "One", bullets: ["Did work"] }]);
      expect(value.title).toBe("");
    }
    const empty = parseWorkflowResult("resume_generate", JSON.stringify({ title: "Only title" }));
    expect(empty).toMatchObject({ ok: false, errorCode: "ai.parseError", detail: "empty:resume" });
  });
});

describe("resume_polish parsing", () => {
  it("parses polished text and notes aliases", () => {
    const raw = JSON.stringify({ polishedText: "Improved text", suggestions: ["Sharper verbs"] });
    const parsed = parseWorkflowResult("resume_polish", raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const value = parsed.value as ResumePolishResult;
    expect(value.polished).toBe("Improved text");
    expect(value.notes).toEqual(["Sharper verbs"]);
  });

  it("accepts an array polished value and rejects empty output", () => {
    const raw = JSON.stringify({ polished: ["Line one", "Line two"], notes: "Note" });
    const parsed = parseWorkflowResult("resume_polish", raw);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect((parsed.value as ResumePolishResult).polished).toBe("Line one\nLine two");
    expect(parseWorkflowResult("resume_polish", JSON.stringify({ polished: " " }))).toMatchObject({
      ok: false,
      errorCode: "ai.parseError",
      detail: "missing:polished",
    });
  });
});

describe("interview_prep parsing", () => {
  it("parses groups, accepts answer hint aliases and orders protocol types", () => {
    const raw = JSON.stringify({
      groups: [
        {
          type: QUESTION_BANK_TYPES[2],
          questions: [
            { question: "Ask about team", purpose: "Fit", answer_hint: "Mention growth" },
          ],
        },
        {
          type: QUESTION_BANK_TYPES[0],
          questions: [
            {
              question: "Explain HTTP",
              purpose: "Basics",
              answerHint: "Start from request lifecycle",
            },
            { question: "Explain indexes", hint: "Mention B-trees" },
            { question: "Plain string is a question" },
          ],
        },
        {
          type: QUESTION_BANK_TYPES[1],
          questions: [{ q: "Deep dive", goal: "Depth", answer: "Use STAR" }],
        },
      ],
      checklist: "Bring resume\nArrive early",
    });
    const parsed = parseWorkflowResult("interview_prep", raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const value = parsed.value as InterviewPrepResult;
    expect(value.groups.map((group) => group.type)).toEqual([...QUESTION_BANK_TYPES]);
    const basics = value.groups[0];
    expect(basics.questions).toEqual([
      { question: "Explain HTTP", purpose: "Basics", answerHint: "Start from request lifecycle" },
      { question: "Explain indexes", purpose: "", answerHint: "Mention B-trees" },
      { question: "Plain string is a question", purpose: "", answerHint: "" },
    ]);
    expect(value.groups[1].questions[0]).toEqual({
      question: "Deep dive",
      purpose: "Depth",
      answerHint: "Use STAR",
    });
    expect(value.groups[2].questions[0].answerHint).toBe("Mention growth");
    expect(value.checklist).toEqual(["Bring resume", "Arrive early"]);
  });

  it("merges duplicate groups and allows a valid subset of protocol types", () => {
    const raw = JSON.stringify({
      groups: [
        { type: QUESTION_BANK_TYPES[0], questions: [{ question: "Q1" }] },
        { type: QUESTION_BANK_TYPES[0], questions: [{ question: "Q2" }] },
      ],
    });
    const parsed = parseWorkflowResult("interview_prep", raw);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const value = parsed.value as InterviewPrepResult;
      expect(value.groups).toHaveLength(1);
      expect(value.groups[0].questions.map((q) => q.question)).toEqual(["Q1", "Q2"]);
      expect(value.checklist).toEqual([]);
    }
  });

  it("rejects unknown or empty group types", () => {
    const unknown = JSON.stringify({ groups: [{ type: "basic", questions: [{ question: "Q" }] }] });
    expect(parseWorkflowResult("interview_prep", unknown)).toMatchObject({
      ok: false,
      errorCode: "ai.parseError",
      detail: "invalid:group_type",
      rawText: unknown,
    });
    expect(
      parseWorkflowResult(
        "interview_prep",
        JSON.stringify({ groups: [{ type: "", questions: [] }] }),
      ),
    ).toMatchObject({ ok: false, detail: "invalid:group_type" });
  });

  it("rejects missing or empty groups", () => {
    expect(
      parseWorkflowResult("interview_prep", JSON.stringify({ checklist: ["a"] })),
    ).toMatchObject({
      ok: false,
      detail: "missing:groups",
    });
    expect(parseWorkflowResult("interview_prep", JSON.stringify({ groups: [] }))).toMatchObject({
      ok: false,
      detail: "empty:groups",
    });
    expect(
      parseWorkflowResult(
        "interview_prep",
        JSON.stringify({
          groups: [{ type: QUESTION_BANK_TYPES[0], questions: [{ purpose: "no question" }] }],
        }),
      ),
    ).toMatchObject({ ok: false, detail: "empty:groups" });
  });
});

describe("parse failures", () => {
  it("returns ai.parseError with the original rawText for invalid JSON", () => {
    const raw = "Sorry, I cannot produce JSON today.";
    expect(parseWorkflowResult("jd_analysis", raw)).toEqual({
      ok: false,
      errorCode: "ai.parseError",
      detail: "invalid_json",
      rawText: raw,
    });
  });

  it("reports empty_output for blank text and not_object for arrays", () => {
    expect(parseWorkflowResult("jd_analysis", "   \n")).toMatchObject({
      detail: "empty_output",
      rawText: "   \n",
    });
    expect(parseWorkflowResult("jd_analysis", "[1,2,3]")).toMatchObject({ detail: "not_object" });
  });

  it("never throws on malformed or missing input", () => {
    expect(() => parseWorkflowResult("jd_analysis", undefined as unknown as string)).not.toThrow();
    expect(parseWorkflowResult("jd_analysis", undefined as unknown as string)).toMatchObject({
      ok: false,
      rawText: "",
    });
    expect(parseWorkflowResult("jd_analysis", "{}")).toMatchObject({
      ok: false,
      detail: "missing:summary",
    });
    expect(parseWorkflowResult("jd_analysis", "null")).toMatchObject({
      ok: false,
      detail: "not_object",
    });
  });

  it("keeps multiple objects from confusing the balanced extractor", () => {
    const raw = 'Example {"a":1} then {' + jd().slice(1);
    const parsed = parseWorkflowResult("jd_analysis", raw);
    expect(parsed.ok).toBe(true);
  });
});
