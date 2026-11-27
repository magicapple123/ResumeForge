// SPDX-License-Identifier: Apache-2.0
/**
 * #27 写前闸门的任务卡表现：预览 diff、确认写入、成本提示。
 *
 * 守三件事：① 有 `output_ref.preview` 时按钮是「确认写入」并带上当前步骤下标；
 * ② 预览逐条给 before/after 摘要，不是让用户盲点确认；③ 没有预览的老卡仍退回
 * 「去确认」展开步骤，不因为新能力把旧形态弄坏。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentTask, AgentTaskStep } from "../../../api/agentTasks";
import { t } from "../../../i18n";
import AgentTaskRow from "./AgentTaskRow";

function step(
  stepIndex: number,
  status: AgentTaskStep["status"],
  output: Record<string, unknown> | null,
): AgentTaskStep {
  return {
    step_index: stepIndex,
    kind: "approval",
    title: "等你确认",
    status,
    input_digest: "",
    output_ref: output,
    attempt: 1,
    error: "",
    started_at: null,
    finished_at: null,
  };
}

function waitingTask(output: Record<string, unknown> | null): AgentTask {
  return {
    id: 42,
    conversation_id: null,
    title: "流水线改写《测试简历》的 2 条内容",
    goal: "",
    status: "waiting_approval",
    resume_cursor: 4,
    source: "assistant",
    created_at: "2026-11-28T00:00:00",
    updated_at: "2026-11-28T00:00:00",
    finished_at: null,
    error: "",
    params: { kind: "resume_pipeline", cost: { model_calls: 3, est_chars: 640 } },
    steps: [step(0, "done", null), step(4, "waiting_approval", output)],
  };
}

const preview = {
  preview: {
    count: 2,
    items: [
      { item_id: "it_1", before: "负责后端开发", after: "主导后端重构，吞吐提升 7 倍" },
      { item_id: "it_2", before: "熟悉 Python", after: "熟练使用 Python 与 SQLAlchemy" },
    ],
    note: "确认后才会写入简历；放弃任务不会改动这份简历。",
  },
};

function renderRow(task: AgentTask, onApprove = vi.fn()) {
  render(
    <AntdApp>
      <ul>
        <AgentTaskRow
          task={task}
          expanded
          onToggleExpanded={vi.fn()}
          onStart={vi.fn()}
          onResume={vi.fn()}
          onCancel={vi.fn()}
          onApprove={onApprove}
        />
      </ul>
    </AntdApp>,
  );
  return onApprove;
}

afterEach(() => cleanup());

describe("#27 审批预览", () => {
  it("有预览时给逐条 diff 和「确认写入」，点击带当前步骤下标", () => {
    const onApprove = renderRow(waitingTask(preview));
    expect(screen.getByTestId("agent-task-preview-42")).toHaveTextContent("负责后端开发");
    expect(screen.getByTestId("agent-task-preview-42")).toHaveTextContent("主导后端重构");
    fireEvent.click(screen.getByTestId("agent-task-approve-42"));
    expect(onApprove).toHaveBeenCalledWith(42, 4);
  });

  it("成本提示来自 params.cost", () => {
    renderRow(waitingTask(preview));
    expect(screen.getByTestId("agent-task-cost-42")).toHaveTextContent(
      t("assistantUi.tasks.cost", { calls: 3, chars: 640 }),
    );
  });

  it("没有预览的老卡仍显示「去确认」而不是「确认写入」", () => {
    renderRow(waitingTask(null));
    expect(screen.queryByTestId("agent-task-approve-42")).toBeNull();
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toContain(
      t("assistantUi.tasks.action.review"),
    );
  });
});

describe("#27 会诊报告", () => {
  it("done 的 panel_review 展示平均分、缺失视角与分歧", () => {
    const task: AgentTask = {
      ...waitingTask(null),
      status: "done",
      resume_cursor: 2,
      params: { kind: "panel_review", cost: { model_calls: 3, est_chars: 2400 } },
      steps: [
        step(0, "done", { roles: 2, missing: ["interviewer"] }),
        step(1, "done", {
          summary: { average_score: 66.7, roles: 2 },
          conflicts: [{ topic: "招聘方 80 分 vs 面试官 55 分" }],
          missing_roles: ["技术面试官"],
        }),
      ],
    };
    renderRow(task);
    const report = screen.getByTestId("agent-task-report-42");
    expect(report).toHaveTextContent("平均 66.7 分（2 个视角）");
    expect(report).toHaveTextContent("缺少视角：技术面试官");
    expect(report).toHaveTextContent("分歧 1 处");
  });
});
