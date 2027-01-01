// SPDX-License-Identifier: Apache-2.0
import type { BrowserDatabasePort } from "../../../platform/contracts";
import {
  num,
  obj,
  sqlNow,
  str,
  type InterviewMessage,
  type InterviewSession,
  type Json,
  type Raw,
  type RawRow,
} from "./liteRepoShared";
import { shouldAcceptRoomWrite } from "./liteRoomState";

function mapSession(row: RawRow): InterviewSession {
  const extra: Json = {};
  for (const key of Object.keys(row)) {
    if (
      ![
        "id",
        "title",
        "job_id",
        "job_title",
        "company",
        "resume_id",
        "resume_title",
        "job_material_name",
        "job_material_text",
        "resume_material_name",
        "resume_material_text",
        "duration_seconds",
        "interview_type",
        "difficulty",
        "interviewer_style",
        "rounds",
        "rounds_min",
        "persona",
        "focus",
        "status",
        "follow_up_closed_at",
        "report",
        "model",
        "created_at",
        "updated_at",
      ].includes(key)
    )
      extra[key] = row[key];
  }
  return {
    ...extra,
    id: num(row.id) ?? 0,
    title: str(row.title),
    job_id: num(row.job_id),
    job_title: str(row.job_title),
    company: str(row.company),
    resume_id: num(row.resume_id),
    resume_title: str(row.resume_title),
    job_material_name: str(row.job_material_name),
    job_material_text: str(row.job_material_text),
    resume_material_name: str(row.resume_material_name),
    resume_material_text: str(row.resume_material_text),
    duration_seconds: num(row.duration_seconds) ?? 0,
    interview_type: str(row.interview_type),
    difficulty: str(row.difficulty),
    interviewer_style: str(row.interviewer_style),
    rounds: num(row.rounds) ?? 0,
    rounds_min: num(row.rounds_min),
    persona: str(row.persona),
    focus: str(row.focus),
    status: str(row.status) || "active",
    follow_up_closed_at: row.follow_up_closed_at ? str(row.follow_up_closed_at) : null,
    report: obj(row.report),
    model: str(row.model),
    created_at: str(row.created_at),
    updated_at: str(row.updated_at),
  };
}

export interface SessionInput {
  title: string;
  job_id: number | null;
  job_title: string;
  company: string;
  resume_id: number | null;
  resume_title: string;
  job_material_name: string;
  job_material_text: string;
  resume_material_name: string;
  resume_material_text: string;
  duration_seconds: number;
  interview_type: string;
  difficulty: string;
  interviewer_style: string;
  rounds: number;
  /** Auto-round mode: earliest round the model may close (`null` for fixed rounds). */
  rounds_min?: number | null;
  persona: string;
  focus: string;
  model?: string;
  report?: Json;
}

export async function createSession(db: BrowserDatabasePort, input: SessionInput): Promise<number> {
  const now = sqlNow();
  return db.mutate(async (tx) => {
    const result = await tx.run(
      "INSERT INTO interview_session (title, job_id, job_title, company, resume_id, resume_title, job_material_name, job_material_text, resume_material_name, resume_material_text, duration_seconds, interview_type, difficulty, interviewer_style, rounds, rounds_min, persona, focus, status, follow_up_closed_at, report, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', NULL, ?, ?, ?, ?)",
      [
        input.title,
        input.job_id,
        input.job_title,
        input.company,
        input.resume_id,
        input.resume_title,
        input.job_material_name,
        input.job_material_text,
        input.resume_material_name,
        input.resume_material_text,
        input.duration_seconds,
        input.interview_type,
        input.difficulty,
        input.interviewer_style,
        input.rounds,
        input.rounds_min ?? null,
        input.persona,
        input.focus,
        JSON.stringify(input.report ?? {}),
        input.model || "manual",
        now,
        now,
      ],
    );
    return Number(result.lastInsertRowid);
  });
}

export async function listSessions(
  db: BrowserDatabasePort,
  opts?: { limit?: number },
): Promise<InterviewSession[]> {
  const limit = opts?.limit ?? 100;
  const rows = await db.all<Raw>(
    "SELECT * FROM interview_session ORDER BY updated_at DESC, id DESC LIMIT ?",
    [limit],
  );
  return rows.map(mapSession);
}

export async function getSession(
  db: BrowserDatabasePort,
  id: number,
): Promise<InterviewSession | null> {
  const rows = await db.all<Raw>("SELECT * FROM interview_session WHERE id = ?", [id]);
  return rows.length ? mapSession(rows[0]) : null;
}

/**
 * Persist a session report/status. Returns `false` when the write was rejected as stale or
 * as an attempt to reopen a finished session (compare-and-set on `report._state`, see
 * `shouldAcceptRoomWrite`); `true` when the row was updated.
 */
export async function saveSessionReport(
  db: BrowserDatabasePort,
  id: number,
  report: Json,
  opts?: { status?: string; durationSeconds?: number; title?: string; model?: string },
): Promise<boolean> {
  const now = sqlNow();
  return db.mutate(async (tx) => {
    const current = await tx.all<Raw>(
      "SELECT status, duration_seconds, title, model, report FROM interview_session WHERE id = ?",
      [id],
    );
    if (current.length === 0) throw new Error("interview_session_not_found");
    const row = current[0];
    const nextStatus = opts?.status ?? str(row.status) ?? "active";
    // A finished session is terminal: no late saver may flip it back to active.
    if (str(row.status) === "finished" && nextStatus === "active") return false;
    // RE-02 CAS: stale `_state` snapshots (older rev / shrinking elapsed / re-opened done) are ignored.
    const storedReport = obj(row.report);
    const incomingState = report._state;
    if (incomingState !== undefined && !shouldAcceptRoomWrite(storedReport._state, incomingState)) {
      return false;
    }
    await tx.run(
      "UPDATE interview_session SET status = ?, report = ?, duration_seconds = ?, title = ?, model = ?, updated_at = ? WHERE id = ?",
      [
        nextStatus,
        JSON.stringify(report),
        opts?.durationSeconds ?? num(row.duration_seconds) ?? 0,
        opts?.title ?? str(row.title),
        opts?.model ?? str(row.model),
        now,
        id,
      ],
    );
    return true;
  });
}

export async function deleteSession(db: BrowserDatabasePort, id: number): Promise<void> {
  await db.mutate(async (tx) => {
    await tx.run("DELETE FROM interview_message WHERE session_id = ?", [id]);
    await tx.run("DELETE FROM interview_session WHERE id = ?", [id]);
  });
}

function mapMessage(row: RawRow): InterviewMessage {
  return {
    id: num(row.id) ?? 0,
    session_id: num(row.session_id) ?? 0,
    role: str(row.role),
    phase: str(row.phase) || "interview",
    content: str(row.content),
    context: obj(row.context),
    status: str(row.status) || "complete",
    error: str(row.error),
    created_at: str(row.created_at),
  };
}

export async function listMessages(
  db: BrowserDatabasePort,
  sessionId: number,
): Promise<InterviewMessage[]> {
  const rows = await db.all<Raw>(
    "SELECT * FROM interview_message WHERE session_id = ? ORDER BY id ASC",
    [sessionId],
  );
  return rows.map(mapMessage);
}

export async function addMessage(
  db: BrowserDatabasePort,
  sessionId: number,
  input: {
    role: string;
    content: string;
    phase?: string;
    context?: Json;
    status?: string;
    error?: string;
  },
): Promise<number> {
  const now = sqlNow();
  return db.mutate(async (tx) => {
    const result = await tx.run(
      "INSERT INTO interview_message (session_id, role, phase, content, context, status, error, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [
        sessionId,
        input.role,
        input.phase || "interview",
        input.content,
        JSON.stringify(input.context ?? {}),
        input.status || "complete",
        input.error || "",
        now,
      ],
    );
    await tx.run("UPDATE interview_session SET updated_at = ? WHERE id = ?", [now, sessionId]);
    return Number(result.lastInsertRowid);
  });
}
