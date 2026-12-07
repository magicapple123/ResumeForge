// SPDX-License-Identifier: Apache-2.0
/**
 * Q14-C 历史记录视图：说明态/结果态入口、打开才请求、master-detail 只读展示、
 * 空/加载/失败三态、重试、以及生成完成后开着历史时刷新一次。
 *
 * 断言定位沿用仓库新测试约定：按钮走 ByRole，fixture 正文用 ASCII；中文界面文案只在
 * textContent 层面核对，不在 ByText 参数里写中文（棘轮口径见 i18n/cjkScan）。
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { App as AntdApp } from "antd";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ResumeSuggestionsModal from "./ResumeSuggestionsModal";
import { generateResumeSuggestions } from "../../../api/resumes";
import {
  getResumeSuggestionHistory,
  type ResumeSuggestionHistoryItem,
} from "../../../api/resumeSuggestionHistory";
import { getSuggestionScanState, resetSuggestionScan } from "../suggestionScanStore";
import { dispatchAiTaskResult } from "../../../utils/aiTaskResultSink";
import type { ResumeSuggestions } from "../../../types";

vi.mock("../../../api/resumes", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  generateResumeSuggestions: vi.fn(),
  reviseResume: vi.fn(),
}));

vi.mock("../../../api/resumeSuggestionHistory", () => ({
  getResumeSuggestionHistory: vi.fn(),
}));

vi.mock("../../../utils/aiTaskEntry", async () => {
  const { createAiTaskEntryBridge } = await import("../../../test/aiTaskEntryBridge");
  return createAiTaskEntryBridge({
    run: async (payload) => {
      const resumeId = Number(payload.resume_id);
      const data = await generateResumeSuggestions(resumeId);
      return { resume_id: resumeId, ...data };
    },
  });
});

const mockedGenerate = vi.mocked(generateResumeSuggestions);
const mockedHistory = vi.mocked(getResumeSuggestionHistory);

function historyItem(overrides: Partial<ResumeSuggestionHistoryItem>): ResumeSuggestionHistoryItem {
  return {
    id: 1,
    created_at: "2026-11-28T14:05:00",
    job_id: null,
    job_title: "General resume",
    company: null,
    suggestions: [],
    chars: 7000,
    limit: 12000,
    can_adopt: null,
    top_section: null,
    ...overrides,
  };
}

function historyFixture(): ResumeSuggestionHistoryItem[] {
  return [
    historyItem({
      id: 2,
      created_at: "2026-11-30T09:30:00",
      job_id: 3,
      job_title: "Frontend Engineer",
      company: "Acme",
      suggestions: [
        {
          priority: "high",
          section: "Projects",
          issue: "H2 Quantified results",
          suggestion: "Add verifiable numbers to the project",
          evidence: ["JD asks for data-driven experience"],
        },
        {
          priority: "low",
          section: "Skills",
          issue: "H3 Tooling gap",
          suggestion: "List the frameworks you know",
          evidence: [],
        },
      ],
    }),
    historyItem({
      id: 1,
      job_title: "General resume",
      suggestions: [
        {
          priority: "medium",
          section: "Education",
          issue: "H1 Evidence missing",
          suggestion: "Clarify relevant coursework",
          evidence: [],
        },
      ],
    }),
  ];
}

function suggestionsPayload(): ResumeSuggestions {
  return {
    job_id: 3,
    job_title: "Frontend Engineer",
    company: "Acme",
    suggestions: [
      {
        priority: "high",
        section: "Projects",
        issue: "Current suggestion issue",
        suggestion: "Current suggestion body",
        evidence: [],
      },
    ],
  };
}

function renderModal(overrides: { open?: boolean; recordId?: number | null } = {}) {
  const props = { open: true, recordId: 9, onClose: vi.fn(), ...overrides };
  return render(
    <AntdApp>
      <ResumeSuggestionsModal {...props} />
    </AntdApp>,
  );
}

beforeEach(() => {
  resetSuggestionScan();
  mockedGenerate.mockReset();
  mockedHistory.mockReset();
});

afterEach(() => {
  cleanup();
  resetSuggestionScan();
  document.body.innerHTML = "";
});

describe("ResumeSuggestionsModal 历史记录视图", () => {
  it("说明态有历史入口；不打开历史就不发请求，打开后按倒序列出条目", async () => {
    mockedHistory.mockResolvedValue({ items: historyFixture() });
    renderModal();

    const openEntry = await screen.findByRole("button", { name: /历史记录/ });
    expect(mockedHistory).not.toHaveBeenCalled();

    fireEvent.click(openEntry);

    await waitFor(() => expect(mockedHistory).toHaveBeenCalledTimes(1));
    expect(mockedHistory.mock.calls[0][0]).toBe(9);
    // 后端按时间倒序返回：最新一条（id 2）在列表最前。
    const firstRow = await screen.findByText("Frontend Engineer");
    const secondRow = screen.getByText("General resume");
    expect(firstRow.compareDocumentPosition(secondRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );

    // 默认选中最新一条，右侧只读展示其建议。
    expect(await screen.findByText("H2 Quantified results")).toBeInTheDocument();
    // 历史只读：没有采纳、没有重新生成。
    expect(screen.queryByRole("button", { name: /采纳并修改/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /重新生成建议/ })).toBeNull();
  });

  it("点击左侧条目，右侧切换为该条目的只读建议", async () => {
    mockedHistory.mockResolvedValue({ items: historyFixture() });
    renderModal();

    fireEvent.click(await screen.findByRole("button", { name: /历史记录/ }));
    await screen.findByText("H2 Quantified results");

    fireEvent.click(screen.getByText("General resume"));

    expect(await screen.findByText("H1 Evidence missing")).toBeInTheDocument();
    expect(screen.queryByText("H2 Quantified results")).toBeNull();
    // 只读提示在详情头部（textContent 核对，不走 ByText 中文断言）。
    expect(screen.getByRole("dialog").textContent).toContain("仅供参考");
    expect(screen.queryByRole("button", { name: /采纳并修改/ })).toBeNull();
  });

  it("空态：还没有生成过建议", async () => {
    mockedHistory.mockResolvedValue({ items: [] });
    renderModal();

    fireEvent.click(await screen.findByRole("button", { name: /历史记录/ }));

    await waitFor(() => expect(mockedHistory).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("rf-empty-watermark")).toBeInTheDocument();
    expect(screen.queryByText("Frontend Engineer")).toBeNull();
  });

  it("加载态展示加载块", async () => {
    let resolveHistory: (value: { items: ResumeSuggestionHistoryItem[] }) => void = () => {};
    mockedHistory.mockReturnValue(
      new Promise((resolve) => {
        resolveHistory = resolve;
      }),
    );
    renderModal();

    fireEvent.click(await screen.findByRole("button", { name: /历史记录/ }));

    await waitFor(() => expect(screen.getByRole("status")).toBeInTheDocument());

    await act(async () => {
      resolveHistory({ items: historyFixture() });
    });
    await screen.findByText("Frontend Engineer");
  });

  it("失败态可重试：首次报错，点重试后重新拉取成功", async () => {
    mockedHistory
      .mockRejectedValueOnce(new Error("history boom"))
      .mockResolvedValue({ items: historyFixture() });
    renderModal();

    fireEvent.click(await screen.findByRole("button", { name: /历史记录/ }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("history boom");

    fireEvent.click(screen.getByRole("button", { name: /重\s*试/ }));

    await screen.findByText("Frontend Engineer");
    expect(mockedHistory).toHaveBeenCalledTimes(2);
  });

  it("结果态同样有历史入口", async () => {
    mockedGenerate.mockResolvedValue(suggestionsPayload());
    mockedHistory.mockResolvedValue({ items: historyFixture() });
    renderModal();

    fireEvent.click(await screen.findByRole("button", { name: /开始生成/ }));
    await screen.findByText("Current suggestion issue");

    const openEntry = await screen.findByRole("button", { name: /历史记录/ });
    fireEvent.click(openEntry);

    await waitFor(() => expect(mockedHistory).toHaveBeenCalledTimes(1));
    await screen.findByText("Frontend Engineer");
  });

  it("生成完成时历史视图开着，刷新一次列表并保留选中项", async () => {
    mockedHistory.mockResolvedValue({ items: historyFixture() });
    renderModal();

    fireEvent.click(await screen.findByRole("button", { name: /历史记录/ }));
    await screen.findByText("H2 Quantified results");
    expect(mockedHistory).toHaveBeenCalledTimes(1);

    // 模拟后台任务在历史视图开着时交付新结果（与真实链路同一条 sink 出口）。
    await act(async () => {
      dispatchAiTaskResult("resume_rewrite", 999, {
        resume_id: 9,
        ...suggestionsPayload(),
      });
    });

    await waitFor(() => expect(mockedHistory).toHaveBeenCalledTimes(2));
    // 选中项仍在（最新一条未消失）：右侧详情不被重置。
    expect(await screen.findByText("H2 Quantified results")).toBeInTheDocument();
    expect(getSuggestionScanState(9).status).toBe("done");
  });
});
