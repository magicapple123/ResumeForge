// SPDX-License-Identifier: Apache-2.0
/** Built-in resume templates shared by the editor, preview and export renderers. */
import type { MessageKey } from "../../../i18n";

export const RESUME_TEMPLATES = [
  "classic",
  "modern",
  "compact",
  "elegant",
  "minimal",
  "scholar",
] as const;
export type ResumeTemplateId = (typeof RESUME_TEMPLATES)[number];
export type ResumeLanguage = "zh-CN" | "en-US";

export type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

interface TemplateMessages {
  name: MessageKey;
  description: MessageKey;
}

export const TEMPLATE_MESSAGES: Record<ResumeTemplateId, TemplateMessages> = {
  classic: {
    name: "browserResumes.template.classic.name",
    description: "browserResumes.template.classic.desc",
  },
  modern: {
    name: "browserResumes.template.modern.name",
    description: "browserResumes.template.modern.desc",
  },
  compact: {
    name: "browserResumes.template.compact.name",
    description: "browserResumes.template.compact.desc",
  },
  elegant: {
    name: "browserResumes.template.elegant.name",
    description: "browserResumes.template.elegant.desc",
  },
  minimal: {
    name: "browserResumes.template.minimal.name",
    description: "browserResumes.template.minimal.desc",
  },
  scholar: {
    name: "browserResumes.template.scholar.name",
    description: "browserResumes.template.scholar.desc",
  },
};

export const TEMPLATE_CLASS: Record<ResumeTemplateId, string> = {
  classic: "rf-tpl-classic",
  modern: "rf-tpl-modern",
  compact: "rf-tpl-compact",
  elegant: "rf-tpl-elegant",
  minimal: "rf-tpl-minimal",
  scholar: "rf-tpl-scholar",
};

export function isResumeTemplate(value: string): value is ResumeTemplateId {
  return (RESUME_TEMPLATES as readonly string[]).includes(value);
}

/** Class name applied to the paper article; unknown legacy names fall back to classic. */
export function templateClassName(value: string): string {
  return TEMPLATE_CLASS[isResumeTemplate(value) ? value : "classic"];
}

export function templateLabel(t: Translate, value: string): string {
  if (isResumeTemplate(value)) return t(TEMPLATE_MESSAGES[value].name);
  return t("browserResumes.template.legacy", { name: value || "classic" });
}

export function templateDescription(t: Translate, value: string): string {
  if (isResumeTemplate(value)) return t(TEMPLATE_MESSAGES[value].description);
  if (value) return t("browserResumes.template.legacyDesc");
  return t(TEMPLATE_MESSAGES.classic.description);
}

/** Keep a legacy template on records that already use it; new/unknown values become classic. */
export function normalizeTemplateForSave(value: string, previous?: string | null): string {
  if (isResumeTemplate(value)) return value;
  if (previous && value === previous) return previous;
  return "classic";
}

export function normalizeResumeLanguage(value: unknown): ResumeLanguage {
  return value === "en-US" ? "en-US" : "zh-CN";
}

export function languageLabel(t: Translate, value: string): string {
  return t(value === "en-US" ? "browserResumes.language.en-US" : "browserResumes.language.zh-CN");
}
