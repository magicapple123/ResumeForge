// SPDX-License-Identifier: Apache-2.0
/**
 * 题库生成的任务化（Q-10 · #17）：起的是**服务端任务**、结果回来怎么办、停止真的取消、
 * 切页回来参数还在。
 *
 * 与 `QuestionBankPanel.test.tsx` 的分工：那边用"老接口替身"跑内容与排版；这里换掉
 * `aiTaskEntry` 本身，钉住"发起了什么任务"这条协议。
 */
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import {
  cleanupQuestionBankPanel,
  pickJob,
  renderPanel,
  resetQuestionBankMocks,
  RESULT,
} from "../../test/questionBankPanelHarness";
import { applyQuestionBankResult, readQuestionBankDraft } from "./questionBankTaskStore";

const apiMocks = vi.hoisted(() => ({
  generateQuestionBank: vi.fn(),
  generateQuestionAnswer: vi.fn(),
  reviewQuestionAnswer: vi.fn(),
  updateQuestionBank: vi.fn(),
  listQuestionBanks: vi.fn(),
  saveQuestionBank: vi.fn(),
  deleteQuestionBank: vi.fn(),
}));

vi.mock("../../api/interview", () => apiMocks);

const jobsMocks = vi.hoisted(() => ({ listJobs: vi.fn(), getJob: vi.fn() }));
const resumesMocks = vi.hoisted(() => ({ listResumes: vi.fn(), getResume: vi.fn() }));
vi.mock("../../api/jobs", () => jobsMocks);
vi.mock("../../api/resumes", () => resumesMocks);

const taskMocks = vi.hoisted(() => ({
  startAiTask: vi.fn(),
  attachAiTaskUi: vi.fn(() => () => undefined),
  cancelAiTaskEntry: vi.fn(),
}));
vi.mock("../../utils/aiTaskEntry", () => taskMocks);

/** 题库的生成结果（三类各一道，与后端 `result_ref` 同形）。 */
function taskResult(overrides: Record<string, unknown> = {}) {
  return {
    groups: RESULT.groups,
    notes: [],
    ...overrides,
  };
}

/** 生成一次并让任务"跑完"：两次点击之间要等登记键挂上。 */
async function startAndFinish(result = taskResult()) {
  fireEvent.click(
    screen.getByRole("button", { name: new RegExp(t("questionBankPanel.action.generate")) }),
  );
  await waitFor(() => expect(taskMocks.attachAiTaskUi).toHaveBeenCalled());
  const calls = taskMocks.startAiTask.mock.calls;
  const input = calls[calls.length - 1]?.[0] as unknown;
  const id = startedIds[startedIds.length - 1];
  await act(async () => {
    applyQuestionBankResult(id, result);
  });
  return input as { kind: string; payload: Record<string, unknown> };
}

let startedIds: number[] = [];

beforeEach(() => {
  startedIds = [];
  resetQuestionBankMocks(apiMocks, jobsMocks, resumesMocks);
  // 本文件自己控制"任务何时跑完"，所以不复用老接口替身的接线。
  taskMocks.startAiTask.mockReset();
  taskMocks.attachAiTaskUi.mockReset();
  taskMocks.attachAiTaskUi.mockReturnValue(() => undefined);
  taskMocks.cancelAiTaskEntry.mockReset();
  taskMocks.cancelAiTaskEntry.mockResolvedValue(undefined);
  let nextId = 1;
  taskMocks.startAiTask.mockImplementation(async () => {
    const id = nextId++;
    startedIds.push(id);
    return { id, key: `question_bank#${id}` };
  });
  apiMocks.saveQuestionBank.mockResolvedValue({ id: 7 });
});

afterEach(cleanupQuestionBankPanel);

describe("QuestionBankPanel 的任务化（Q-10）", () => {
  it("生成走服务端任务：kind 与 payload 里的材料 / 参数都对得上", async () => {
    renderPanel({});
    await pickJob("后端开发工程师");

    fireEvent.change(
      screen.getByPlaceholderText(t("questionBankPanel.form.requirementsPlaceholder")),
      { target: { value: "多问量化结果" } },
    );
    const call = await startAndFinish();

    expect(call).toEqual(
      expect.objectContaining({
        kind: "question_bank",
        payload: expect.objectContaining({
          job_id: 1,
          requirements: "多问量化结果",
          per_type: "normal",
          difficulty: "",
          include_profile: true,
          existing_questions: [],
        }),
        label: t("questionBankPanel.task.label"),
      }),
    );
    // 结果回到界面并自动落一条历史（无需手点保存）。
    expect(
      await screen.findByText(t("questionBankPanel.summary.total", { count: 3 })),
    ).toBeInTheDocument();
    await waitFor(() => expect(apiMocks.saveQuestionBank).toHaveBeenCalledTimes(1));
  });

  it("已有题库时，后台结果先问再替换", async () => {
    renderPanel({});
    await pickJob("后端开发工程师");
    await startAndFinish();
    await screen.findByText(t("questionBankPanel.summary.total", { count: 3 }));

    await act(async () => {
      applyQuestionBankResult(99, {
        groups: [
          {
            type: "基础题",
            questions: [{ question: "新的一题", purpose: "P", answer_hint: "H" }],
          },
        ],
        notes: [],
      });
    });

    const confirmRoot = await waitFor(() => {
      const node = document.querySelector(".ant-modal-confirm");
      expect(node).not.toBeNull();
      return node as HTMLElement;
    });
    expect(confirmRoot.textContent).toContain(t("questionBankPanel.replace.title"));
    fireEvent.click(
      within(confirmRoot).getByRole("button", {
        name: new RegExp(Array.from(t("questionBankPanel.replace.confirm")).join("\\s*")),
      }),
    );

    expect(
      await screen.findByText(t("questionBankPanel.summary.total", { count: 1 })),
    ).toBeInTheDocument();
  });

  it("生成中给「停止」：点了取消服务端任务并回到可再点", async () => {
    renderPanel({});
    await pickJob("后端开发工程师");

    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(t("questionBankPanel.action.generate")) }),
    );
    const stop = await screen.findByTestId("abort-request");

    fireEvent.click(stop);

    await waitFor(() =>
      expect(taskMocks.cancelAiTaskEntry).toHaveBeenCalledWith("question_bank#1"),
    );
    await waitFor(() => expect(screen.queryByTestId("abort-request")).toBeNull());
    expect(
      screen.getByRole("button", { name: new RegExp(t("questionBankPanel.action.generate")) }),
    ).toBeEnabled();
  });

  it("切页回来生成参数还在（草稿恢复）", async () => {
    const first = renderPanel({});
    fireEvent.change(
      screen.getByPlaceholderText(t("questionBankPanel.form.requirementsPlaceholder")),
      { target: { value: "只看项目经历" } },
    );
    fireEvent.click(screen.getByText(t("questionBankPanel.form.perType.many")));
    fireEvent.click(screen.getByText(t("questionBankPanel.form.difficulty.hard")));
    await waitFor(() => expect(readQuestionBankDraft()?.perType).toBe("many"));
    first.unmount();

    renderPanel({});

    expect(
      (
        screen.getByPlaceholderText(
          t("questionBankPanel.form.requirementsPlaceholder"),
        ) as HTMLTextAreaElement
      ).value,
    ).toBe("只看项目经历");
    expect(readQuestionBankDraft()?.difficulty).toBe("困难");
  });
});
