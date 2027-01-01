// SPDX-License-Identifier: Apache-2.0
/** RE-02: the room keeps a paused clock across remounts and resumes only on an explicit click. */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { Workspace } from "../../../test/env";
import { closeConnection, openWorkspace } from "../../../test/env";
import type { BrowserDatabasePort, BrowserPlatform } from "../../../platform/contracts";
import { BrowserPlatformProvider } from "../../../platform/context";
import { V3Context, type V3ContextValue } from "../../ui/context";
import LiteSessionRoom from "./LiteSessionRoom";
import { parseRoomState } from "./liteRoomDraft";
import { addMessage, createSession, getSession, type SessionInput } from "./liteSessionRepo";

const PLAN = ["第一题：请介绍你自己。", "第二题：请讲一个项目。", "第三题：你的职业规划。"];

function sessionInput(): SessionInput {
  return {
    title: "综合面",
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
    rounds: 3,
    rounds_min: null,
    persona: "",
    focus: "",
    model: "builtin",
    report: {
      source: "builtin",
      answered: 0,
      total: 3,
      _state: {
        plan: PLAN,
        currentIndex: 0,
        askedFollowUp: false,
        elapsed: 0,
        answeredCount: 0,
        done: false,
        paused: false,
        rev: 0,
      },
    },
  };
}

function mountRoom(db: BrowserDatabasePort, sessionId: number) {
  const platform = { db } as unknown as BrowserPlatform;
  const v3 = {
    message: { warning: () => undefined, error: () => undefined, success: () => undefined },
  } as unknown as V3ContextValue;
  return render(
    createElement(
      AntdApp,
      null,
      createElement(BrowserPlatformProvider, {
        platform,
        children: createElement(
          V3Context.Provider,
          { value: v3 },
          createElement(LiteSessionRoom, {
            sessionId,
            onExit: () => undefined,
            onReview: () => undefined,
          }),
        ),
      }),
    ),
  );
}

function clockText(): string {
  return screen.getByText(/^\d+:\d{2}$/).textContent ?? "";
}

function secondsOf(clock: string): number {
  const [minutes, seconds] = clock.split(":");
  return Number(minutes) * 60 + Number(seconds);
}

function setVisibility(next: "visible" | "hidden"): void {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => next,
  });
  document.dispatchEvent(new Event("visibilitychange"));
}

const pauseButton = () => screen.getByRole("button", { name: /暂\s*停/ });
const resumeButton = () => screen.getByRole("button", { name: /继\s*续/ });

describe("RE-02 模拟面试暂停持久化（组件集成）", () => {
  let workspace: Workspace;
  let db: BrowserDatabasePort;

  beforeAll(async () => {
    workspace = await openWorkspace();
    db = workspace.db;
  });

  afterAll(() => {
    closeConnection(workspace);
  });

  afterEach(() => {
    cleanup();
  });

  it("暂停写入 _state 与 elapsed，重挂载后保持暂停，只有点继续才恢复计时", async () => {
    const id = await createSession(db, sessionInput());
    await addMessage(db, id, {
      role: "assistant",
      content: PLAN[0],
      context: { kind: "question", index: 0 },
    });

    const first = mountRoom(db, id);
    await screen.findByText(PLAN[0], {}, { timeout: 5000 });
    // Let the clock tick at least once.
    await waitFor(() => expect(secondsOf(clockText())).toBeGreaterThanOrEqual(1), {
      timeout: 5000,
    });
    fireEvent.click(pauseButton());
    await waitFor(() => expect(resumeButton()).toBeInTheDocument());
    const pausedClock = clockText();
    // The button only flips after the paused snapshot was written.
    const pausedStored = parseRoomState((await getSession(db, id))!.report._state, 0, false);
    expect(pausedStored.paused).toBe(true);
    expect(pausedStored.rev).toBe(1);
    expect(pausedStored.elapsed).toBe(secondsOf(pausedClock));
    expect(pausedStored.plan).toEqual(PLAN);

    // While paused, time does not advance.
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(clockText()).toBe(pausedClock);
    first.unmount();

    // Fresh mount = reload: still paused, same elapsed, resume button visible.
    mountRoom(db, id);
    await screen.findByText(PLAN[0], {}, { timeout: 5000 });
    await waitFor(() => expect(resumeButton()).toBeInTheDocument());
    expect(clockText()).toBe(pausedClock);
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(clockText()).toBe(pausedClock);
    expect(parseRoomState((await getSession(db, id))!.report._state, 0, false).paused).toBe(true);

    // Only the explicit resume click restarts the clock and persists paused:false.
    fireEvent.click(resumeButton());
    await waitFor(() => expect(pauseButton()).toBeInTheDocument());
    const resumed = parseRoomState((await getSession(db, id))!.report._state, 0, false);
    expect(resumed.paused).toBe(false);
    expect(resumed.rev).toBe(2);
    await waitFor(() => expect(secondsOf(clockText())).toBeGreaterThan(secondsOf(pausedClock)), {
      timeout: 5000,
    });

    // Pause again before cleanup so the unmount auto-pause has nothing left to write.
    fireEvent.click(pauseButton());
    await waitFor(() => expect(resumeButton()).toBeInTheDocument());
    const finalState = parseRoomState((await getSession(db, id))!.report._state, 0, false);
    expect(finalState.paused).toBe(true);
  }, 40000);

  it("切到后台（visibilitychange hidden）自动暂停并落库，回到前台也不会自己恢复", async () => {
    const id = await createSession(db, sessionInput());
    await addMessage(db, id, {
      role: "assistant",
      content: PLAN[0],
      context: { kind: "question", index: 0 },
    });
    mountRoom(db, id);
    await screen.findByText(PLAN[0], {}, { timeout: 5000 });
    await waitFor(() => expect(secondsOf(clockText())).toBeGreaterThanOrEqual(1), {
      timeout: 5000,
    });
    try {
      setVisibility("hidden");
      await waitFor(async () => {
        const stored = parseRoomState((await getSession(db, id))!.report._state, 0, false);
        expect(stored.paused).toBe(true);
      });
      await waitFor(() => expect(resumeButton()).toBeInTheDocument());
      const autoPaused = clockText();
      setVisibility("visible");
      // Returning to the foreground must not resume the clock by itself.
      await new Promise((resolve) => setTimeout(resolve, 1200));
      expect(clockText()).toBe(autoPaused);
      expect(resumeButton()).toBeInTheDocument();
    } finally {
      setVisibility("visible");
    }
  }, 40000);
});
