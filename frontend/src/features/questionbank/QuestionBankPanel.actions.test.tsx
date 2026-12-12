// SPDX-License-Identifier: Apache-2.0
/** 个性化题库面板：生成参数载荷、副本落库、继续生成追加去重、答题提示收起展开。 */
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import type { InterviewQuestionItem, QuestionBankGroup } from "../../types";
import {
  cleanupQuestionBankPanel,
  pickJob,
  renderPanel,
  installQuestionBankTaskMock,
  resetQuestionBankMocks,
  RESULT,
} from "../../test/questionBankPanelHarness";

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

// 岗位 / 简历下拉已改为组件内部远程搜索（P0-1）：候选来自这两个 API 的 mock。
const jobsMocks = vi.hoisted(() => ({
  listJobs: vi.fn(),
  getJob: vi.fn(),
}));
const resumesMocks = vi.hoisted(() => ({
  listResumes: vi.fn(),
  getResume: vi.fn(),
}));

vi.mock("../../api/jobs", () => jobsMocks);
vi.mock("../../api/resumes", () => resumesMocks);
// Q-10：生成改成了**服务端任务**，面板不再等 Promise。既有用例的断言不变——替身把老接口
// 的内容接到任务地基上（见 `installQuestionBankTaskMock`）。
const taskMocks = vi.hoisted(() => ({
  startAiTask: vi.fn(),
  attachAiTaskUi: vi.fn(() => () => undefined),
  cancelAiTaskEntry: vi.fn(),
}));
vi.mock("../../utils/aiTaskEntry", () => taskMocks);


beforeEach(() => resetQuestionBankMocks(apiMocks, jobsMocks, resumesMocks));
  installQuestionBankTaskMock(taskMocks, apiMocks);

afterEach(cleanupQuestionBankPanel);

describe("QuestionBankPanel actions", () => {
  it("生成载荷带上补充要求、题量档位、难度与资料开关", async () => {
    apiMocks.generateQuestionBank.mockResolvedValue(RESULT);
    renderPanel({});

    await pickJob("后端开发工程师");
    fireEvent.change(
      screen.getByPlaceholderText(t("questionBankPanel.form.requirementsPlaceholder")),
      { target: { value: "多问量化结果" } },
    );
    fireEvent.click(screen.getByText(t("questionBankPanel.form.perType.many")));
    fireEvent.click(screen.getByText(t("questionBankPanel.form.difficulty.hard")));
    const profileSwitch = document.querySelector(".question-bank-generate-form .ant-switch");
    fireEvent.click(profileSwitch!);

    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(t("questionBankPanel.action.generate")) }),
    );
    await screen.findByText(t("questionBankPanel.summary.total", { count: 3 }));

    expect(apiMocks.generateQuestionBank).toHaveBeenCalledWith(
      expect.objectContaining({
        requirements: "多问量化结果",
        per_type: "many",
        difficulty: "困难",
        include_profile: false,
        existing_questions: [],
      }),
      expect.anything(),
    );
  });

  it("另存为副本连点两次各落一条；不点副本只有自动保存那一条", async () => {
    apiMocks.generateQuestionBank.mockResolvedValue(RESULT);
    apiMocks.saveQuestionBank.mockResolvedValue({ id: 1 });
    renderPanel({});

    await pickJob("后端开发工程师");
    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(t("questionBankPanel.action.generate")) }),
    );
    await screen.findByText(t("questionBankPanel.summary.total", { count: 3 }));
    // 生成成功自动保存一条：不点副本时记录数就是 1。
    expect(apiMocks.saveQuestionBank).toHaveBeenCalledTimes(1);

    const copyButton = () =>
      screen.getByRole("button", { name: new RegExp(t("questionBankPanel.action.saveCopy")) });
    fireEvent.click(copyButton());
    await waitFor(() => expect(apiMocks.saveQuestionBank).toHaveBeenCalledTimes(2));
    // 首次保存收尾（saving 复位）前按钮处于 loading；等它可再点后再连点第二次，
    // 避免撞上 in-flight 守卫被提前 return。
    await waitFor(() =>
      expect(copyButton().closest("button")?.className ?? "").not.toContain("ant-btn-loading"),
    );
    fireEvent.click(copyButton());
    await waitFor(() => expect(apiMocks.saveQuestionBank).toHaveBeenCalledTimes(3));
  });

  it("继续生成把已有题作为 existing_questions 传下去并追加进同一条记录", async () => {
    apiMocks.generateQuestionBank.mockResolvedValueOnce(RESULT);
    apiMocks.saveQuestionBank.mockResolvedValue({ id: 9 });
    const appended = {
      ...RESULT,
      groups: [
        {
          type: "基础题",
          questions: [
            { question: "请自我介绍", purpose: "重复", answer_hint: "x" },
            { question: "你怎么平衡项目优先级", purpose: "深挖", answer_hint: "排期" },
          ],
        },
        { type: "项目深挖题", questions: [] },
        { type: "反问HR题", questions: [] },
      ],
    };
    apiMocks.generateQuestionBank.mockResolvedValueOnce(appended);
    renderPanel({});

    await pickJob("后端开发工程师");
    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(t("questionBankPanel.action.generate")) }),
    );
    await screen.findByText(t("questionBankPanel.summary.total", { count: 3 }));

    fireEvent.click(
      screen.getByRole("button", {
        name: new RegExp(t("questionBankPanel.action.continueGenerate")),
      }),
    );
    await waitFor(() => expect(apiMocks.updateQuestionBank).toHaveBeenCalled());

    const secondPayload = apiMocks.generateQuestionBank.mock.calls[1][0];
    expect(secondPayload.existing_questions).toEqual([
      "请自我介绍",
      "交易系统难点",
      "团队如何协作",
    ]);

    const [recordId, patch] = apiMocks.updateQuestionBank.mock.calls[0];
    expect(recordId).toBe(9);
    const mergedQuestions = patch.groups.flatMap((group: QuestionBankGroup) =>
      group.questions.map((item: InterviewQuestionItem) => item.question),
    );
    expect(mergedQuestions).toContain("请自我介绍");
    expect(mergedQuestions).toContain("你怎么平衡项目优先级");
    // 重复题不二次入库。
    expect(mergedQuestions.filter((q: string) => q === "请自我介绍")).toHaveLength(1);
  });

  it("答题提示默认收起，点「看提示」展开、再点收起", async () => {
    apiMocks.generateQuestionBank.mockResolvedValue(RESULT);
    renderPanel({});
    await pickJob("后端开发工程师");
    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(t("questionBankPanel.action.generate")) }),
    );
    await screen.findByText(t("questionBankPanel.summary.total", { count: 3 }));

    // 默认不渲染提示正文；提示正文取自生成结果夹具的第一条 answer_hint。
    const hintText = RESULT.groups[0].questions[0].answer_hint;
    expect(screen.queryByText(hintText)).not.toBeInTheDocument();
    const hintButtons = screen.getAllByRole("button", {
      name: t("questionBankPanel.action.showHint"),
    });
    expect(hintButtons).toHaveLength(3);

    fireEvent.click(hintButtons[0]);
    expect(await screen.findByText(hintText)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(t("questionBankPanel.action.hideHint")) }),
    );
    await waitFor(() => expect(screen.queryByText(hintText)).not.toBeInTheDocument());
  });
});
