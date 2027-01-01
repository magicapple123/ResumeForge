// SPDX-License-Identifier: Apache-2.0
/** R06: uncommitted interview answer drafts restore only for the same session/round/question. */
import { beforeEach, describe, expect, it } from "vitest";
import {
  clearDraft,
  draftStorageKey,
  parseRoomState,
  questionKeyOf,
  readDraft,
  writeDraft,
} from "./liteRoomDraft";
import type { InterviewMessage } from "./liteRepoShared";

function msg(id: number, role: string, kind?: string): InterviewMessage {
  return {
    id,
    session_id: 7,
    role,
    phase: "main",
    content: `${role}-${id}`,
    context: kind ? { kind } : {},
    status: "ok",
    error: "",
    created_at: "2026-12-30 10:00:00",
  };
}

const STATE = { currentIndex: 0, askedFollowUp: false };

beforeEach(() => {
  window.localStorage.clear();
});

describe("R06 interview answer drafts", () => {
  it("restores the saved answer for the same question after a reload", () => {
    const messages = [msg(1, "assistant", "question")];
    const key = questionKeyOf(STATE, messages);
    writeDraft(7, key, "我的未提交回答");
    expect(readDraft(7, key)).toBe("我的未提交回答");
    // Simulates a fresh page: same session + same question identity reads it back.
    expect(readDraft(7, questionKeyOf({ ...STATE }, messages))).toBe("我的未提交回答");
  });

  it("never mixes drafts between questions, rounds, follow-ups or sessions", () => {
    const first = [msg(1, "assistant", "question")];
    const key1 = questionKeyOf(STATE, first);
    writeDraft(7, key1, "第一题草稿");
    expect(readDraft(8, key1)).toBe("");
    expect(readDraft(7, questionKeyOf({ currentIndex: 1, askedFollowUp: false }, first))).toBe("");
    expect(readDraft(7, questionKeyOf({ currentIndex: 0, askedFollowUp: true }, first))).toBe("");
    expect(readDraft(7, questionKeyOf(STATE, [msg(2, "assistant", "question")]))).toBe("");
  });

  it("clears the draft on submit and keeps storage clean for empty text", () => {
    const key = "0|0|1";
    writeDraft(7, key, "将提交的回答");
    expect(window.localStorage.getItem(draftStorageKey(7))).toBeTruthy();
    clearDraft(7);
    expect(readDraft(7, key)).toBe("");
    writeDraft(7, key, "输入后又清空");
    writeDraft(7, key, "");
    expect(window.localStorage.getItem(draftStorageKey(7))).toBeNull();
  });

  it("ignores corrupted draft payloads and parses stored room state", () => {
    window.localStorage.setItem(draftStorageKey(7), "{not-json");
    expect(readDraft(7, "0|0|1")).toBe("");
    const parsed = parseRoomState(
      { plan: ["q1", "q2"], currentIndex: 1, askedFollowUp: true, elapsed: 42 },
      2,
      false,
    );
    expect(parsed).toEqual({
      plan: ["q1", "q2"],
      currentIndex: 1,
      askedFollowUp: true,
      elapsed: 42,
      answeredCount: 2,
      done: false,
      paused: false,
      rev: 0,
    });
  });
});
