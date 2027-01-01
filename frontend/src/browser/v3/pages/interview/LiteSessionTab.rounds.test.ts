// SPDX-License-Identifier: Apache-2.0
/** RE-03: choosing 12 rounds really creates and shows a 12-round built-in interview. */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Workspace } from "../../../test/env";
import { closeConnection, openWorkspace } from "../../../test/env";
import type { BrowserDatabasePort, BrowserPlatform } from "../../../platform/contracts";
import { BrowserPlatformProvider } from "../../../platform/context";
import { V3Context, type V3ContextValue } from "../../ui/context";
import LiteSessionRoom from "./LiteSessionRoom";
import LiteSessionTab from "./LiteSessionTab";
import { createBank, dedupeKey } from "./liteBankRepo";
import { parseRoomState } from "./liteRoomDraft";
import { getSession, listMessages, listSessions } from "./liteSessionRepo";

function wrap(
  platform: BrowserPlatform,
  go: (to: string) => void,
  child: ReturnType<typeof createElement>,
) {
  const v3 = {
    go,
    message: { warning: () => undefined, error: () => undefined, success: () => undefined },
  } as unknown as V3ContextValue;
  return render(
    createElement(
      AntdApp,
      null,
      createElement(BrowserPlatformProvider, {
        platform,
        children: createElement(V3Context.Provider, { value: v3 }, child),
      }),
    ),
  );
}

function pickOption(label: string, optionText: string): void {
  const input = screen.getByLabelText(label);
  const selector = input.closest(".ant-select") ?? input.parentElement!;
  fireEvent.mouseDown(selector.querySelector(".ant-select-selector") ?? selector);
  const option = screen.getByText(optionText, { selector: ".ant-select-item-option-content" });
  fireEvent.click(option);
}

function selectedText(label: string): string {
  const input = screen.getByLabelText(label);
  const selector = input.closest(".ant-select") ?? input.parentElement!;
  return (selector.textContent ?? "").trim();
}

describe("RE-03 选 12 轮真实跑满 12 轮（组件集成）", () => {
  // i18n-ok: 测试用例标题与中文界面断言
  let workspace: Workspace;
  let db: BrowserDatabasePort;
  let platform: BrowserPlatform;

  beforeAll(async () => {
    workspace = await openWorkspace();
    db = workspace.db;
    platform = { db } as unknown as BrowserPlatform;
  });

  afterAll(() => {
    closeConnection(workspace);
  });

  afterEach(() => {
    cleanup();
  });

  it("技术面 + 内置题库 + 12 轮：落库 12 道不同题，房间显示 第 1 / 12 题", async () => {
    // i18n-ok: 测试用例标题与中文界面断言
    const go = vi.fn();
    wrap(platform, go, createElement(LiteSessionTab));
    await screen.findByRole("button", { name: /开始模拟面试/ }, { timeout: 5000 }); // i18n-ok: 测试用例标题与中文界面断言
    pickOption("面试类型", "技术面"); // i18n-ok: 测试用例标题与中文界面断言
    pickOption("面试轮数", "12"); // i18n-ok: 测试用例标题与中文界面断言
    fireEvent.click(screen.getByRole("button", { name: /开始模拟面试/ })); // i18n-ok: 测试用例标题与中文界面断言

    await waitFor(() => expect(go).toHaveBeenCalled(), { timeout: 5000 });
    const sessionId = Number(String(go.mock.calls[0][0]).split("session=")[1]);
    expect(sessionId).toBeGreaterThan(0);

    const stored = (await getSession(db, sessionId))!;
    expect(stored.rounds).toBe(12);
    expect(stored.rounds_min).toBeNull();
    const parsed = parseRoomState(stored.report._state, 0, false);
    expect(parsed.plan).toHaveLength(12);
    expect(new Set(parsed.plan.map(dedupeKey)).size).toBe(12);
    const messages = await listMessages(db, sessionId);
    expect(messages).toHaveLength(1);
    expect(messages[0].content).toBe(parsed.plan[0]);

    cleanup();
    wrap(
      platform,
      go,
      createElement(LiteSessionRoom, {
        sessionId,
        onExit: () => undefined,
        onReview: () => undefined,
      }),
    );
    await screen.findByText("第 1 / 12 题", {}, { timeout: 5000 }); // i18n-ok: 测试用例标题与中文界面断言
  }, 40000);

  it("内置题库 + 自动轮次：落库 12 轮且不写 rounds_min（离线按真实题数固定）", async () => {
    // i18n-ok: 测试用例标题与中文界面断言
    const go = vi.fn();
    wrap(platform, go, createElement(LiteSessionTab));
    await screen.findByRole("button", { name: /开始模拟面试/ }, { timeout: 5000 }); // i18n-ok: 测试用例标题与中文界面断言
    pickOption("面试轮数", "自动（8–12 轮）"); // i18n-ok: 测试用例标题与中文界面断言
    fireEvent.click(screen.getByRole("button", { name: /开始模拟面试/ })); // i18n-ok: 测试用例标题与中文界面断言

    await waitFor(() => expect(go).toHaveBeenCalled(), { timeout: 5000 });
    const sessionId = Number(String(go.mock.calls[0][0]).split("session=")[1]);
    const stored = await getSession(db, sessionId);
    expect(stored?.rounds).toBe(12);
    expect(stored?.rounds_min).toBeNull();
    const sessions = await listSessions(db);
    expect(sessions.some((item) => item.id === sessionId)).toBe(true);
  }, 40000);

  it("题库只有 2 题：轮次选项不提供 3～12，开始后真实是 2 轮而不是 6 轮", async () => {
    // i18n-ok: 测试用例标题与中文界面断言
    const now = "2026-12-30 09:00:00";
    const jobId = await db.mutate(async (tx) => {
      const result = await tx.run(
        "INSERT INTO job (title, company, location, salary, job_type, description, requirements, additional_info, keywords, source, source_url, posted_at, status, note, favorite, created_at, updated_at) VALUES (?, ?, '', '', '', '', '', '', '[]', '', '', '', '', '', 0, ?, ?)",
        ["短题库岗位", "小公司", now, now], // i18n-ok: 测试用例标题与中文界面断言
      );
      return Number(result.lastInsertRowid);
    });
    const questions = ["题库第一题：请做自我介绍。", "题库第二题：为什么选择这个岗位？"]; // i18n-ok: 测试用例标题与中文界面断言
    await createBank(db, {
      job_id: jobId,
      job_title: "短题库岗位", // i18n-ok: 测试用例标题与中文界面断言
      company: "小公司", // i18n-ok: 测试用例标题与中文界面断言
      resume_id: null,
      resume_title: "",
      groups: [{ type: "基础题", questions: questions.map((question) => ({ question })) }], // i18n-ok: 测试用例标题与中文界面断言
      model: "manual",
    });

    const go = vi.fn();
    wrap(platform, go, createElement(LiteSessionTab));
    await screen.findByRole("button", { name: /开始模拟面试/ }, { timeout: 5000 }); // i18n-ok: 测试用例标题与中文界面断言
    await waitFor(() => expect(selectedText("目标岗位")).toContain("短题库岗位")); // i18n-ok: 测试用例标题与中文界面断言
    pickOption("题目来源", "当前岗位题库"); // i18n-ok: 测试用例标题与中文界面断言
    await waitFor(() => expect(selectedText("面试轮数")).toBe("2")); // i18n-ok: 测试用例标题与中文界面断言
    // Only "2" and auto are offered: rounds that cannot be completed are not selectable.
    fireEvent.mouseDown(
      screen
        .getByLabelText("面试轮数") // i18n-ok: 测试用例标题与中文界面断言
        .closest(".ant-select")
        ?.querySelector(".ant-select-selector") ?? screen.getByLabelText("面试轮数"), // i18n-ok: 测试用例标题与中文界面断言
    );
    expect(screen.queryByText("6", { selector: ".ant-select-item-option-content" })).toBeNull();
    expect(
      screen.getByText("2", { selector: ".ant-select-item-option-content" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText("2", { selector: ".ant-select-item-option-content" }));

    fireEvent.click(screen.getByRole("button", { name: /开始模拟面试/ })); // i18n-ok: 测试用例标题与中文界面断言
    await waitFor(() => expect(go).toHaveBeenCalled(), { timeout: 5000 });
    const sessionId = Number(String(go.mock.calls[0][0]).split("session=")[1]);
    const stored = (await getSession(db, sessionId))!;
    expect(stored.rounds).toBe(2);
    const parsed = parseRoomState(stored.report._state, 0, false);
    expect(parsed.plan).toEqual(questions);
    expect((await listMessages(db, sessionId))[0].content).toBe(questions[0]);

    cleanup();
    wrap(
      platform,
      go,
      createElement(LiteSessionRoom, {
        sessionId,
        onExit: () => undefined,
        onReview: () => undefined,
      }),
    );
    await screen.findByText("第 1 / 2 题", {}, { timeout: 5000 }); // i18n-ok: 测试用例标题与中文界面断言
  }, 40000);
});
