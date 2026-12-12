// SPDX-License-Identifier: Apache-2.0
/**
 * QuestionBankPanel 测试共用夹具、渲染辅助与 mock 重置脚手架。
 *
 * vi.mock 声明必须留在各测试文件内（vitest 的 mock 注册是文件级的）；
 * RESULT 夹具、renderPanel / pickJob 与 mock 复位只有一份实现，即本文件。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Mock } from "vitest";
import QuestionBankPanel from "../features/questionbank/QuestionBankPanel";
import {
  applyQuestionBankResult,
  clearQuestionBankDraft,
  clearQuestionBankResult,
} from "../features/questionbank/questionBankTaskStore";

export interface QuestionBankApiMocks {
  generateQuestionBank: Mock;
  generateQuestionAnswer: Mock;
  reviewQuestionAnswer: Mock;
  updateQuestionBank: Mock;
  listQuestionBanks: Mock;
  saveQuestionBank: Mock;
  deleteQuestionBank: Mock;
}

export interface QuestionBankJobsMocks {
  listJobs: Mock;
  getJob: Mock;
}

export interface QuestionBankResumesMocks {
  listResumes: Mock;
  getResume: Mock;
}

export const RESULT = {
  job_id: 1,
  job_title: "后端开发工程师",
  company: "示例公司",
  resume_id: null,
  llm_used: true,
  notes: [],
  groups: [
    {
      type: "基础题",
      questions: [{ question: "请自我介绍", purpose: "考察表达", answer_hint: "按 STAR 展开" }],
    },
    {
      type: "项目深挖题",
      questions: [{ question: "交易系统难点", purpose: "考察取舍", answer_hint: "说清个人边界" }],
    },
    {
      type: "反问HR题",
      questions: [{ question: "团队如何协作", purpose: "了解团队", answer_hint: "问成长路径" }],
    },
  ],
};

export function renderPanel(props: React.ComponentProps<typeof QuestionBankPanel>) {
  return render(
    <AntdApp>
      <QuestionBankPanel {...props} />
    </AntdApp>,
  );
}

export async function pickJob(optionText: string) {
  const placeholder = screen.getByText("关联岗位（选填，输入关键词搜索）");
  const selector = placeholder.closest(".ant-select-content");
  fireEvent.mouseDown(selector!);
  fireEvent.click(await screen.findByText(optionText));
}

/** 每条用例前的 mock 复位 + 默认返回值（与拆分前的 beforeEach 等价）。 */
export function resetQuestionBankMocks(
  api: QuestionBankApiMocks,
  jobs: QuestionBankJobsMocks,
  resumes: QuestionBankResumesMocks,
): void {
  api.generateQuestionBank.mockReset();
  // 结果与参数草稿都住在模块级 store 里：不清空会把上一用例的题库/表单带到下一用例。
  clearQuestionBankResult();
  clearQuestionBankDraft();
  api.generateQuestionAnswer.mockReset();
  api.listQuestionBanks.mockReset().mockResolvedValue([]);
  api.saveQuestionBank.mockReset();
  api.deleteQuestionBank.mockReset().mockResolvedValue(undefined);
  jobs.listJobs.mockReset().mockResolvedValue({
    items: [{ id: 1, title: "后端开发工程师", company: "" }],
    total: 1,
  });
  jobs.getJob.mockReset().mockResolvedValue({ id: 1, title: "后端开发工程师", company: "" });
  resumes.listResumes.mockReset().mockResolvedValue({ items: [], total: 0 });
  resumes.getResume.mockReset().mockResolvedValue(null);
}

/**
 * Q-10：题库生成已改成**服务端任务**。既有用例只关心"发出去的是什么内容"与"结果回来
 * 后面板怎么变"，所以这里把老接口替身（`generateQuestionBank` 的 mockResolvedValue /
 * mockRejectedValue）接到任务地基上：
 *
 * - `startAiTask` 立刻返回一张任务把手（面板据此登记输入、显示「停止」）；
 * - 替身 resolve 后，用**宏任务**把内容派发给 sink——必须晚于面板注册 `taskId`，
 *   否则结果里的岗位 / 简历标识会是空的；
 * - 替身 reject 时走 `onFinished({status: "failed"})`，与真实轮询层的失败收尾同一条路。
 */
export interface QuestionBankTaskMocks {
  startAiTask: Mock;
  attachAiTaskUi: Mock;
  cancelAiTaskEntry: Mock;
}

export function installQuestionBankTaskMock(
  task: QuestionBankTaskMocks,
  api: { generateQuestionBank: Mock },
): void {
  task.attachAiTaskUi.mockReset();
  task.attachAiTaskUi.mockReturnValue(() => undefined);
  task.cancelAiTaskEntry.mockReset();
  task.cancelAiTaskEntry.mockResolvedValue(undefined);
  let nextId = 1;
  task.startAiTask.mockReset();
  task.startAiTask.mockImplementation(
    (input: {
      payload: Record<string, unknown>;
      onFinished?: (task: { status: string; error?: string }) => void;
    }) => {
      const id = nextId++;
      // 老接口替身只负责提供"内容"：既有用例对 payload 的断言照旧生效。
      api.generateQuestionBank(input.payload, new AbortController().signal).then(
        (data: Record<string, unknown>) => {
          setTimeout(() => applyQuestionBankResult(id, data), 0);
        },
        (error: unknown) => {
          setTimeout(
            () =>
              input.onFinished?.({
                status: "failed",
                error: error instanceof Error ? error.message : "",
              }),
            0,
          );
        },
      );
      return Promise.resolve({ id, key: `question_bank#${id}` });
    },
  );
}

/** 每条用例后的清理：卸载刚渲染的树（与拆分前的 afterEach 等价）。 */
export function cleanupQuestionBankPanel(): void {
  cleanup();
  document.body.innerHTML = "";
}
