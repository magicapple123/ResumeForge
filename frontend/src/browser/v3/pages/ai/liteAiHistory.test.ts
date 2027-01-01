// SPDX-License-Identifier: Apache-2.0
/** R16: AI hub exposes all eight tasks and replays saved history without calling the model. */
import { App as AntdApp } from "antd";
import { createElement } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterAll, describe, expect, it, vi } from "vitest";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import { createAiService } from "../../../core/ai/service";
import type { BrowserPlatform } from "../../../platform/contracts";
import { BrowserPlatformProvider } from "../../../platform/context";
import { closeConnection, openWorkspace, type Workspace } from "../../../test/env";
import { MemoryPrefs, MemorySecrets } from "../../../core/ai/__tests__/testSupport";
import V3Standalone from "../../shell/V3Standalone";
import AiPage from "./AiPage";

const REVIEW = {
  score: 91,
  summary: "回答有条理，数据支撑充分。", // i18n-ok: 测试夹具中文数据/断言
  strengths: ["结论先行"], // i18n-ok: 测试夹具中文数据/断言
  weaknesses: ["追问准备不足"], // i18n-ok: 测试夹具中文数据/断言
  suggestions: ["补充量化结果"], // i18n-ok: 测试夹具中文数据/断言
  questions: ["还有哪些改进空间？"], // i18n-ok: 测试夹具中文数据/断言
};

const workspaces: Workspace[] = [];

afterAll(() => {
  for (const workspace of workspaces) closeConnection(workspace);
});

describe("AiPage task entries and history playback", () => {
  it("lists all eight tasks and opens a saved structured result without any network call", async () => {
    const workspace = await openWorkspace();
    workspaces.push(workspace);
    const fetchImpl = vi.fn();
    const service = createAiService({
      store: new MemorySecrets().asStore(),
      prefs: new MemoryPrefs(),
      db: workspace.db,
      now: () => new Date("2026-12-30T10:00:00.000Z"),
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await service.saveHistory({
      workflow: "interview_review",
      mode: "direct",
      provider: "deepseek",
      model: "test-model",
      title: "星河科技一面", // i18n-ok: 测试夹具中文数据/断言
      jobId: null,
      resumeId: null,
      promptText: "saved-prompt-text",
      rawText: JSON.stringify(REVIEW),
      result: REVIEW,
    });
    const platform = { db: workspace.db, ai: service } as unknown as BrowserPlatform;
    render(
      createElement(
        AntdApp,
        null,
        createElement(BrowserPlatformProvider, {
          platform,
          children: createElement(
            MemoryRouter,
            { initialEntries: ["/ai"] },
            createElement(V3Standalone, { children: createElement(AiPage, null) }),
          ),
        }),
      ),
    );

    for (const label of [
      V3.lite_ai_task_job_extract,
      V3.lite_ai_task_job_analyze,
      V3.lite_ai_task_job_match,
      V3.lite_ai_task_job_batch,
      V3.lite_ai_task_interview_prep,
      V3.lite_ai_task_interview_turn,
      V3.lite_ai_task_answer_grade,
      V3.lite_ai_task_interview_review,
    ]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }

    await screen.findByText("星河科技一面"); // i18n-ok: 测试夹具中文数据/断言
    fireEvent.click(screen.getByRole("button", { name: V3.lite_ai_view_result }));
    await waitFor(() => expect(screen.getByTestId("ai-result-saved-source")).toBeTruthy());
    expect(screen.getByText(REVIEW.summary)).toBeTruthy();
    expect(
      screen.getAllByText((_content, node) =>
        (node?.textContent ?? "").includes(`${V3.lite_room_score} 91`),
      ).length,
    ).toBeGreaterThan(0);
    expect(screen.getByDisplayValue("saved-prompt-text")).toBeTruthy();
    expect(screen.getByDisplayValue(JSON.stringify(REVIEW))).toBeTruthy();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
