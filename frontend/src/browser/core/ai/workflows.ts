// SPDX-License-Identifier: Apache-2.0
/** Workflow identifiers and the data scopes each workflow is allowed to use. */
import type { AiDataType, AiWorkflowId, AiWorkflowInput } from "./types";

export const AI_WORKFLOWS: readonly AiWorkflowId[] = [
  "jd_analysis",
  "job_match",
  "resume_generate",
  "resume_polish",
  "interview_prep",
  "job_extract",
  "interview_turn",
  "answer_grade",
  "interview_review",
];

/** Canonical order used for consent scopes and data types. */
export const AI_DATA_TYPES: readonly AiDataType[] = [
  "job",
  "resume",
  "profile",
  "selection",
  "material",
  "instructions",
];

export function isAiWorkflowId(value: unknown): value is AiWorkflowId {
  return typeof value === "string" && (AI_WORKFLOWS as readonly string[]).includes(value);
}

const BASE_DATA_TYPES: Record<AiWorkflowId, readonly AiDataType[]> = {
  jd_analysis: ["job"],
  job_match: ["job", "resume"],
  resume_generate: ["job", "profile"],
  resume_polish: ["selection"],
  interview_prep: ["job", "resume"],
  job_extract: ["material"],
  interview_turn: ["job", "resume", "material"],
  answer_grade: ["job", "resume", "material"],
  interview_review: ["job", "resume", "material"],
};

export interface ResolvedAiScopes {
  scopes: string[];
  dataTypes: AiDataType[];
}

/**
 * Resolve the exact data types a workflow would send.
 *
 * `resume_polish` only expands to `job` when `includeJobContext` is true; every workflow
 * appends `instructions` only when the user supplied non-empty text. Expanding the set
 * always invalidates an earlier consent record because scopes must match exactly.
 */
export function resolveAiScopes(workflow: AiWorkflowId, input: AiWorkflowInput): ResolvedAiScopes {
  const included = new Set<AiDataType>(BASE_DATA_TYPES[workflow] ?? []);
  if (workflow === "resume_polish" && input.includeJobContext === true) included.add("job");
  if (typeof input.instructions === "string" && input.instructions.trim() !== "") {
    included.add("instructions");
  }
  const ordered = AI_DATA_TYPES.filter((type) => included.has(type));
  return { scopes: [...ordered], dataTypes: [...ordered] };
}

/** True when two scope lists describe exactly the same set (order and duplicates ignored). */
export function sameScopeSet(left: readonly string[], right: readonly string[]): boolean {
  const a = [...new Set(left)].sort();
  const b = [...new Set(right)].sort();
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

export function isAiDataType(value: unknown): value is AiDataType {
  return typeof value === "string" && (AI_DATA_TYPES as readonly string[]).includes(value);
}
