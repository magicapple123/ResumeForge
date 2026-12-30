// SPDX-License-Identifier: Apache-2.0
/**
 * R06: uncommitted interview answer drafts and room state helpers.
 *
 * Drafts live in localStorage keyed by session, round index, follow-up flag and the
 * id of the question message being answered. A draft is only restored when all four
 * match, so two questions or two sessions never share text. Submission clears the
 * draft only after the answer was durably written to SQLite.
 */
import type { AiWorkflowId, AiWorkflowInput } from "../../../core/ai/types";
import type { InterviewMessage, InterviewSession, Json } from "./liteRepoShared";
import { normalizeSeconds, storedRevOf, type RoomState } from "./liteRoomState";

export type { RoomState } from "./liteRoomState";

interface StoredDraft {
  questionKey: string;
  text: string;
  savedAt: number;
}

const PREFIX = "resumeforge.interview.draft.";

function store(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function draftStorageKey(sessionId: number): string {
  return `${PREFIX}${sessionId}`;
}

/** Identity of the question currently on screen (session is encoded in the storage key). */
export function questionKeyOf(
  state: Pick<RoomState, "currentIndex" | "askedFollowUp">,
  messages: Pick<InterviewMessage, "id" | "role" | "context">[],
): string {
  const lastQuestion = [...messages]
    .reverse()
    .find((item) => item.role === "assistant" && item.context?.kind === "question");
  return `${state.currentIndex}|${state.askedFollowUp ? 1 : 0}|${lastQuestion?.id ?? "none"}`;
}

export function readDraft(sessionId: number, questionKey: string): string {
  const raw = store()?.getItem(draftStorageKey(sessionId));
  if (!raw) return "";
  try {
    const parsed = JSON.parse(raw) as Partial<StoredDraft>;
    if (parsed.questionKey !== questionKey || typeof parsed.text !== "string") return "";
    return parsed.text;
  } catch {
    return "";
  }
}

export function writeDraft(sessionId: number, questionKey: string, text: string): void {
  const target = store();
  if (!target) return;
  try {
    if (!text) {
      target.removeItem(draftStorageKey(sessionId));
      return;
    }
    const payload: StoredDraft = { questionKey, text, savedAt: Date.now() };
    target.setItem(draftStorageKey(sessionId), JSON.stringify(payload));
  } catch {
    // Storage may be full or blocked (private mode); the in-memory answer still works.
  }
}

export function clearDraft(sessionId: number): void {
  try {
    store()?.removeItem(draftStorageKey(sessionId));
  } catch {
    // ignore unavailable storage
  }
}

export function parseRoomState(raw: unknown, userCount: number, finished: boolean): RoomState {
  const record = raw && typeof raw === "object" ? (raw as Json) : {};
  const plan = Array.isArray(record.plan)
    ? record.plan.map((item) => (typeof item === "string" ? item : "")).filter(Boolean)
    : [];
  const done = Boolean(record.done) || finished;
  return {
    plan,
    currentIndex: Number(record.currentIndex) || 0,
    askedFollowUp: Boolean(record.askedFollowUp),
    elapsed: normalizeSeconds(record.elapsed),
    answeredCount: userCount,
    done,
    // Legacy sessions have no `paused`/`rev`: they default to running at rev 0.
    paused: Boolean(record.paused) && !done,
    rev: storedRevOf(record),
  };
}

export function transcript(messages: InterviewMessage[]): string {
  return messages
    .map((item, index) => `${item.role === "user" ? "C" : "I"}${index + 1}: ${item.content}`)
    .join("\n\n");
}

/** AI input adapters for a session (shared by turn generation and report review). */
export function jobInputOf(current: InterviewSession): AiWorkflowInput["job"] | undefined {
  if (!current.job_title && !current.job_material_text) return undefined;
  return {
    id: current.job_id,
    title: current.job_title,
    company: current.company,
    description: current.job_material_text,
  };
}

export function resumeInputOf(current: InterviewSession): AiWorkflowInput["resume"] | undefined {
  if (!current.resume_material_text) return undefined;
  return {
    id: current.resume_id,
    title: current.resume_title,
    text: current.resume_material_text,
  };
}

export interface RoomRunner {
  workflow: AiWorkflowId;
  input: AiWorkflowInput;
  title: string;
}

/** AI turn generator input for one room (pure: keeps the room component small). */
export function turnRunnerOf(
  current: InterviewSession,
  messages: InterviewMessage[],
  title: string,
): RoomRunner {
  return {
    workflow: "interview_turn",
    input: {
      job: jobInputOf(current),
      resume: resumeInputOf(current),
      materialText: transcript(messages),
      instructions: `type=${current.interview_type}; style=${current.interviewer_style}; difficulty=${current.difficulty}; rounds=${current.rounds}; focus=${current.focus}`,
    },
    title,
  };
}

/** AI review generator input for the finished room's report. */
export function reportRunnerOf(
  current: InterviewSession,
  messages: InterviewMessage[],
  title: string,
): RoomRunner {
  return {
    workflow: "interview_review",
    input: {
      job: jobInputOf(current),
      resume: resumeInputOf(current),
      materialText: transcript(messages),
      instructions: `score on 0-100; type=${current.interview_type}; difficulty=${current.difficulty}; rounds=${current.rounds}`,
    },
    title,
  };
}
