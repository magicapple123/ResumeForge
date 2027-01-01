// SPDX-License-Identifier: Apache-2.0
/**
 * RE-02: persistent room state transitions, the monotonic clock and the rev write guard.
 *
 * `interview_session.report._state` is the single source of truth for a text interview room.
 * Every persisted mutation carries a strictly increasing `rev`; the session repository refuses
 * stale snapshots so a delayed saver can never un-pause a room, shrink its elapsed time or
 * resurrect a finished session.
 */
import type { Json } from "./liteRepoShared";

export interface RoomState {
  plan: string[];
  currentIndex: number;
  askedFollowUp: boolean;
  elapsed: number;
  answeredCount: number;
  done: boolean;
  /** True after the user paused, or after the room auto-paused on hide / leave. */
  paused: boolean;
  /** Monotonic revision bumped by every persisted mutation. */
  rev: number;
}

function recordOf(raw: unknown): Json {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Json) : {};
}

/** Non-negative whole seconds; anything malformed collapses to 0. */
export function normalizeSeconds(value: unknown): number {
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
}

/** Revision stored in a raw `_state` snapshot (legacy snapshots without one are rev 0). */
export function storedRevOf(raw: unknown): number {
  return normalizeSeconds(recordOf(raw).rev);
}

/** Revision for the next write: always strictly greater than the snapshot it derives from. */
export function nextRev(state: Pick<RoomState, "rev"> | null | undefined): number {
  return normalizeSeconds(state?.rev) + 1;
}

/** Seconds elapsed after `deltaMs` of wall time; nothing accumulates while paused or finished. */
export function computeElapsed(
  state: Pick<RoomState, "paused" | "done" | "elapsed">,
  deltaMs: number,
): number {
  const base = normalizeSeconds(state.elapsed);
  if (state.paused || state.done) return base;
  const delta = Number.isFinite(deltaMs) && deltaMs > 0 ? Math.floor(deltaMs / 1000) : 0;
  return base + delta;
}

/** Apply a patch to the latest state and bump its revision (input is never mutated). */
export function nextRoomState(
  state: RoomState,
  patch: Partial<Omit<RoomState, "rev">> = {},
): RoomState {
  const merged = { ...state, ...patch };
  return {
    ...merged,
    elapsed: normalizeSeconds(merged.elapsed),
    rev: nextRev(state),
  };
}

/**
 * Repository-side CAS guard for `report._state`:
 * - `done` is terminal: a finished room can never be reopened;
 * - elapsed time only moves forward;
 * - a lower revision is stale and ignored;
 * - at the same revision a late duplicate may not undo a pause.
 */
export function shouldAcceptRoomWrite(storedRaw: unknown, incomingRaw: unknown): boolean {
  const stored = recordOf(storedRaw);
  const incoming = recordOf(incomingRaw);
  if (!("rev" in incoming)) return true;
  const storedRev = storedRevOf(stored);
  const incomingRev = storedRevOf(incoming);
  const storedElapsed = normalizeSeconds(stored.elapsed);
  const incomingElapsed = normalizeSeconds(incoming.elapsed);
  const storedDone = Boolean(stored.done);
  const incomingDone = Boolean(incoming.done);
  if (storedDone && !incomingDone) return false;
  if (incomingElapsed < storedElapsed) return false;
  if (incomingRev < storedRev) return false;
  if (incomingRev > storedRev) return true;
  if (Boolean(stored.paused) && !incoming.paused && !incomingDone) return false;
  return true;
}

export interface AutoRoundInput {
  answeredCount: number;
  /** Hard round cap stored on the session (`rounds`). */
  rounds: number;
  /** Earliest round the model may close the interview (`rounds_min`); null for fixed rounds. */
  roundsMin: number | null | undefined;
  turnDone: boolean;
}

/**
 * Whether the AI turn loop must stop now.
 * Fixed rounds: stop when the model says done or the cap is reached.
 * Auto rounds: the model may close only from `rounds_min` on; otherwise the cap ends it.
 */
export function shouldFinishAutoRound(input: AutoRoundInput): boolean {
  const { answeredCount, rounds, roundsMin, turnDone } = input;
  if (rounds > 0 && answeredCount >= rounds) return true;
  if (!turnDone) return false;
  if (roundsMin != null && answeredCount < roundsMin) return false;
  return true;
}
