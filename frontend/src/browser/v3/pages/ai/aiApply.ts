// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Apply a parsed AI result to real local records: job note, new resume drafts, interview prep. */
import type {
  AiWorkflowId,
  AiWorkflowResult,
  InterviewPrepResult,
  ResumeGenerationResult,
  ResumePolishResult,
} from "../../../core/ai/types";
import {
  loadHiddenProfileFieldIds,
  stripHiddenProfileFields,
  type ProfileEntryRow,
} from "../../../domain/profileEntries";
import {
  buildResumeDocumentFromProfile,
  parseResumeDocument,
  updateResumeField,
} from "../../../domain/resumeDocument";
import type { AiResumeOption } from "../../../features/ai/aiRepository";
import { saveInterviewPrepRecord } from "../../../features/ai/aiRepository";
import { polishFieldOptions } from "../../../features/ai/aiViewModel";
import type { BrowserDatabasePort } from "../../../platform/contracts";
import {
  appendJobNote,
  cleanGenerated,
  cleanPrep,
  insertResumeDraft,
  jobNoteText,
} from "./aiLogic";

export interface ApplyTarget {
  workflow: AiWorkflowId;
  value: AiWorkflowResult;
  jobId: number | null;
  jobTitle: string;
  jobCompany: string;
  resumeId: number | null;
  resumeTitle: string;
  model: string;
  instructions: string;
  polishKey: string | null;
}

export type ApplyOutcome =
  | { ok: true; kind: "note"; jobTitle: string }
  | { ok: true; kind: "resume"; resumeId: number }
  | { ok: true; kind: "prep" }
  | {
      ok: false;
      code: "noJob" | "jobMissing" | "empty" | "noDocument" | "staleTarget" | "noQuestions";
    };

/** User-facing sentence for every non-applied outcome. */
export const REASON_TEXT: Record<string, string> = {
  noJob: V3.s_66ca77e7,
  jobMissing: V3.s_a81933a2,
  empty: V3.s_74ae3360,
  noDocument: V3.s_8b18ebb2,
  staleTarget: V3.s_c4df6083,
  noQuestions: V3.s_1c2476c4,
};

export interface ApplyDeps {
  db: Pick<BrowserDatabasePort, "all" | "get" | "mutate">;
  resumes: readonly AiResumeOption[];
  profileRows: readonly ProfileEntryRow[];
  language: "zh-CN" | "en-US";
}

/**
 * Never overwrites an existing resume: generation creates a new draft from the profile base
 * document, polish creates a new draft from a copy of the source resume with one item replaced.
 */
export async function applyAiResult(deps: ApplyDeps, target: ApplyTarget): Promise<ApplyOutcome> {
  const { workflow, value } = target;

  if (workflow === "jd_analysis" || workflow === "job_match") {
    if (target.jobId === null) return { ok: false, code: "noJob" };
    const appended = await appendJobNote(deps.db, target.jobId, jobNoteText(workflow, value));
    if (!appended) return { ok: false, code: "jobMissing" };
    return { ok: true, kind: "note", jobTitle: target.jobTitle };
  }

  if (workflow === "resume_generate") {
    const generated = cleanGenerated(value as ResumeGenerationResult);
    if (
      !generated.summary &&
      generated.experience.length === 0 &&
      generated.projects.length === 0 &&
      generated.skills.length === 0
    ) {
      return { ok: false, code: "empty" };
    }
    // Hidden profile fields must never become resume content, even if the caller passed raw rows.
    const hiddenIds = await loadHiddenProfileFieldIds(deps.db);
    const document = buildResumeDocumentFromProfile({
      entries: stripHiddenProfileFields([...deps.profileRows], hiddenIds),
      language: deps.language,
      generated,
    });
    const created = await insertResumeDraft(deps.db, {
      title: V3.t_5c0e9fae(target.jobTitle || V3.s_d8ee1960),
      jobId: target.jobId,
      document,
      model: target.model,
      language: deps.language,
      note: V3.t_89e2fdda(target.model ? V3.t_25ad74ea(target.model) : ""),
      instructions: target.instructions,
    });
    return { ok: true, kind: "resume", resumeId: created.id };
  }

  if (workflow === "resume_polish") {
    const polished = (value as ResumePolishResult).polished.trim();
    if (polished === "") return { ok: false, code: "empty" };
    const source = deps.resumes.find((item) => item.id === target.resumeId);
    const sourceDoc = parseResumeDocument(source?.content ?? null);
    if (!source || !sourceDoc) return { ok: false, code: "noDocument" };
    const hit = polishFieldOptions(sourceDoc).find((field) => field.key === target.polishKey);
    if (!hit) return { ok: false, code: "staleTarget" };
    const created = await insertResumeDraft(deps.db, {
      title: V3.t_485bcef6(source.title || V3.s_044e9c23),
      jobId: target.jobId,
      document: updateResumeField(sourceDoc, hit.ref, polished),
      model: target.model,
      language: sourceDoc.language === "en-US" ? "en-US" : "zh-CN",
      note: V3.t_512e98f2(hit.label),
      instructions: target.instructions,
    });
    return { ok: true, kind: "resume", resumeId: created.id };
  }

  const prep = cleanPrep(value as InterviewPrepResult);
  if (prep.groups.length === 0) return { ok: false, code: "noQuestions" };
  await saveInterviewPrepRecord(deps.db, {
    jobId: target.jobId,
    jobTitle: target.jobTitle,
    company: target.jobCompany,
    resumeId: target.resumeId,
    resumeTitle: target.resumeTitle,
    result: prep,
    model: target.model,
  });
  return { ok: true, kind: "prep" };
}
