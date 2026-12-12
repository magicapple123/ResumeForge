// SPDX-License-Identifier: Apache-2.0
/**
 * Q-40「本轮计划 / 自检」：计划可折叠、自检只陈述可核对事实。
 *
 * 只钉界面语义：计划默认收起（避免长计划压住回答）、步数取自步骤行数、
 * 自检行在"执行过工具"时出现且空结果用工具名列出。
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { t } from "../../../i18n";
import MessagePlanCheck from "./MessagePlanCheck";

afterEach(() => {
  cleanup();
});

describe("MessagePlanCheck（Q-40）", () => {
  it("没有计划也没有工具调用时整块不渲染", () => {
    const { container } = render(<MessagePlanCheck />);
    expect(container).toBeEmptyDOMElement();
  });

  it("计划默认收起，点开后按行显示步骤", () => {
    render(<MessagePlanCheck plan={"1. step-one\n2. step-two\n- step-three"} />);

    const head = screen.getByTestId("message-plan");
    expect(head).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText(t("assistantUi.plan.steps", { count: 3 }))).toBeInTheDocument();
    expect(screen.queryByText("step-two")).toBeNull();

    fireEvent.click(head);

    expect(head).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("step-one")).toBeInTheDocument();
    expect(screen.getByText("step-two")).toBeInTheDocument();
  });

  it("自检行陈述工具数与空结果工具名，不替模型下结论", () => {
    render(<MessagePlanCheck check={{ tools: 4, empty_results: ["search_knowledge"] }} />);

    const check = screen.getByTestId("message-self-check");
    expect(check.textContent).toContain(t("assistantUi.plan.check", { count: 4 }));
    expect(check.textContent).toContain(
      t("assistantUi.plan.emptyResults", { count: 1, names: "search_knowledge" }),
    );
  });

  it("没有空结果时不出现空结果那句话", () => {
    render(<MessagePlanCheck check={{ tools: 2, empty_results: [] }} />);

    expect(
      screen.queryByText(t("assistantUi.plan.emptyResults", { count: 1, names: "" })),
    ).toBeNull();
    expect(screen.getByTestId("message-self-check")).toBeInTheDocument();
  });

  it("有执行记录对齐结果时，每步显示自己的状态并保留顺序", () => {
    render(
      <MessagePlanCheck
        plan={"1. Search jobs\n2. Read details\n3. Suggest"}
        planSteps={[
          { text: "Search jobs", status: "done" },
          { text: "Read details", status: "failed" },
          { text: "Suggest", status: "pending" },
        ]}
      />,
    );

    fireEvent.click(screen.getByTestId("message-plan"));
    expect(screen.getByTestId("message-plan-step-0").textContent).toContain(
      t("assistantUi.plan.status.done"),
    );
    expect(screen.getByTestId("message-plan-step-1").textContent).toContain(
      t("assistantUi.plan.status.failed"),
    );
    expect(screen.getByTestId("message-plan-step-2").textContent).toContain(
      t("assistantUi.plan.status.pending"),
    );
    expect(screen.getByText("Read details")).toBeInTheDocument();
  });
});
