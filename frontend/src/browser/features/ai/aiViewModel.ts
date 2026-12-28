// SPDX-License-Identifier: Apache-2.0
/** Pure view-model helpers for the AI workspace (deep links, labels, clipboard, DB timestamps). */
import type { BrowserResumeDocument, ResumeFieldRef } from "../../domain/resumeDocument";
import { collectResumeEditableFields } from "../../domain/resumeDocument";
import { isAiWorkflowId } from "../../core/ai/workflows";
import type { AiWorkflowId } from "../../core/ai/types";
import type { AiJobOption, AiResumeOption } from "./aiRepository";

export const ROUTES = {
  jobs: "/jobs",
  resumes: "/resumes",
  profile: "/profile",
  interview: "/interview",
} as const;

export function parsePositiveInt(value: string | null | undefined): number | null {
  const text = (value ?? "").trim();
  if (!/^\d+$/.test(text)) return null;
  const parsed = Number(text);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export interface DeepLinkSelection {
  workflow: AiWorkflowId;
  jobId: number | null;
  resumeId: number | null;
}

/** Parse `/ai?workflow=&jobId=&resumeId=`; invalid or unknown values are ignored. */
export function parseDeepLink(
  params: URLSearchParams,
  jobs: readonly AiJobOption[],
  resumes: readonly AiResumeOption[],
): DeepLinkSelection {
  const rawWorkflow = params.get("workflow");
  const workflow: AiWorkflowId = isAiWorkflowId(rawWorkflow) ? rawWorkflow : "jd_analysis";
  const jobId = parsePositiveInt(params.get("jobId"));
  const resumeId = parsePositiveInt(params.get("resumeId"));
  return {
    workflow,
    jobId: jobId !== null && jobs.some((job) => job.id === jobId) ? jobId : null,
    resumeId:
      resumeId !== null && resumes.some((resume) => resume.id === resumeId) ? resumeId : null,
  };
}

export function jobOptionLabel(job: AiJobOption): string {
  return job.company.trim() ? `${job.title} · ${job.company}` : job.title;
}

export function resumeOptionLabel(resume: AiResumeOption): string {
  return resume.title.trim() || `#${resume.id}`;
}

export function profileBlockCount(profileText: string): number {
  const blocks = profileText
    .split(/\n\n/)
    .map((block) => block.trim())
    .filter((block) => block !== "" && block.includes("\n"));
  return blocks.length;
}

export interface PolishFieldOption {
  key: string;
  ref: Pick<ResumeFieldRef, "sectionIndex" | "entryIndex" | "itemIndex">;
  label: string;
  value: string;
}

/** Editable body items for polish selection; duplicate labels get a numeric suffix. */
export function polishFieldOptions(doc: BrowserResumeDocument | null): PolishFieldOption[] {
  if (!doc) return [];
  const used = new Map<string, number>();
  return collectResumeEditableFields(doc).map((field) => {
    const base = field.label.trim() || `#${field.itemIndex + 1}`;
    const count = (used.get(base) ?? 0) + 1;
    used.set(base, count);
    return {
      key: `${field.sectionIndex}:${field.entryIndex}:${field.itemIndex}`,
      ref: {
        sectionIndex: field.sectionIndex,
        entryIndex: field.entryIndex,
        itemIndex: field.itemIndex,
      },
      label: count > 1 ? `${base} (#${count})` : base,
      value: field.value,
    };
  });
}

export function polishFieldKey(
  ref: Pick<ResumeFieldRef, "sectionIndex" | "entryIndex" | "itemIndex">,
): string {
  return `${ref.sectionIndex}:${ref.entryIndex}:${ref.itemIndex}`;
}

export function sqlUtcNow(now: Date = new Date()): string {
  return now.toISOString().slice(0, 19).replace("T", " ");
}

export function formatTime(iso: string, locale: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(
      date,
    );
  } catch {
    return iso;
  }
}

/** Copy text with a clipboard-API fallback for non-secure contexts. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (
      typeof navigator !== "undefined" &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === "function"
    ) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy selection copy path.
  }
  try {
    if (typeof document === "undefined") return false;
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "true");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = typeof document.execCommand === "function" ? document.execCommand("copy") : false;
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}
