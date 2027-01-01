// SPDX-License-Identifier: Apache-2.0
/** Copy keys and pure lookups for the browser AI workspace. */
import { LLM_PRESETS } from "../../../config";
import type { MessageKey } from "../../../i18n";
import { QUESTION_BANK_TYPES } from "../../../types/interview";
import { baseUrlForPreset, protocolForPreset } from "../../core/ai/config";
import type { AiConfig, AiDataType, AiMode, AiWorkflowId } from "../../core/ai/types";
import { AI_WORKFLOWS } from "../../core/ai/workflows";

export type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

export const WORKFLOW_LABEL_KEYS: Record<AiWorkflowId, MessageKey> = {
  jd_analysis: "browserAi.workflow.jd_analysis",
  job_match: "browserAi.workflow.job_match",
  resume_generate: "browserAi.workflow.resume_generate",
  resume_polish: "browserAi.workflow.resume_polish",
  interview_prep: "browserAi.workflow.interview_prep",
  job_extract: "browserAi.workflow.job_extract",
  interview_turn: "browserAi.workflow.interview_turn",
  answer_grade: "browserAi.workflow.answer_grade",
  interview_review: "browserAi.workflow.interview_review",
};

export const WORKFLOW_DESC_KEYS: Record<AiWorkflowId, MessageKey> = {
  jd_analysis: "browserAi.workflow.jd_analysis.desc",
  job_match: "browserAi.workflow.job_match.desc",
  resume_generate: "browserAi.workflow.resume_generate.desc",
  resume_polish: "browserAi.workflow.resume_polish.desc",
  interview_prep: "browserAi.workflow.interview_prep.desc",
  job_extract: "browserAi.workflow.job_extract.desc",
  interview_turn: "browserAi.workflow.interview_turn.desc",
  answer_grade: "browserAi.workflow.answer_grade.desc",
  interview_review: "browserAi.workflow.interview_review.desc",
};

export const DATA_TYPE_LABEL_KEYS: Record<AiDataType, MessageKey> = {
  job: "browserAi.dataType.job",
  resume: "browserAi.dataType.resume",
  profile: "browserAi.dataType.profile",
  selection: "browserAi.dataType.selection",
  material: "browserAi.dataType.material",
  instructions: "browserAi.dataType.instructions",
};

export const DATA_TYPE_DESC_KEYS: Record<AiDataType, MessageKey> = {
  job: "browserAi.dataType.jobDesc",
  resume: "browserAi.dataType.resumeDesc",
  profile: "browserAi.dataType.profileDesc",
  selection: "browserAi.dataType.selectionDesc",
  material: "browserAi.dataType.materialDesc",
  instructions: "browserAi.dataType.instructionsDesc",
};

export const MODE_LABEL_KEYS: Record<AiMode, MessageKey> = {
  direct: "browserAi.history.mode.direct",
  manual: "browserAi.history.mode.manual",
};

export const INTERVIEW_TYPE_LABEL_KEYS: Record<string, MessageKey> = {
  [QUESTION_BANK_TYPES[0]]: "browserAi.result.interview.type.basic",
  [QUESTION_BANK_TYPES[1]]: "browserAi.result.interview.type.project",
  [QUESTION_BANK_TYPES[2]]: "browserAi.result.interview.type.hr",
};

const ERROR_HINT_KEYS: Record<string, MessageKey> = {
  "ai.offline": "browserAi.error.hint.offline",
  "ai.configMissing": "browserAi.error.hint.configMissing",
  "ai.consentRequired": "browserAi.error.hint.consentRequired",
  "ai.cors": "browserAi.error.hint.cors",
  "ai.network": "browserAi.error.hint.network",
  "ai.http": "browserAi.error.hint.http",
  "ai.auth": "browserAi.error.hint.auth",
  "ai.rateLimit": "browserAi.error.hint.rateLimit",
  "ai.timeout": "browserAi.error.hint.timeout",
  "ai.cancelled": "browserAi.error.hint.cancelled",
  "ai.invalidResponse": "browserAi.error.hint.invalidResponse",
  "ai.parseError": "browserAi.error.hint.parseError",
};

export function errorHintKey(code: string): MessageKey {
  return ERROR_HINT_KEYS[code] ?? "browserAi.error.hint.generic";
}

export function workflowLabel(workflow: AiWorkflowId, t: Translate): string {
  return t(WORKFLOW_LABEL_KEYS[workflow]);
}

export function dataTypeLabel(type: AiDataType, t: Translate): string {
  return t(DATA_TYPE_LABEL_KEYS[type]);
}

export function providerText(provider: string, t: Translate): string {
  const preset = LLM_PRESETS.find((item) => item.provider === provider);
  if (preset) return t(preset.labelKey);
  if (provider === "custom") return t("browserAi.provider.custom");
  return provider;
}

export function interviewTypeText(type: string, t: Translate): string {
  const key = INTERVIEW_TYPE_LABEL_KEYS[type];
  return key ? t(key) : type;
}

export const WORKFLOW_OPTIONS: readonly { value: AiWorkflowId; labelKey: MessageKey }[] =
  AI_WORKFLOWS.map((workflow) => ({ value: workflow, labelKey: WORKFLOW_LABEL_KEYS[workflow] }));

export const PROVIDER_OPTIONS: readonly { value: string; labelKey: MessageKey }[] = [
  ...LLM_PRESETS.map((preset) => ({ value: preset.provider, labelKey: preset.labelKey })),
  { value: "custom", labelKey: "browserAi.provider.custom" as MessageKey },
];

export const PROTOCOL_OPTIONS: readonly { value: AiConfig["protocol"]; labelKey: MessageKey }[] = [
  { value: "openai", labelKey: "browserAi.config.protocol.openai" },
  { value: "anthropic", labelKey: "browserAi.config.protocol.anthropic" },
];

export function configFieldErrorKey(field: "baseUrl" | "model" | "apiKey"): MessageKey {
  if (field === "baseUrl") return "browserAi.config.invalidBaseUrl";
  if (field === "model") return "browserAi.config.invalidModel";
  return "browserAi.config.missingApiKey";
}

/** Switching provider resets protocol/baseUrl/model to that preset. */
export function applyProviderSelection(current: AiConfig, provider: string): AiConfig {
  const preset = LLM_PRESETS.find((item) => item.provider === provider);
  if (!preset) return { ...current, provider };
  const protocol = protocolForPreset(preset);
  return {
    ...current,
    provider: preset.provider,
    protocol,
    baseUrl: baseUrlForPreset(preset, protocol),
    model: preset.model,
  };
}

/** Switching protocol only rewrites the URL when it still matches the preset-derived one. */
export function applyProtocolSelection(
  current: AiConfig,
  protocol: AiConfig["protocol"],
): AiConfig {
  const preset = LLM_PRESETS.find((item) => item.provider === current.provider);
  if (!preset) return { ...current, protocol };
  const trim = (value: string) => value.trim().replace(/\/+$/, "");
  const previous = trim(baseUrlForPreset(preset, current.protocol));
  const next = trim(baseUrlForPreset(preset, protocol));
  const baseUrl =
    !current.baseUrl.trim() || trim(current.baseUrl) === previous ? next : current.baseUrl;
  return { ...current, protocol, baseUrl };
}
