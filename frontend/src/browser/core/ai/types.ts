// SPDX-License-Identifier: Apache-2.0
/** Types shared by the AI workflows (direct API and manual collaboration). */

export type AiWorkflowId =
  | "jd_analysis"
  | "job_match"
  | "resume_generate"
  | "resume_polish"
  | "interview_prep"
  | "job_extract"
  | "interview_turn"
  | "answer_grade"
  | "interview_review";
export type AiMode = "direct" | "manual";
export type AiProtocol = "openai" | "anthropic";
export type AiDataType = "job" | "resume" | "profile" | "selection" | "material" | "instructions";

export interface AiConfig {
  provider: string;
  baseUrl: string;
  model: string;
  protocol: AiProtocol;
  temperature: number;
  maxTokens: number;
}

export interface AiJobInput {
  id?: number | null;
  title?: string;
  company?: string;
  description?: string;
  requirements?: string;
  additionalInfo?: string;
}

export interface AiResumeInput {
  id?: number | null;
  title?: string;
  text: string;
}

export interface AiWorkflowInput {
  job?: AiJobInput;
  resume?: AiResumeInput;
  profileText?: string;
  materialText?: string;
  selectionText?: string;
  includeJobContext?: boolean;
  instructions?: string;
}

export interface AiPromptBundle {
  workflow: AiWorkflowId;
  system: string;
  user: string;
  promptText: string;
  scopes: string[];
  dataTypes: AiDataType[];
}

export interface AiConsentRecord {
  workflow: AiWorkflowId;
  providerKey: string;
  scopes: string[];
  grantedAt: string;
}

export interface AiConsentState {
  required: boolean;
  granted: boolean;
  providerKey: string;
  scopes: string[];
  dataTypes: AiDataType[];
}

export interface JdAnalysisResult {
  summary: string;
  responsibilities: string[];
  requirements: string[];
  keywords: string[];
  risks: string[];
  questions: string[];
}

export interface JobMatchResult {
  overall: string;
  matched: string[];
  gaps: string[];
  suggestions: string[];
  keywords: string[];
}

export interface ResumeGenerationResult {
  title: string;
  summary: string;
  experience: { company: string; role: string; bullets: string[] }[];
  projects: { name: string; bullets: string[] }[];
  skills: string[];
}

export interface ResumePolishResult {
  polished: string;
  notes: string[];
}

export interface InterviewPrepQuestion {
  question: string;
  purpose: string;
  answerHint: string;
}

export interface InterviewPrepGroup {
  type: string;
  questions: InterviewPrepQuestion[];
}

export interface InterviewPrepResult {
  groups: InterviewPrepGroup[];
  checklist: string[];
}

export interface JobExtractResult {
  title: string;
  company: string;
  location: string;
  salary: string;
  job_type: string;
  description: string;
  requirements: string;
  tags: string[];
}
export interface InterviewTurnResult {
  reply: string;
  question: string;
  follow_up: boolean;
  done: boolean;
}
export interface AnswerGradeResult {
  score: number;
  strengths: string[];
  weaknesses: string[];
  suggestion: string;
  improved_answer: string;
}
export interface InterviewReviewResult {
  score: number;
  summary: string;
  strengths: string[];
  weaknesses: string[];
  suggestions: string[];
  questions: string[];
}

export type AiWorkflowResult =
  | JdAnalysisResult
  | JobMatchResult
  | ResumeGenerationResult
  | ResumePolishResult
  | InterviewPrepResult
  | JobExtractResult
  | InterviewTurnResult
  | AnswerGradeResult
  | InterviewReviewResult;

export interface AiParseSuccess {
  ok: true;
  value: AiWorkflowResult;
}
export interface AiParseFailure {
  ok: false;
  errorCode: string;
  detail?: string;
  rawText: string;
}
export type AiParseResult = AiParseSuccess | AiParseFailure;

export interface AiRunSuccess {
  ok: true;
  workflow: AiWorkflowId;
  rawText: string;
  result: AiWorkflowResult;
  providerKey: string;
  model: string;
}

export interface AiRunFailure {
  ok: false;
  workflow: AiWorkflowId;
  rawText?: string;
  errorCode: string;
  params?: Record<string, string | number>;
  detail?: string;
  status?: number;
}
export type AiRunOutcome = AiRunSuccess | AiRunFailure;

export interface AiTestResult {
  ok: boolean;
  errorCode?: string;
  params?: Record<string, string | number>;
  detail?: string;
  status?: number;
  latencyMs?: number;
}

export interface AiHistoryEntry {
  id: string;
  createdAt: string;
  workflow: AiWorkflowId;
  mode: AiMode;
  provider: string;
  model: string;
  title: string;
  jobId?: number | null;
  resumeId?: number | null;
  promptText: string;
  rawText: string;
  result: AiWorkflowResult;
}

export interface AiService {
  getConfig(): Promise<AiConfig>;
  saveConfig(config: AiConfig): Promise<void>;
  getKeyStatus(): Promise<{ remembered: boolean; updatedAt?: string }>;
  rememberKey(key: string): Promise<void>;
  deleteRememberedKey(): Promise<void>;
  getConsentState(workflow: AiWorkflowId, input: AiWorkflowInput): Promise<AiConsentState>;
  grantConsent(workflow: AiWorkflowId, input: AiWorkflowInput): Promise<void>;
  revokeAllConsents(): Promise<void>;
  preparePrompt(workflow: AiWorkflowId, input: AiWorkflowInput): Promise<AiPromptBundle>;
  parseResult(workflow: AiWorkflowId, rawText: string): AiParseResult;
  runDirect(request: {
    workflow: AiWorkflowId;
    input: AiWorkflowInput;
    transientKey?: string;
    signal?: AbortSignal;
  }): Promise<AiRunOutcome>;
  testConnection(transientKey?: string): Promise<AiTestResult>;
  listHistory(): Promise<AiHistoryEntry[]>;
  saveHistory(
    entry: Omit<AiHistoryEntry, "id" | "createdAt"> & { id?: string; createdAt?: string },
  ): Promise<AiHistoryEntry>;
  deleteHistory(id: string): Promise<void>;
  clearHistory(): Promise<void>;
}
