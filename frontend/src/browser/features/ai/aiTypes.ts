// SPDX-License-Identifier: Apache-2.0
/** Feature-level state types shared by the AI page and its presentational components. */
import type { ResumeFieldRef } from "../../domain/resumeDocument";
import type {
  AiMode,
  AiPromptBundle,
  AiWorkflowId,
  AiWorkflowInput,
  AiWorkflowResult,
} from "../../core/ai/types";

export interface AiErrorLike {
  errorCode: string;
  params?: Record<string, string | number>;
  detail?: string;
  status?: number;
}

export interface AiResultContext {
  jobId: number | null;
  resumeId: number | null;
  jobTitle: string;
  jobCompany: string;
  resumeTitle: string;
  instructions: string;
  fieldRef: Pick<ResumeFieldRef, "sectionIndex" | "entryIndex" | "itemIndex"> | null;
  fieldLabel: string | null;
  expectedValue: string | null;
}

export interface AiResultState extends AiResultContext {
  workflow: AiWorkflowId;
  mode: AiMode;
  rawText: string;
  promptText: string;
  result: AiWorkflowResult;
  provider: string;
  model: string;
  providerKey: string;
}

export interface PromptState {
  bundle: AiPromptBundle;
  inputKey: string;
  workflow: AiWorkflowId;
}

export interface PendingConsentRun {
  workflow: AiWorkflowId;
  input: AiWorkflowInput;
  context: AiResultContext;
}

export type AiKeyStatus = { remembered: boolean; updatedAt?: string };
