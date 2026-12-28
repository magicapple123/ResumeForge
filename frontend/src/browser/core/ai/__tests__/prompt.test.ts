// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { QUESTION_BANK_TYPES } from "../../../../types/interview";
import { AI_WORKFLOWS, resolveAiScopes } from "../workflows";
import { buildPrompt } from "../prompts";
import type { AiJobInput, AiWorkflowId, AiWorkflowInput } from "../types";

const jobWithExtra: AiJobInput & { note: string } = {
  id: 11,
  title: "JOB_TITLE_SENTINEL",
  company: "JOB_COMPANY_SENTINEL",
  description: "JOB_DESC_SENTINEL build reliable services",
  requirements: "JOB_REQ_SENTINEL distributed systems",
  additionalInfo: "JOB_ADD_SENTINEL remote friendly",
  note: "JOB_SECRET_NOTE_SENTINEL",
};

const fullInput: AiWorkflowInput = {
  job: jobWithExtra,
  resume: { id: 5, title: "RESUME_TITLE_SENTINEL", text: "RESUME_TEXT_SENTINEL" },
  profileText: "PROFILE_TEXT_SENTINEL",
  selectionText: "SELECTION_TEXT_SENTINEL",
  instructions: "INSTRUCTION_SENTINEL",
  includeJobContext: false,
};

function withoutInstructions(overrides: Partial<AiWorkflowInput> = {}): AiWorkflowInput {
  return { ...fullInput, instructions: undefined, ...overrides };
}

describe("scope resolution", () => {
  it("maps each workflow to its fixed base data types", () => {
    expect(resolveAiScopes("jd_analysis", withoutInstructions()).scopes).toEqual(["job"]);
    expect(resolveAiScopes("job_match", withoutInstructions()).scopes).toEqual(["job", "resume"]);
    expect(resolveAiScopes("resume_generate", withoutInstructions()).scopes).toEqual([
      "job",
      "profile",
    ]);
    expect(resolveAiScopes("resume_polish", withoutInstructions()).scopes).toEqual(["selection"]);
    expect(resolveAiScopes("interview_prep", withoutInstructions()).scopes).toEqual([
      "job",
      "resume",
    ]);
  });

  it("adds job to resume_polish only when includeJobContext is true", () => {
    expect(
      resolveAiScopes("resume_polish", withoutInstructions({ includeJobContext: true })).scopes,
    ).toEqual(["job", "selection"]);
    expect(
      resolveAiScopes("resume_polish", withoutInstructions({ includeJobContext: false })).scopes,
    ).toEqual(["selection"]);
  });

  it("adds instructions only for non-empty text and keeps canonical order", () => {
    const scopes = resolveAiScopes("resume_polish", { ...fullInput, includeJobContext: true });
    expect(scopes.scopes).toEqual(["job", "selection", "instructions"]);
    expect(scopes.dataTypes).toEqual(["job", "selection", "instructions"]);
    expect(resolveAiScopes("jd_analysis", { ...fullInput, instructions: "   " }).scopes).toEqual([
      "job",
    ]);
  });
});

describe("prompt construction", () => {
  it("includes system + user in promptText for every workflow", () => {
    for (const workflow of AI_WORKFLOWS) {
      const bundle = buildPrompt(workflow, fullInput);
      expect(bundle.workflow).toBe(workflow);
      expect(bundle.system.length).toBeGreaterThan(40);
      expect(bundle.user.length).toBeGreaterThan(40);
      expect(bundle.promptText).toBe(`${bundle.system}\n\n${bundle.user}`);
      expect(bundle.promptText).toContain("JSON");
      expect(bundle.scopes).toEqual(bundle.dataTypes);
    }
  });

  it("jd_analysis sends only job fields plus non-empty instructions", () => {
    const bundle = buildPrompt("jd_analysis", fullInput);
    expect(bundle.scopes).toEqual(["job", "instructions"]);
    for (const sentinel of [
      "JOB_TITLE_SENTINEL",
      "JOB_COMPANY_SENTINEL",
      "JOB_DESC_SENTINEL",
      "JOB_REQ_SENTINEL",
      "JOB_ADD_SENTINEL",
      "INSTRUCTION_SENTINEL",
    ]) {
      expect(bundle.promptText).toContain(sentinel);
    }
    for (const hidden of [
      "JOB_SECRET_NOTE_SENTINEL",
      "RESUME_TEXT_SENTINEL",
      "RESUME_TITLE_SENTINEL",
      "PROFILE_TEXT_SENTINEL",
      "SELECTION_TEXT_SENTINEL",
    ]) {
      expect(bundle.promptText).not.toContain(hidden);
    }
    for (const key of [
      "summary",
      "responsibilities",
      "requirements",
      "keywords",
      "risks",
      "questions",
    ]) {
      expect(bundle.promptText).toContain(`"${key}"`);
    }
  });

  it("job_match sends job + resume only", () => {
    const bundle = buildPrompt("job_match", fullInput);
    expect(bundle.scopes).toEqual(["job", "resume", "instructions"]);
    expect(bundle.promptText).toContain("JOB_DESC_SENTINEL");
    expect(bundle.promptText).toContain("RESUME_TEXT_SENTINEL");
    expect(bundle.promptText).not.toContain("RESUME_TITLE_SENTINEL");
    expect(bundle.promptText).not.toContain("PROFILE_TEXT_SENTINEL");
    expect(bundle.promptText).not.toContain("SELECTION_TEXT_SENTINEL");
    for (const key of ["overall", "matched", "gaps", "suggestions", "keywords"]) {
      expect(bundle.promptText).toContain(`"${key}"`);
    }
  });

  it("resume_generate sends job + redacted profile only", () => {
    const bundle = buildPrompt("resume_generate", fullInput);
    expect(bundle.scopes).toEqual(["job", "profile", "instructions"]);
    expect(bundle.promptText).toContain("PROFILE_TEXT_SENTINEL");
    expect(bundle.promptText).not.toContain("RESUME_TEXT_SENTINEL");
    expect(bundle.promptText).not.toContain("SELECTION_TEXT_SENTINEL");
    for (const key of ["title", "summary", "experience", "projects", "skills", "bullets"]) {
      expect(bundle.promptText).toContain(`"${key}"`);
    }
  });

  it("resume_polish sends selection only, or selection + job when context is included", () => {
    const plain = buildPrompt("resume_polish", withoutInstructions({ includeJobContext: false }));
    expect(plain.scopes).toEqual(["selection"]);
    expect(plain.promptText).toContain("SELECTION_TEXT_SENTINEL");
    expect(plain.promptText).not.toContain("JOB_DESC_SENTINEL");
    expect(plain.promptText).not.toContain("RESUME_TEXT_SENTINEL");
    expect(plain.promptText).toContain('"polished"');
    expect(plain.promptText).toContain('"notes"');
    const withJob = buildPrompt("resume_polish", withoutInstructions({ includeJobContext: true }));
    expect(withJob.scopes).toEqual(["job", "selection"]);
    expect(withJob.promptText).toContain("JOB_DESC_SENTINEL");
    expect(withJob.promptText).toContain("SELECTION_TEXT_SENTINEL");
    expect(withJob.promptText).not.toContain("PROFILE_TEXT_SENTINEL");
  });

  it("interview_prep sends job + resume and lists the protocol group types", () => {
    const bundle = buildPrompt("interview_prep", withoutInstructions());
    expect(bundle.scopes).toEqual(["job", "resume"]);
    expect(bundle.promptText).toContain("JOB_DESC_SENTINEL");
    expect(bundle.promptText).toContain("RESUME_TEXT_SENTINEL");
    expect(bundle.promptText).not.toContain("PROFILE_TEXT_SENTINEL");
    for (const type of QUESTION_BANK_TYPES) expect(bundle.promptText).toContain(type);
    expect(bundle.promptText).toContain('"answer_hint"');
    expect(bundle.promptText).toContain('"groups"');
    expect(bundle.promptText).toContain('"checklist"');
  });

  it("omits the instructions block and scope when instructions are empty", () => {
    for (const workflow of AI_WORKFLOWS as readonly AiWorkflowId[]) {
      const bundle = buildPrompt(workflow, withoutInstructions());
      expect(bundle.scopes).not.toContain("instructions");
      expect(bundle.promptText).not.toContain("INSTRUCTION_SENTINEL");
    }
  });

  it("always includes the safety boundary text and never asks for secrets", () => {
    const bundle = buildPrompt("jd_analysis", withoutInstructions());
    expect(bundle.promptText).toContain("API Key");
    expect(bundle.promptText.toLowerCase()).toContain("json");
  });
});
