// SPDX-License-Identifier: Apache-2.0
/** RE-02: pause persistence, elapsed clock and monotonic rev write guard. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Workspace } from "../../../test/env";
import { closeConnection, openWorkspace } from "../../../test/env";
import type { BrowserDatabasePort } from "../../../platform/contracts";
import { parseRoomState } from "./liteRoomDraft";
import {
  computeElapsed,
  nextRev,
  nextRoomState,
  shouldAcceptRoomWrite,
  shouldFinishAutoRound,
  type RoomState,
} from "./liteRoomState";
import { createSession, getSession, saveSessionReport, type SessionInput } from "./liteSessionRepo";

function room(patch: Partial<RoomState> = {}): RoomState {
  return {
    plan: ["q1", "q2", "q3"],
    currentIndex: 0,
    askedFollowUp: false,
    elapsed: 10,
    answeredCount: 0,
    done: false,
    paused: false,
    rev: 1,
    ...patch,
  };
}

function input(patch: Partial<SessionInput> = {}): SessionInput {
  return {
    title: "测试面试",
    job_id: null,
    job_title: "通用练习",
    company: "",
    resume_id: null,
    resume_title: "",
    job_material_name: "",
    job_material_text: "",
    resume_material_name: "",
    resume_material_text: "",
    duration_seconds: 0,
    interview_type: "综合面",
    difficulty: "中级",
    interviewer_style: "严谨专业",
    rounds: 6,
    persona: "",
    focus: "",
    model: "builtin",
    report: { source: "builtin", answered: 0, total: 6, _state: { ...room(), plan: [], rev: 0 } },
    ...patch,
  };
}

describe("RE-02 parseRoomState 暂停 / 用时兼容", () => {
  it("旧会话没有 paused/rev 字段时默认未暂停、rounds 旧值原样保留", () => {
    const parsed = parseRoomState(
      { plan: ["q1", "q2"], currentIndex: 1, askedFollowUp: false, elapsed: 37 },
      2,
      false,
    );
    expect(parsed).toEqual({
      plan: ["q1", "q2"],
      currentIndex: 1,
      askedFollowUp: false,
      elapsed: 37,
      answeredCount: 2,
      done: false,
      paused: false,
      rev: 0,
    });
  });

  it("保存的 paused / elapsed / rev 在刷新后原样恢复", () => {
    const parsed = parseRoomState(
      { plan: ["q1"], elapsed: 64, paused: true, rev: 7, answeredCount: 1 },
      1,
      false,
    );
    expect(parsed.paused).toBe(true);
    expect(parsed.elapsed).toBe(64);
    expect(parsed.rev).toBe(7);
  });

  it("已结束的会话永远不再处于暂停态，非法 elapsed 归零", () => {
    const parsed = parseRoomState({ elapsed: -5, paused: true, done: true }, 1, true);
    expect(parsed.paused).toBe(false);
    expect(parsed.elapsed).toBe(0);
    expect(parsed.done).toBe(true);
  });
});

describe("RE-02 纯状态机", () => {
  it("computeElapsed 只在运行中累计，暂停 / 结束 / 负数都不走表", () => {
    expect(computeElapsed(room({ paused: false }), 3500)).toBe(13);
    expect(computeElapsed(room({ paused: true }), 3500)).toBe(10);
    expect(computeElapsed(room({ done: true }), 3500)).toBe(10);
    expect(computeElapsed(room({ paused: false }), -3500)).toBe(10);
    expect(computeElapsed(room({ paused: false }), Number.NaN)).toBe(10);
  });

  it("nextRev / nextRoomState 单调递增且不修改入参", () => {
    expect(nextRev(null)).toBe(1);
    expect(nextRev({ rev: 0 })).toBe(1);
    expect(nextRev({ rev: 7 })).toBe(8);
    const before = room({ rev: 4, paused: false });
    const next = nextRoomState(before, { paused: true, elapsed: 22 });
    expect(next).toEqual({ ...before, paused: true, elapsed: 22, rev: 5 });
    expect(before.paused).toBe(false);
    expect(before.rev).toBe(4);
    expect(nextRoomState(before).rev).toBe(5);
  });

  it("shouldFinishAutoRound：自动模式最早 8 轮才收尾，最晚 12 轮结束", () => {
    const auto = { rounds: 12, roundsMin: 8 };
    expect(shouldFinishAutoRound({ ...auto, answeredCount: 5, turnDone: true })).toBe(false);
    expect(shouldFinishAutoRound({ ...auto, answeredCount: 8, turnDone: true })).toBe(true);
    expect(shouldFinishAutoRound({ ...auto, answeredCount: 8, turnDone: false })).toBe(false);
    expect(shouldFinishAutoRound({ ...auto, answeredCount: 11, turnDone: false })).toBe(false);
    expect(shouldFinishAutoRound({ ...auto, answeredCount: 12, turnDone: false })).toBe(true);
    expect(shouldFinishAutoRound({ ...auto, answeredCount: 12, turnDone: true })).toBe(true);
  });

  it("shouldFinishAutoRound：固定轮次模式仍按模型 done 或答满结束", () => {
    const fixed = { rounds: 6, roundsMin: null };
    expect(shouldFinishAutoRound({ ...fixed, answeredCount: 2, turnDone: true })).toBe(true);
    expect(shouldFinishAutoRound({ ...fixed, answeredCount: 5, turnDone: false })).toBe(false);
    expect(shouldFinishAutoRound({ ...fixed, answeredCount: 6, turnDone: false })).toBe(true);
  });
});

describe("RE-02 rev 单调写保护（纯函数）", () => {
  it("旧 rev 的延迟写入被拒绝", () => {
    expect(shouldAcceptRoomWrite(room({ rev: 5 }), room({ rev: 4, elapsed: 99 }))).toBe(false);
    expect(shouldAcceptRoomWrite(room({ rev: 5 }), room({ rev: 6, elapsed: 11 }))).toBe(true);
  });

  it("同 rev 的陈旧写入不得把 paused 改回 false 或把 elapsed 改小", () => {
    const paused = room({ rev: 5, paused: true, elapsed: 30 });
    expect(shouldAcceptRoomWrite(paused, room({ rev: 5, paused: false, elapsed: 40 }))).toBe(false);
    expect(shouldAcceptRoomWrite(paused, room({ rev: 5, paused: true, elapsed: 29 }))).toBe(false);
    expect(shouldAcceptRoomWrite(paused, room({ rev: 5, paused: true, elapsed: 30 }))).toBe(true);
    // 显式「继续」会带更高的 rev，允许解除暂停
    expect(shouldAcceptRoomWrite(paused, room({ rev: 6, paused: false, elapsed: 30 }))).toBe(true);
  });

  it("任何写入都不能把 elapsed 改小，也不能让已结束的面试复活", () => {
    expect(
      shouldAcceptRoomWrite(room({ rev: 3, elapsed: 50 }), room({ rev: 9, elapsed: 49 })),
    ).toBe(false);
    const finished = room({ rev: 6, done: true, elapsed: 80 });
    expect(shouldAcceptRoomWrite(finished, room({ rev: 7, done: false, elapsed: 90 }))).toBe(false);
    expect(shouldAcceptRoomWrite(finished, room({ rev: 7, done: true, elapsed: 90 }))).toBe(true);
  });

  it("没有 _state 的旧式写入保持兼容", () => {
    expect(shouldAcceptRoomWrite(undefined, undefined)).toBe(true);
    expect(shouldAcceptRoomWrite(room({ rev: 3 }), { elapsed: 1, rev: 1 })).toBe(false);
  });
});

describe("RE-02 落库往返与 CAS（真实 SQLite 工作区）", () => {
  let workspace: Workspace;
  let db: BrowserDatabasePort;

  beforeAll(async () => {
    workspace = await openWorkspace();
    db = workspace.db;
  });

  afterAll(() => {
    closeConnection(workspace);
  });

  it("createSession 写入 rounds_min 与初始 _state，并可重新读出", async () => {
    const id = await createSession(
      db,
      input({
        rounds: 12,
        rounds_min: 8,
        report: { source: "direct", _state: { ...room(), rev: 0 } },
      }),
    );
    const stored = await getSession(db, id);
    expect(stored?.rounds).toBe(12);
    expect(stored?.rounds_min).toBe(8);
    const parsed = parseRoomState(stored?.report._state, 0, false);
    expect(parsed).toEqual({ ...room(), rev: 0 });
  });

  it("暂停写入后刷新可恢复 paused / elapsed，旧 rev 写入被仓储层拒绝", async () => {
    const id = await createSession(db, input());
    const session = (await getSession(db, id))!;

    // 暂停：paused=true、elapsed 取当前值，rev 从 0 → 1
    const pausedState = room({ paused: true, elapsed: 12, rev: 1 });
    const pausedOk = await saveSessionReport(
      db,
      id,
      { ...session.report, _state: pausedState },
      { status: "active", durationSeconds: 12 },
    );
    expect(pausedOk).toBe(true);

    // 延迟到达的旧快照（rev 0、未暂停、用时更小）必须被拒绝且不改库
    const staleState = room({ paused: false, elapsed: 9, rev: 0 });
    const staleOk = await saveSessionReport(
      db,
      id,
      { ...session.report, _state: staleState },
      { status: "active", durationSeconds: 9 },
    );
    expect(staleOk).toBe(false);

    // 同 rev 的重复写入不能把 paused 改回 false
    const dupState = room({ paused: false, elapsed: 12, rev: 1 });
    const dupOk = await saveSessionReport(
      db,
      id,
      { ...session.report, _state: dupState },
      { status: "active", durationSeconds: 12 },
    );
    expect(dupOk).toBe(false);

    const reloaded = (await getSession(db, id))!;
    const parsed = parseRoomState(reloaded.report._state, 0, false);
    expect(parsed.paused).toBe(true);
    expect(parsed.elapsed).toBe(12);
    expect(parsed.rev).toBe(1);
    expect(reloaded.duration_seconds).toBe(12);

    // 用户点「继续」：rev 1 → 2 且 paused=false 落库
    const resumed = room({ paused: false, elapsed: 12, rev: 2 });
    const resumedOk = await saveSessionReport(
      db,
      id,
      { ...reloaded.report, _state: resumed },
      { status: "active", durationSeconds: 12 },
    );
    expect(resumedOk).toBe(true);
    const afterResume = (await getSession(db, id))!;
    const parsedResume = parseRoomState(afterResume.report._state, 0, false);
    expect(parsedResume.paused).toBe(false);
    expect(parsedResume.rev).toBe(2);
  });

  it("AI 报告写入（更高 rev）不被陈旧 saver 覆盖，已结束会话不接受 active 回写", async () => {
    const id = await createSession(db, input());
    const session = (await getSession(db, id))!;
    const finishedState = room({ done: true, paused: false, elapsed: 40, rev: 3 });
    const ok = await saveSessionReport(
      db,
      id,
      { ...session.report, graded: true, score: 88, _state: finishedState },
      { status: "finished", durationSeconds: 40 },
    );
    expect(ok).toBe(true);

    // 旧 saver：rev 2 < 3 被拒绝
    const staleSaver = room({ done: false, paused: false, elapsed: 41, rev: 2 });
    const staleOk = await saveSessionReport(
      db,
      id,
      { ...session.report, _state: staleSaver },
      { status: "active", durationSeconds: 41 },
    );
    expect(staleOk).toBe(false);

    // 即便 rev 更高，已结束的 done 状态也不允许被改回未结束 / active
    const resurrect = room({ done: false, paused: false, elapsed: 45, rev: 9 });
    const resurrectOk = await saveSessionReport(
      db,
      id,
      { ...session.report, _state: resurrect },
      { status: "active", durationSeconds: 45 },
    );
    expect(resurrectOk).toBe(false);

    const stored = (await getSession(db, id))!;
    expect(stored.status).toBe("finished");
    expect(stored.report.score).toBe(88);
    expect(stored.report.graded).toBe(true);
    const parsed = parseRoomState(stored.report._state, 0, true);
    expect(parsed.done).toBe(true);
    expect(parsed.elapsed).toBe(40);
  });
});
