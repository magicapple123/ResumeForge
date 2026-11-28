/**
 * 助手任务条（18A）：只列 source=assistant 的未结束任务；暂停/取消/进度复用首页任务卡。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n";
import type { AgentTask } from "../../../api/agentTasks";
import AssistantTaskStrip from "./AssistantTaskStrip";

const controller = {
  tasks: [] as AgentTask[],
  loading: false,
  error: null as string | null,
  start: vi.fn(),
  resume: vi.fn(),
  pause: vi.fn(),
  cancel: vi.fn(),
};

vi.mock("./useAgentTasks", () => ({
  useAgentTasks: () => controller,
}));

interface MakeTaskOptions {
  params?: AgentTask["params"];
  /** 覆盖最后一步的 output_ref（终态产物，L-02c）。 */
  lastOutputRef?: Record<string, unknown> | null;
}

function makeTask(
  id: number,
  source: string,
  status: AgentTask["status"],
  options: MakeTaskOptions = {},
): AgentTask {
  const steps: AgentTask["steps"] = [
    {
      step_index: 0,
      kind: "read",
      title: "Read records",
      status: "done",
      input_digest: "",
      output_ref: null,
      attempt: 1,
      error: "",
      started_at: null,
      finished_at: null,
    },
    {
      step_index: 1,
      kind: "edit",
      title: "Rewrite entries",
      status: "running",
      input_digest: "",
      output_ref: null,
      attempt: 0,
      error: "",
      started_at: null,
      finished_at: null,
    },
    {
      step_index: 2,
      kind: "save",
      title: "Save draft",
      status: "pending",
      input_digest: "",
      output_ref: null,
      attempt: 0,
      error: "",
      started_at: null,
      finished_at: null,
    },
  ];
  if (options.lastOutputRef !== undefined) {
    steps[steps.length - 1] = { ...steps[steps.length - 1], output_ref: options.lastOutputRef };
  }
  return {
    id,
    conversation_id: null,
    title: `Task ${id}`,
    goal: "",
    status,
    resume_cursor: status === "done" ? 3 : 1,
    source,
    created_at: "2026-11-11T00:00:00",
    updated_at: "2026-11-11T00:00:00",
    finished_at: null,
    error: "",
    steps,
    params: options.params ?? null,
  };
}

/** 已结束分区的展开按钮名（antd 会给汉字插空格，逐字允许空白）。 */
function finishedCountLabel(count: number): RegExp {
  return new RegExp(
    t("tasksCard.finishedCount", { count }).split("").join("\\s*"),
  );
}

/** antd 会给两个汉字的按钮插空格，且图标自带 aria-label：用"逐字允许空白"的正则匹配。 */
function buttonName(key: Parameters<typeof t>[0]): RegExp {
  return new RegExp(t(key).split("").join("\\s*"));
}

function renderStrip() {
  render(
    <AntdApp>
      <AssistantTaskStrip />
    </AntdApp>,
  );
}

afterEach(() => {
  cleanup();
  controller.tasks = [];
  controller.error = null;
  for (const fn of [controller.start, controller.resume, controller.pause, controller.cancel]) {
    fn.mockReset();
  }
});

describe("AssistantTaskStrip", () => {
  it("renders only assistant-created, unfinished tasks", () => {
    controller.tasks = [
      makeTask(1, "assistant", "running"),
      makeTask(2, "reminder", "running"),
      makeTask(3, "assistant", "done"),
    ];
    renderStrip();

    expect(screen.getByText(t("assistantBreadth.tasks.title"))).toBeTruthy();
    expect(screen.getByTestId("agent-task-1")).toBeTruthy();
    expect(screen.queryByTestId("agent-task-2")).toBeNull();
    expect(screen.queryByTestId("agent-task-3")).toBeNull();
  });

  it("renders nothing when there is no assistant task", () => {
    controller.tasks = [makeTask(2, "reminder", "running")];
    renderStrip();
    expect(screen.queryByText(t("assistantBreadth.tasks.title"))).toBeNull();
  });

  it("pauses a running task through the real REST action", () => {
    controller.tasks = [makeTask(1, "assistant", "running")];
    renderStrip();

    fireEvent.click(
      screen.getByRole("button", { name: buttonName("assistantBreadth.tasks.pause") }),
    );
    expect(controller.pause).toHaveBeenCalledWith(1);
  });

  it("collapses the task body from the header action", () => {
    controller.tasks = [makeTask(1, "assistant", "running")];
    renderStrip();

    fireEvent.click(
      screen.getByRole("button", { name: buttonName("assistantBreadth.tasks.hide") }),
    );
    expect(screen.queryByTestId("agent-task-1")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: buttonName("assistantBreadth.tasks.show") }),
    );
    expect(screen.getByTestId("agent-task-1")).toBeTruthy();
  });
});

describe("终态产物任务（L-02c）", () => {
  it("公司调研简报带产物时出现，链接到对应公司的知识库列表", () => {
    controller.tasks = [
      makeTask(4, "assistant", "done", {
        params: { kind: "company_research" },
        lastOutputRef: {
          company: "字节跳动",
          knowledge_id: 12,
          sources: 3,
          points: 5,
          dropped: 1,
          verdict: "ok",
        },
      }),
    ];
    renderStrip();
    fireEvent.click(screen.getByRole("button", { name: finishedCountLabel(1) }));

    expect(screen.getByTestId("agent-task-4")).toBeTruthy();
    expect(screen.getByText(t("assistantBreadth.tasks.landing.knowledge"))).toBeTruthy();
    expect(screen.getByTestId("agent-task-landing-link-4")).toHaveAttribute(
      "href",
      "/knowledge?company=%E5%AD%97%E8%8A%82%E8%B7%B3%E5%8A%A8",
    );
  });

  it("面试复盘带产物时出现，链接到复盘历史", () => {
    controller.tasks = [
      makeTask(5, "assistant", "done", {
        params: { kind: "interview_review" },
        lastOutputRef: { record_id: 7, drills: 2, questions: 3, themes: 1, dropped: 0 },
      }),
    ];
    renderStrip();
    fireEvent.click(screen.getByRole("button", { name: finishedCountLabel(1) }));

    expect(screen.getByTestId("agent-task-5")).toBeTruthy();
    expect(screen.getByText(t("assistantBreadth.tasks.landing.review"))).toBeTruthy();
    expect(screen.getByTestId("agent-task-landing-link-5")).toHaveAttribute("href", "/interview");
  });

  it("panel_review 终态行为不变：报告卡与落点标签都在，无跨页链接", () => {
    controller.tasks = [
      makeTask(7, "assistant", "done", {
        params: { kind: "panel_review" },
        lastOutputRef: {
          summary: { average_score: 80, roles: 3 },
          missing_roles: [],
          conflicts: [],
        },
      }),
    ];
    renderStrip();
    fireEvent.click(screen.getByRole("button", { name: finishedCountLabel(1) }));

    expect(screen.getByTestId("agent-task-7")).toBeTruthy();
    expect(screen.getByTestId("agent-task-report-7")).toBeTruthy();
    expect(screen.getByText(t("assistantBreadth.tasks.landing.panel"))).toBeTruthy();
    expect(screen.queryByTestId("agent-task-landing-link-7")).toBeNull();
  });

  it("终态但没有产物 output_ref 的任务仍不出现", () => {
    controller.tasks = [makeTask(6, "assistant", "done")];
    renderStrip();
    expect(screen.queryByText(t("assistantBreadth.tasks.title"))).toBeNull();
  });

  it("未知 kind 带产物时出现，但不给落点链接", () => {
    controller.tasks = [
      makeTask(8, "assistant", "done", {
        params: { kind: "match_batch" },
        lastOutputRef: { job_id: 1 },
      }),
    ];
    renderStrip();
    fireEvent.click(screen.getByRole("button", { name: finishedCountLabel(1) }));

    expect(screen.getByTestId("agent-task-8")).toBeTruthy();
    expect(screen.queryByTestId("agent-task-landing-8")).toBeNull();
  });
});
