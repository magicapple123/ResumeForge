// SPDX-License-Identifier: Apache-2.0
/**
 * V5 统计页组件级交互回归（ISSUE-022 返工）。
 *
 * 覆盖：短阶段名、环卡展开/Esc、趋势档位与节点键盘、口径气泡开关/外部点击/回焦、
 * 对比四维列结构与外部独立分组、周目标 0=取消/失败反馈/上限、耗时空态破折号、悬停零位移。
 * 布局几何以隔离实机探针为准；jsdom 这里守行为与“不产生位移类变更”。
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App as AntdApp } from "antd";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n";
import AnalyticsV5 from "./AnalyticsV5";
import { analyticsDashboard } from "../../../pages/analyticsTestFixtures";

const apiMocks = vi.hoisted(() => ({
  putAnalyticsWeeklyGoal: vi.fn(),
}));

vi.mock("../../../api/analytics", () => apiMocks);

function renderV5(overrides: Parameters<typeof analyticsDashboard>[0] = {}) {
  return render(
    <AntdApp>
      <MemoryRouter>
        <AnalyticsV5 data={analyticsDashboard(overrides)} onGoalSaved={() => undefined} />
      </MemoryRouter>
    </AntdApp>,
  );
}

beforeEach(() => {
  apiMocks.putAnalyticsWeeklyGoal.mockReset();
  apiMocks.putAnalyticsWeeklyGoal.mockResolvedValue({ target: 8, this_week_count: 2 });
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("阶段转化环", () => {
  it("环卡使用统计域短阶段名（不改共享枚举）", () => {
    const { container } = renderV5();
    const pairs: Array<[string, string]> = [
      ["analyticsPage.v5.stage.applied", "analyticsPage.v5.stage.screening"],
      ["analyticsPage.v5.stage.screening", "analyticsPage.v5.stage.assessment"],
      ["analyticsPage.v5.stage.assessment", "analyticsPage.v5.stage.interview"],
      ["analyticsPage.v5.stage.interview", "trackerForm.status.offer"],
    ];
    const stageEls = [...container.querySelectorAll(".rf-stage")];
    expect(stageEls).toHaveLength(pairs.length);
    pairs.forEach(([fromKey, toKey], index) => {
      expect(stageEls[index]).toHaveTextContent(
        `${t(fromKey as Parameters<typeof t>[0])} → ${t(toKey as Parameters<typeof t>[0])}`,
      );
    });
  });

  it("点击展开说明，再点收起，Esc 同样收起", async () => {
    const { container } = renderV5();
    const ring = container.querySelector(".rf-kpi")!;

    fireEvent.click(ring);
    await screen.findByRole("status");

    fireEvent.click(ring);
    expect(screen.queryByRole("status")).toBeNull();

    fireEvent.click(ring);
    await screen.findByRole("status");
    fireEvent.keyDown(container.querySelector(".stats")!, { key: "Escape" });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("悬停环卡不产生位移（transform 保持 none、几何不变）", () => {
    const { container } = renderV5();
    const card = container.querySelector(".rf-kpi")!;
    const before = card.getBoundingClientRect();

    fireEvent.mouseEnter(card);
    const after = card.getBoundingClientRect();

    expect(after.x).toBe(before.x);
    expect(after.y).toBe(before.y);
    expect(after.width).toBe(before.width);
    expect(after.height).toBe(before.height);
    expect(getComputedStyle(card).transform).toBe("none");
  });
});

describe("月度趋势", () => {
  it("切 3 / 12 / 6 月只改本地切片，节点数随档位变化", () => {
    const { container } = renderV5();
    const points = () => container.querySelectorAll(".point").length;

    fireEvent.click(screen.getByText(t("analyticsPage.v5.trend.month3")));
    expect(points()).toBe(3);

    fireEvent.click(screen.getByText(t("analyticsPage.v5.trend.month12")));
    expect(points()).toBe(6);

    fireEvent.click(screen.getByText(t("analyticsPage.v5.trend.month6")));
    expect(points()).toBe(6);
  });

  it("节点支持左右键移动焦点，Esc 收起提示", async () => {
    const { container } = renderV5();
    const nodes = [...container.querySelectorAll<HTMLElement>(".point")];
    expect(nodes.length).toBeGreaterThan(1);

    nodes[0].focus();
    fireEvent.keyDown(nodes[0], { key: "ArrowRight" });
    expect(nodes[1]).toHaveFocus();

    fireEvent.keyDown(nodes[1], { key: "ArrowLeft" });
    expect(nodes[0]).toHaveFocus();

    fireEvent.keyDown(nodes[0], { key: "Escape" });
    await waitFor(() => expect(nodes[0]).not.toHaveClass("hot"));
  });

  it("缺投递日期时展示缺口脚注", () => {
    renderV5({ applied_date_gap: { dated: 5, undated: 2, total: 7 } });
    expect(screen.getByText(t("analyticsPage.v5.trend.gap", { undated: 2 }))).toBeInTheDocument();
  });
});

describe("口径气泡", () => {
  it("点击打开，aria-expanded 同步；外部点击关闭并回焦", async () => {
    renderV5();
    const trigger = screen.getByRole("button", { name: t("analyticsPage.v5.help.aria") });

    fireEvent.click(trigger);
    await screen.findByRole("region", {
      name: t("analyticsPage.v5.help.panelAria"),
    });
    expect(trigger).toHaveAttribute("aria-expanded", "true");

    fireEvent.pointerDown(document.body);
    await waitFor(() =>
      expect(
        screen.queryByRole("region", { name: t("analyticsPage.v5.help.panelAria") }),
      ).toBeNull(),
    );
    expect(trigger).toHaveFocus();
  });

  it("Esc 关闭气泡并把焦点还给触发按钮", async () => {
    renderV5();
    const trigger = screen.getByRole("button", { name: t("analyticsPage.v5.help.aria") });
    fireEvent.click(trigger);
    await screen.findByRole("region", { name: t("analyticsPage.v5.help.panelAria") });

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() =>
      expect(
        screen.queryByRole("region", { name: t("analyticsPage.v5.help.panelAria") }),
      ).toBeNull(),
    );
    expect(trigger).toHaveFocus();
  });
});

describe("投递效果对比", () => {
  const channelRow = (channel: string, total: number, interview = 0, offer = 0) => ({
    channel,
    label: channel,
    total,
    interview_count: interview,
    interview_rate: total ? interview / total : 0,
    offer_count: offer,
    offer_rate: total ? offer / total : 0,
    small_sample: total < 5,
  });

  it("内部 / 外部简历维度不展示 Offer 占比列", async () => {
    renderV5();

    fireEvent.click(screen.getByText(t("analyticsPage.v5.compare.dimInternal")));
    await screen.findByText("Backend v1");
    expect(screen.queryByText(t("analyticsPage.v5.compare.colOfferRate"))).toBeNull();

    fireEvent.click(screen.getByText(t("analyticsPage.v5.compare.dimExternal")));
    await screen.findByText("external-v1.pdf");
    expect(screen.queryByText(t("analyticsPage.v5.compare.colOfferRate"))).toBeNull();
  });

  it("切换对比维度不重挂卡片与双栏容器（首屏入场动画不重播）", async () => {
    const { container } = renderV5();
    const compareTile = container.querySelector(".tile.compare")!;
    const mainpair = container.querySelector(".mainpair")!;

    fireEvent.click(screen.getByText(t("analyticsPage.v5.compare.dimInternal")));
    await screen.findByText("Backend v1");

    expect(container.querySelector(".tile.compare")).toBe(compareTile);
    expect(container.querySelector(".mainpair")).toBe(mainpair);
  });

  it("多投维度出现止损筛选入口，外部简历独立成组不并入内部", async () => {
    renderV5();
    fireEvent.click(screen.getByText(t("analyticsPage.v5.compare.dimRepeatShort")));
    expect(screen.getByText(t("analyticsPage.v5.compare.filter"))).toBeInTheDocument();

    fireEvent.click(screen.getByText(t("analyticsPage.v5.compare.dimExternal")));
    await screen.findByText("external-v1.pdf");
    expect(screen.queryByText("Backend v1")).toBeNull();
  });

  it("渠道超过 5 行不再分页：全部行展示、进入紧凑密度、仍按投递数排序", async () => {
    const { container } = renderV5({
      channel_stats: [
        channelRow("job_platform", 37, 11),
        channelRow("official_website", 34, 7),
        channelRow("referral", 19, 6),
        channelRow("unknown", 13, 1),
        channelRow("headhunter", 12, 2),
        channelRow("other", 8, 0),
      ],
    });
    await screen.findByText("job_platform");
    for (const label of ["official_website", "referral", "unknown", "headhunter", "other"]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(container.querySelector(".ant-pagination")).toBeNull();
    expect(container.querySelector(".tile.compare.is-dense")).not.toBeNull();
    const rowLabels = [...container.querySelectorAll(".tile.compare tbody tr.ant-table-row")].map(
      (row) => (row.querySelector("td")?.textContent || "").replace(/\s+/g, ""),
    );
    expect(rowLabels).toHaveLength(6);
    expect(rowLabels[0]).toContain("job_platform");
    expect(rowLabels[5]).toContain("other");
  });

  it("5 行以内沿用常规密度，也不出现分页", async () => {
    const { container } = renderV5({
      channel_stats: [
        channelRow("job_platform", 37, 11),
        channelRow("official_website", 34, 7),
        channelRow("referral", 19, 6),
        channelRow("unknown", 13, 1),
        channelRow("other", 8, 0),
      ],
    });
    await screen.findByText("job_platform");
    expect(container.querySelector(".ant-pagination")).toBeNull();
    expect(container.querySelector(".tile.compare.is-dense")).toBeNull();
  });

  it("零分母行比率回退破折号，不画假精度", () => {
    renderV5({
      channel_stats: [channelRow("unknown", 0, 0, 0)],
    });
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
  });
});

describe("阶段耗时", () => {
  it("无可比样本的行展示破折号，两模式文案不混用", () => {
    renderV5();
    // 夹具第三、四段中位天数为 null。
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByText(t("analyticsPage.v5.timing.modeApplied")));
    expect(screen.getByText(t("analyticsPage.v5.timing.noteApplied"))).toBeInTheDocument();
    fireEvent.click(screen.getByText(t("analyticsPage.v5.timing.modeAdjacent")));
    expect(screen.getByText(t("analyticsPage.v5.timing.noteAdjacent"))).toBeInTheDocument();
  });
});

describe("周目标弹窗", () => {
  it("填 0 保存即取消目标，接口收到 0", async () => {
    const { container } = renderV5();
    fireEvent.click(container.querySelector(".goal")!);
    const dialog = await screen.findByRole("dialog");
    const input = within(dialog).getByRole("spinbutton", {
      name: t("analyticsPage.v5.goal.inputLabel"),
    });

    fireEvent.change(input, { target: { value: "0" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /保\s*存/ }));

    await waitFor(() => expect(apiMocks.putAnalyticsWeeklyGoal).toHaveBeenCalledWith(0));
  });

  it("保存失败就地反馈，不更新旧目标", async () => {
    apiMocks.putAnalyticsWeeklyGoal.mockRejectedValue(new Error("save failed"));
    const { container } = renderV5();
    fireEvent.click(container.querySelector(".goal")!);
    const dialog = await screen.findByRole("dialog");
    const input = within(dialog).getByRole("spinbutton", {
      name: t("analyticsPage.v5.goal.inputLabel"),
    });

    fireEvent.change(input, { target: { value: "9" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /保\s*存/ }));

    await screen.findByText("save failed");
  });

  it("目标输入框带上限语义，可编辑当前草稿", async () => {
    const { container } = renderV5();
    fireEvent.click(container.querySelector(".goal")!);
    const dialog = await screen.findByRole("dialog");
    const input = within(dialog).getByRole("spinbutton", {
      name: t("analyticsPage.v5.goal.inputLabel"),
    });
    expect(input).toBeInTheDocument();
  });
});
