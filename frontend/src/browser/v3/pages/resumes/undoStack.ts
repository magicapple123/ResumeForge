// SPDX-License-Identifier: Apache-2.0
/** Pure undo/redo history transitions for the resume workbench (R12). */
import type { Work } from "./workbenchTypes";

export interface UndoEntry {
  work: Work;
  note: string;
  mergeKey?: string;
  at: number;
}

export interface DraftRecord {
  work: Work;
  baseRevision: number;
  savedAt: string;
}

/** Maximum number of undo snapshots kept. */
export const UNDO_LIMIT = 50;
/** Rapid edits that share a merge key collapse into one undo step. */
export const MERGE_WINDOW_MS = 3000;

/**
 * Record the state to return to. A mergeable edit within the window only
 * refreshes the timestamp of the previous snapshot, so typing in one field is
 * undone in a single step without losing the state before the field changed.
 */
export function pushUndo(
  past: UndoEntry[],
  current: Work,
  note: string,
  mergeKey: string | undefined,
  now: number,
): UndoEntry[] {
  const last = past[past.length - 1];
  if (mergeKey && last && last.mergeKey === mergeKey && now - last.at < MERGE_WINDOW_MS) {
    const copy = past.slice();
    copy[copy.length - 1] = { ...last, at: now };
    return copy;
  }
  return [...past.slice(-(UNDO_LIMIT - 1)), { work: current, note, mergeKey, at: now }];
}

export interface UndoStep {
  past: UndoEntry[];
  future: UndoEntry[];
  work: Work;
}

/** Move one snapshot from `past` to `future`; null when there is nothing to undo. */
export function undoStep(
  past: UndoEntry[],
  future: UndoEntry[],
  current: Work,
  now: number,
): UndoStep | null {
  const last = past[past.length - 1];
  if (!last) return null;
  return {
    past: past.slice(0, -1),
    future: [{ work: current, note: last.note, at: now }, ...future],
    work: last.work,
  };
}

/** Move one snapshot from `future` back to `past`; null when there is nothing to redo. */
export function redoStep(
  past: UndoEntry[],
  future: UndoEntry[],
  current: Work,
  now: number,
): UndoStep | null {
  const [first, ...rest] = future;
  if (!first) return null;
  return {
    past: [...past, { work: current, note: first.note, at: now }],
    future: rest,
    work: first.work,
  };
}
