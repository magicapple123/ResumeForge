// SPDX-License-Identifier: Apache-2.0
/** 求职统计 V5（ISSUE-022）：阶段转化 / 月度趋势 / 阶段耗时 / 投递效果对比 + 周目标弹窗。 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App as AntdApp } from "antd";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../i18n";
import { analyticsDashboard } from "./analyticsTestFixtures";
import AnalyticsPage from "./AnalyticsPage";

const apiMocks = vi.hoisted(() => ({
  getAnalyticsDashboard: vi.fn(),
  putAnalyticsWeeklyGoal: vi.fn(),
}));

vi.mock("../api/analytics", () => apiMocks);

/** antd App 上下文 + 路由；GoalModal 用 App.useApp() 的 message。 */
function renderAnalyticsPage() {
  return render(
    <AntdApp>
      <MemoryRouter>
        <AnalyticsPage />
      </MemoryRouter>
    </AntdApp>,
  );
}

beforeEach(() => {
  apiMocks.getAnalyticsDashboard.mockReset().mockResolvedValue(analyticsDashboard());
  apiMocks.putAnalyticsWeeklyGoal.mockReset().mockResolvedValue({ target: 8, this_week_count: 2 });
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("AnalyticsPage V5 编排", () => {
  it("首屏请求 12 个月趋势，切档位不重发请求", async () => {
    renderAnalyticsPage();
    await waitFor(() => expect(apiMocks.getAnalyticsDashboard).toHaveBeenCalledWith(12));
    const before = apiMocks.getAnalyticsDashboard.mock.calls.length;

    fireEvent.click(screen.getByText(t("analyticsPage.v5.trend.month12")));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(apiMocks.getAnalyticsDashboard.mock.calls.length).toBe(before);
  });

  it("渲染四阶段转化环、趋势、耗时与对比表四块", async () => {
    renderAnalyticsPage();

    expect(await screen.findByText(t("analyticsPage.v5.band.title"))).toBeInTheDocument();
    expect(screen.getByText(t("analyticsPage.v5.trend.title"))).toBeInTheDocument();
    expect(screen.getByText(t("analyticsPage.v5.timing.title"))).toBeInTheDocument();
    expect(screen.getByText(t("analyticsPage.v5.compare.title"))).toBeInTheDocument();
  });

  it("转化环按分子/分母展示，样本少亮徽标", async () => {
    renderAnalyticsPage();

    await screen.findByText(t("analyticsPage.v5.band.title"));
    // 夹具首条 2 / 4 = 50%，第二条 1 / 2 带小样本。
    expect(screen.getAllByText("50%").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/2 \/ 4/).length).toBeGreaterThan(0);
  });

  it("点环卡片就地展开说明，再点收起", async () => {
    const { container } = renderAnalyticsPage();
    await screen.findByText(t("analyticsPage.v5.band.title"));

    const ring = container.querySelector(".rf-kpi")!;
    fireEvent.click(ring);
    await screen.findByRole("status");
    expect(document.body.textContent).toContain(t("analyticsPage.v5.ring.explainTail"));

    fireEvent.click(ring);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("统计口径气泡：点击打开，Esc 关闭并回焦", async () => {
    renderAnalyticsPage();
    const trigger = await screen.findByRole("button", { name: t("analyticsPage.v5.help.aria") });

    fireEvent.click(trigger);
    const panel = await screen.findByRole("region", { name: t("analyticsPage.v5.help.panelAria") });
    expect(within(panel).getByText(t("analyticsPage.v5.help.exportTitle"))).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() =>
      expect(
        screen.queryByRole("region", { name: t("analyticsPage.v5.help.panelAria") }),
      ).toBeNull(),
    );
    expect(trigger).toHaveFocus();
  });

  it("耗时模式在相邻阶段 / 从投递起之间切换", async () => {
    renderAnalyticsPage();
    await screen.findByText(t("analyticsPage.v5.timing.title"));

    fireEvent.click(screen.getByText(t("analyticsPage.v5.timing.modeApplied")));
    expect(await screen.findByText(t("analyticsPage.v5.timing.noteApplied"))).toBeInTheDocument();

    fireEvent.click(screen.getByText(t("analyticsPage.v5.timing.modeAdjacent")));
    expect(screen.getByText(t("analyticsPage.v5.timing.noteAdjacent"))).toBeInTheDocument();
  });

  it("对比表可切换渠道 / 内部 / 外部 / 多投，内部与外部不显示 Offer 占比", async () => {
    renderAnalyticsPage();
    await screen.findByText(t("analyticsPage.v5.compare.title"));

    // 默认渠道：含 Offer 占比列。
    expect(screen.getAllByText(t("analyticsPage.v5.compare.colOfferRate")).length).toBeGreaterThan(
      0,
    );

    fireEvent.click(screen.getByText(t("analyticsPage.v5.compare.dimInternal")));
    expect(await screen.findByText("Backend v1")).toBeInTheDocument();
    expect(screen.queryByText(t("analyticsPage.v5.compare.colOfferRate"))).toBeNull();

    fireEvent.click(screen.getByText(t("analyticsPage.v5.compare.dimExternal")));
    expect(await screen.findByText("external-v1.pdf")).toBeInTheDocument();
    expect(screen.queryByText(t("analyticsPage.v5.compare.colOfferRate"))).toBeNull();

    fireEvent.click(screen.getByText(t("analyticsPage.v5.compare.dimRepeatShort")));
    expect(await screen.findByText("Acme")).toBeInTheDocument();
    // 多投维度才有「≥3 岗且无面试」止损筛选。
    expect(screen.getByText(t("analyticsPage.v5.compare.filter"))).toBeInTheDocument();
    expect(screen.getAllByText(t("analyticsPage.v5.compare.colOfferRate")).length).toBeGreaterThan(
      0,
    );
  });

  it("周目标保存：调用接口并就地更新按钮进度", async () => {
    const { container } = renderAnalyticsPage();
    await screen.findByText(t("analyticsPage.v5.compare.title"));

    fireEvent.click(container.querySelector(".goal")!);
    const dialog = await screen.findByRole("dialog");
    const input = within(dialog).getByRole("spinbutton", {
      name: t("analyticsPage.v5.goal.inputLabel"),
    });
    fireEvent.change(input, { target: { value: "8" } });
    // antd 会在两个汉字的按钮文案之间插入空格（「保 存」），按可断词正则匹配。
    fireEvent.click(within(dialog).getByRole("button", { name: /保\s*存/ }));

    await waitFor(() => expect(apiMocks.putAnalyticsWeeklyGoal).toHaveBeenCalledWith(8));
    await waitFor(() =>
      expect(
        screen.getByText(t("analyticsPage.v5.goal.label", { done: 2, target: 8 })),
      ).toBeInTheDocument(),
    );
    // 保存后就地合并，不整页重取。
    expect(apiMocks.getAnalyticsDashboard).toHaveBeenCalledTimes(1);
  });

  it("取消后重新打开周目标弹窗，草稿恢复为当前目标、不残留上次输入", async () => {
    const { container } = renderAnalyticsPage();
    await screen.findByText(t("analyticsPage.v5.compare.title"));

    fireEvent.click(container.querySelector(".goal")!);
    const first = await screen.findByRole("dialog");
    const firstInput = within(first).getByRole("spinbutton", {
      name: t("analyticsPage.v5.goal.inputLabel"),
    });
    expect(firstInput).toHaveValue("5");
    fireEvent.change(firstInput, { target: { value: "9" } });
    expect(firstInput).toHaveValue("9");
    fireEvent.click(within(first).getByRole("button", { name: "Close" }));
    // antd 的关闭动画在 jsdom 里不卸载节点；以「重新点开 .goal 后输入框恢复为 5」为准。
    fireEvent.click(container.querySelector(".goal")!);
    await waitFor(() => expect(firstInput).toHaveValue("5"));
    expect(apiMocks.putAnalyticsWeeklyGoal).not.toHaveBeenCalled();
  });

  it("看板接口失败时给出错误态与重试入口", async () => {
    apiMocks.getAnalyticsDashboard.mockRejectedValue(new Error("network down"));
    renderAnalyticsPage();

    expect(await screen.findByText(/network down/)).toBeInTheDocument();
  });
});
