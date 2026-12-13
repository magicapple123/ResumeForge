// SPDX-License-Identifier: Apache-2.0
/**
 * 模拟面试页回归（用户实测三连 bug 中的两个）：
 *
 * 1. **自动轮数 422**：选「自动」时 rounds_min 曾提交模式开关值 1，被后端
 *    `rounds_min ≥ 3` 拦下（"Input should be greater than or equal to 3"）。
 *    现契约：rounds_min 提交 AUTO_ROUNDS_FLAG（=8，AI 最早第 8 轮起才可收尾——取 3 时
 *    实测常常问 3~4 题就结束），rounds 提交 AUTO_FINISH_MAX_ROUNDS（=12，服务端硬性保险），
 *    且恒有 rounds_min < rounds。
 * 2. **提交回答 404**：回答走 SSE 流式（consumeSSE 不像 request() 会自动补 /api
 *    前缀），漏前缀会打到前端自身源上 → 「请求失败（HTTP 404）」。钉住 URL 必须是
 *    `/api/interview/{id}/answers/stream`，且后端 404 detail（"面试不存在或已被删除"）
 *    原样展示给用户；创建失败（422）则留在设置页、错误可见，绝不进面试界面。
 *
 * SetupTab 用桩替身直接回调 onStart：被测的是 InterviewPage 的 payload 映射与错误
 * 处理，不是 antd 表单交互；题库/面经/复盘面板与报告卡同样桩掉（各自有自己的测试）。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useSearchParams } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import { t } from "../i18n";
import type { InterviewDetail } from "../types";
import InterviewPage from "./InterviewPage";

const apiMocks = vi.hoisted(() => ({
  listInterviews: vi.fn(),
  createInterview: vi.fn(),
  getInterview: vi.fn(),
  deleteInterview: vi.fn(),
  finishInterview: vi.fn(),
  interviewToMaterial: vi.fn(),
}));

/** consumeSSE 替身：只在此文件的用例里注入行为；真实实现另有 stream.test.ts 守着。 */
const streamMocks = vi.hoisted(() => ({ consumeSSE: vi.fn() }));

// 真实导出铺开再覆盖要 mock 的几个：页面一旦导入新函数而替身没有，报错会指向页面
// 代码而不是替身（AssistantPage.test 的同款做法）。
vi.mock("../api/interview", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...apiMocks,
}));
vi.mock("../api/stream", () => streamMocks);

// Q-10 #12：一轮问答现在是**服务端任务**。替身只做两件事：记录发起的任务，以及在需要时
// 把"结果 / 终态"推回调用方（等价于轮询层拿到 succeeded / canceled）。
const aiTaskMocks = vi.hoisted(() => ({
  startAiTask: vi.fn(),
  cancelAiTaskEntry: vi.fn(),
}));
vi.mock("../utils/aiTaskEntry", () => aiTaskMocks);
vi.mock("../features/questionbank/QuestionBankPanel", () => ({
  default: () => <div>题库面板</div>,
}));
vi.mock("../features/interview/InterviewExperiencePanel", () => ({
  default: () => <div>面经面板</div>,
}));
vi.mock("../features/interview/InterviewReviewPanel", () => ({
  default: () => <div>复盘面板</div>,
}));
vi.mock("./interview/ReportCard", () => ({ ReportCard: () => <div>评分报告</div> }));

// SetupTab 桩：`roundsMode` 必须与真实模块一致（InterviewPage 靠它分流「自动 / 指定轮数」）。
const setupStubs = vi.hoisted(() => {
  const base = {
    // 0066：关联岗位与关联简历都是必选，页面直接从 values 里取。
    jobId: 3,
    // 关联简历的值带前缀（#25）：`r:` = 本应用的简历，提交时由 `toInternalResumeId` 还原成 5。
    resumeId: "r:5",
    interviewType: "综合面",
    difficulty: "中级",
    interviewerStyle: "严谨专业",
    focus: "",
    persona: "",
  };
  return {
    autoValues: { ...base, roundsMode: "auto" as const, rounds: 6 },
    fixedValues: { ...base, roundsMode: "custom" as const, rounds: 6 },
    // 问题 5：两侧都用导入文件。这里的材料故意带上 warnings——上传接口的读取 DTO
    // 就是长这样，而写端点 extra="forbid" 不认它。
    materialValues: {
      ...base,
      roundsMode: "custom" as const,
      rounds: 6,
      jobId: undefined,
      resumeId: undefined,
      jobMaterial: {
        name: "jd.txt",
        text: "Backend JD",
        warnings: ["only the first part was read"],
      },
      resumeMaterial: { name: "shot.png", text: "Alex, backend engineer", warnings: [] },
    },
  };
});

vi.mock("./interview/SetupTab", () => ({
  SetupTab: ({ onStart }: { onStart: (values: Record<string, unknown>) => void }) => (
    <div>
      <button type="button" onClick={() => onStart(setupStubs.autoValues)}>
        自动开始（桩）
      </button>
      <button type="button" onClick={() => onStart(setupStubs.fixedValues)}>
        固定开始（桩）
      </button>
      <button type="button" onClick={() => onStart(setupStubs.materialValues)}>
        导入材料开始（桩）
      </button>
    </div>
  ),
}));

function makeDetail(overrides: Partial<InterviewDetail> = {}): InterviewDetail {
  return {
    id: 7,
    title: "综合面 · 中级",
    job_id: 3,
    job_title: "后端开发工程师",
    company: "示例公司",
    resume_id: 5,
    resume_title: "后端版简历",
    duration_seconds: 0,
    interview_type: "综合面",
    difficulty: "中级",
    interviewer_style: "严谨专业",
    rounds: 6,
    rounds_min: null,
    status: "active",
    created_at: "2026-01-01T00:00:00",
    updated_at: "2026-01-01T00:00:00",
    answered_rounds: 0,
    persona: "",
    focus: "",
    model: "test-model",
    report: {},
    messages: [
      {
        id: 1,
        role: "interviewer",
        content: "请先做一个简单的自我介绍。",
        context: {},
        status: "done",
        error: "",
        created_at: "2026-01-01T00:00:00",
      },
    ],
    ...overrides,
  };
}

function CurrentQuery() {
  const [params] = useSearchParams();
  return <output data-testid="current-query">{params.toString()}</output>;
}

function renderPage(initialEntry = "/", showQuery = false) {
  return render(
    <AntdApp>
      <MemoryRouter initialEntries={[initialEntry]}>
        <InterviewPage />
        {showQuery ? <CurrentQuery /> : null}
      </MemoryRouter>
    </AntdApp>,
  );
}

beforeEach(() => {
  // InterviewPage 的新消息滚动 effect 依赖 scrollIntoView，jsdom 未实现。
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  });
  apiMocks.listInterviews.mockResolvedValue([]);
  apiMocks.createInterview.mockReset();
  apiMocks.getInterview.mockReset();
  streamMocks.consumeSSE.mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("InterviewPage：自动轮数提交契约", () => {
  it("选「自动」：rounds_min 提交 8（最早可收尾轮数），rounds 提交硬性保险 12", async () => {
    apiMocks.createInterview.mockResolvedValue(makeDetail({ rounds: 12, rounds_min: 8 }));
    renderPage();

    fireEvent.click(await screen.findByText("自动开始（桩）"));

    await waitFor(() => expect(apiMocks.createInterview).toHaveBeenCalledTimes(1));
    expect(apiMocks.createInterview).toHaveBeenCalledWith(
      expect.objectContaining({
        interview_type: "综合面",
        job_id: 3,
        resume_id: 5,
        rounds: 12,
        // 曾经提交 1 → 后端 422："should be greater than or equal to 3"；
        // 后来取 3（最小合法值）又太早收尾，现在固定 8（AUTO_ROUNDS_FLAG）。
        rounds_min: 8,
      }),
    );
    // 自动模式界面：不显示总轮数，提示按表现收尾。
    expect(await screen.findByText("第 1 轮 · 面试官按表现收尾")).toBeInTheDocument();
  });

  it("固定 6 轮：rounds_min 为 null（固定轮数模式不受影响）", async () => {
    apiMocks.createInterview.mockResolvedValue(makeDetail());
    renderPage();

    fireEvent.click(await screen.findByText("固定开始（桩）"));

    await waitFor(() => expect(apiMocks.createInterview).toHaveBeenCalledTimes(1));
    expect(apiMocks.createInterview).toHaveBeenCalledWith(
      expect.objectContaining({ rounds: 6, rounds_min: null }),
    );
    expect(await screen.findByText("第 1 / 6 轮")).toBeInTheDocument();
  });
});

describe("InterviewPage：材料请求体的字段投影（问题 5）", () => {
  it("两侧都用导入文件：请求体里的材料只有 name / text，不含上传接口的 warnings", async () => {
    apiMocks.createInterview.mockResolvedValue(makeDetail());
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: /导入材料开始/ }));

    await waitFor(() => expect(apiMocks.createInterview).toHaveBeenCalledTimes(1));
    const [payload] = apiMocks.createInterview.mock.calls[0] as [Record<string, unknown>];
    // 写端点 extra="forbid"：键集合必须恰好是 name + text，多一个就 422。
    expect(Object.keys(payload.job_material as object)).toEqual(["name", "text"]);
    expect(Object.keys(payload.resume_material as object)).toEqual(["name", "text"]);
    expect(JSON.stringify(payload)).not.toContain("warnings");
    // 用了文件就不再传记录 id（两侧二选一）。
    expect(payload.job_id).toBeUndefined();
    expect(payload.resume_id).toBeUndefined();
  });
});

describe("InterviewPage：创建失败与提交回答的错误链路", () => {
  it("创建失败（后端 422）：错误可见，留在设置页，不进入面试界面", async () => {
    apiMocks.createInterview.mockRejectedValue(
      new Error("Input should be greater than or equal to 3"),
    );
    renderPage();

    fireEvent.click(await screen.findByText("自动开始（桩）"));

    expect(
      await screen.findByText("Input should be greater than or equal to 3"),
    ).toBeInTheDocument();
    // 关键不变量：失败绝不乐观进入面试房间（否则之后的回答必然 404）。
    expect(screen.queryByText("回到设置")).toBeNull();
    expect(screen.getByText("自动开始（桩）")).toBeInTheDocument();
  });

  it("提交回答：发起的是服务端任务；后端 detail 原样展示，回答放回输入框", async () => {
    apiMocks.createInterview.mockResolvedValue(makeDetail());
    aiTaskMocks.startAiTask.mockRejectedValue(new ApiError("面试不存在或已被删除", 404));
    renderPage();

    fireEvent.click(await screen.findByText("固定开始（桩）"));
    // 0066：进房间先过「准备好了」闸门，作答区才出现（计时也从这一刻开始）。
    fireEvent.click(await screen.findByRole("button", { name: /准备好了/ }));
    const textarea = await screen.findByPlaceholderText(/像真实面试那样回答/);
    fireEvent.change(textarea, { target: { value: "不知道" } });
    fireEvent.click(screen.getByText("提交回答"));

    // 一轮问答提交的是**任务**（kind 与 payload 与后端 handler 一致），不是一条长连接。
    await waitFor(() =>
      expect(aiTaskMocks.startAiTask).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: "interview_turn",
          payload: { session_id: 7, content: "不知道" },
        }),
      ),
    );
    // 用户看到的是后端 detail，不是干巴巴的状态码。
    expect(await screen.findByText("面试不存在或已被删除")).toBeInTheDocument();
    // 回答已放回输入框，用户可以直接重试（页面 catch 的既有约定）。
    await waitFor(() => expect(textarea).toHaveValue("不知道"));
  });
});

describe("InterviewPage：先出现用户内容，再出现「正在思考」", () => {
  it("请求未回包时，用户刚发的那句话在思考气泡**之前**", async () => {
    apiMocks.createInterview.mockResolvedValue(makeDetail());
    // 永不结束的任务：模拟"模型还在生成下一题"的那段时间。
    aiTaskMocks.startAiTask.mockImplementation(async (input: { kind: string }) => ({
      id: 702,
      key: `${input.kind}#702`,
    }));
    renderPage();

    // 用 role 定位桩按钮：新用例不新增中文 `*ByText` 断言行（i18n 棘轮只盯这一种）。
    fireEvent.click(await screen.findByRole("button", { name: /固定开始/ }));
    // 按钮里带图标，可访问名要按正则匹配（`t()` 求值时是中文，正则同样能命中）。
    fireEvent.click(
      await screen.findByRole("button", { name: new RegExp(t("interviewPage.ready.start")) }),
    );
    const textarea = await screen.findByPlaceholderText(/像真实面试那样回答/);
    const content = "我用 Redis 做了缓存分层，QPS 从 800 提到 3600";
    fireEvent.change(textarea, { target: { value: content } });
    fireEvent.click(screen.getByRole("button", { name: t("interview.action.submit") }));

    // 输入框立刻清空，但**那句话必须已经在屏幕上**（否则用户以为没发出去）。
    await waitFor(() => expect(textarea).toHaveValue(""));
    const mine = await screen.findByText(content);
    const thinking = screen.getByText(t("interview.thinking"));

    // 顺序断言：用户气泡在思考气泡之前（compareDocumentPosition 的 FOLLOWING 位）。
    expect(mine.compareDocumentPosition(thinking) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("InterviewPage：面试记录深链", () => {
  it("session_id 直接打开指定面试并清理一次性参数", async () => {
    apiMocks.getInterview.mockResolvedValue(makeDetail({ id: 41, title: "指定面试记录" }));
    renderPage("/interview?tab=session&session_id=41", true);

    await waitFor(() => expect(apiMocks.getInterview).toHaveBeenCalledWith(41));
    expect(await screen.findByRole("button", { name: /回到设置/ })).toBeVisible();
    await waitFor(() => {
      expect(screen.getByTestId("current-query")).not.toHaveTextContent("session_id");
    });
  });
});
