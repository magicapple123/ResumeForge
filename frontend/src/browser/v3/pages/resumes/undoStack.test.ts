// SPDX-License-Identifier: Apache-2.0
/** R12 pure undo/redo stack transitions. */
import { describe, expect, it } from "vitest";
import { emptyWork, type Work } from "./workbenchTypes";
import { MERGE_WINDOW_MS, UNDO_LIMIT, pushUndo, redoStep, undoStep } from "./undoStack";

const w = (title: string): Work => {
  const work = emptyWork(title);
  work.title = title;
  return work;
};

describe("undoStack", () => {
  it("pushes snapshots, caps history and collapses rapid same-key edits", () => {
    const a = w("A");
    const b = w("B");
    expect(pushUndo([], a, "edit", undefined, 1000)).toHaveLength(1);
    const merged = pushUndo(
      pushUndo([], a, "type", "meta:title", 1000),
      b,
      "type",
      "meta:title",
      1500,
    );
    expect(merged).toHaveLength(1);
    expect(merged[0].work).toBe(a);
    expect(merged[0].at).toBe(1500);
    const separated = pushUndo(merged, b, "type", "meta:title", 1500 + MERGE_WINDOW_MS);
    expect(separated).toHaveLength(2);
    expect(separated[1].work).toBe(b);
    const otherKey = pushUndo(merged, b, "other", "meta:job", 1600);
    expect(otherKey).toHaveLength(2);
    let past = pushUndo([], a, "edit", undefined, 0);
    for (let i = 0; i < UNDO_LIMIT + 10; i += 1) {
      past = pushUndo(past, w(`W${i}`), "edit", undefined, i + 1);
    }
    expect(past).toHaveLength(UNDO_LIMIT);
    expect(past[0].work.title).toBe("W10");
    expect(past[past.length - 1].work.title).toBe(`W${UNDO_LIMIT + 9}`);
  });

  it("undo and redo move snapshots between the two stacks", () => {
    const a = w("A");
    const b = w("B");
    const c = w("C");
    const past = pushUndo(pushUndo([], a, "first", undefined, 1), b, "second", undefined, 2);
    expect(undoStep([], [], c, 3)).toBeNull();
    const undone = undoStep(past, [], c, 3);
    expect(undone?.work).toBe(b);
    expect(undone?.past).toHaveLength(1);
    expect(undone?.future[0].work).toBe(c);
    expect(undone?.future[0].at).toBe(3);
    const undoneAgain = undoStep(undone!.past, undone!.future, b, 4);
    expect(undoneAgain?.work).toBe(a);
    expect(undoneAgain?.past).toHaveLength(0);
    expect(undoneAgain?.future.map((e) => e.work.title)).toEqual(["B", "C"]);
    expect(redoStep([], [], a, 5)).toBeNull();
    const redone = redoStep([], undoneAgain!.future, a, 6);
    expect(redone?.work.title).toBe("B");
    expect(redone?.past.map((e) => e.work.title)).toEqual(["A"]);
    expect(redoStep(past, [], c, 7)).toBeNull();
  });
});
