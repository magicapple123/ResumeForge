// SPDX-License-Identifier: Apache-2.0
/**
 * V5 像素等价守卫（ISSUE-022 返工，Wave 14）。
 *
 * 只守「与原型 DOM/路径字面量逐字对齐」的硬约束，不重复交互回归：
 * - 转化环 `.rf-stage` 与 `.rf-explain > span` 各只渲染 1 个文本节点；
 * - 耗时两模式切换后全部行重挂载并带 0/48/96/144ms 延迟；「从投递起」终点用状态名；
 * - 口径气泡 H5 标题文本节点分组与原型一致（5 / 3 / 1）；
 * - 趋势主 path `d` 命令字母后不留空格。
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { App as AntdApp } from "antd";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n";
import AnalyticsV5 from "./AnalyticsV5";
import TimingList, { type TimingRow } from "./TimingList";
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

const delays = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>(".rf-times .stick i")].map(
    (el) => el.style.animationDelay,
  );

beforeEach(() => {
  apiMocks.putAnalyticsWeeklyGoal.mockReset();
  apiMocks.putAnalyticsWeeklyGoal.mockResolvedValue({ target: 8, this_week_count: 2 });
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("转化环文本节点（与原型同为单节点）", () => {
  it("四个 .rf-stage 各只有 1 个文本节点，整串逐字一致", () => {
    const { container } = renderV5();
    const pairs: Array<[string, string]> = [
      ["analyticsPage.v5.stage.applied", "analyticsPage.v5.stage.screening"],
      ["analyticsPage.v5.stage.screening", "analyticsPage.v5.stage.assessment"],
      ["analyticsPage.v5.stage.assessment", "analyticsPage.v5.stage.interview"],
      ["analyticsPage.v5.stage.interview", "trackerForm.status.offer"],
    ];
    const stageEls = [...container.querySelectorAll(".rf-stage")];
    expect(stageEls).toHaveLength(pairs.length);
    stageEls.forEach((el, index) => {
      expect(el.childNodes).toHaveLength(1);
      expect(el.childNodes[0].nodeType).toBe(Node.TEXT_NODE);
      expect(el.textContent).toBe(
        `${t(pairs[index][0] as Parameters<typeof t>[0])} → ${t(
          pairs[index][1] as Parameters<typeof t>[0],
        )}`,
      );
    });
  });

  it("四个展开说明的 span 各只有 1 个文本节点，textContent 逐字不变", async () => {
    const { container } = renderV5();
    const cards = [...container.querySelectorAll<HTMLElement>(".rf-kpi")];
    expect(cards).toHaveLength(4);
    const durationDays = [5.0, 3.0, null, null];
    const durationSamples = [2, 1, 0, 0];
    const specs = [
      {
        from: "analyticsPage.v5.stage.applied",
        to: "analyticsPage.v5.stage.screening",
        numerator: 2,
        denominator: 4,
      },
      {
        from: "analyticsPage.v5.stage.screening",
        to: "analyticsPage.v5.stage.assessment",
        numerator: 1,
        denominator: 2,
      },
      {
        from: "analyticsPage.v5.stage.assessment",
        to: "analyticsPage.v5.stage.interview",
        numerator: 0,
        denominator: 1,
      },
      {
        from: "analyticsPage.v5.stage.interview",
        to: "trackerForm.status.offer",
        numerator: 0,
        denominator: 1,
      },
    ] as const;
    const leads = specs.map((spec) =>
      t("analyticsPage.v5.ring.explain", {
        from: t(spec.from),
        denominator: spec.denominator,
        numerator: spec.numerator,
        to: t(spec.to),
      }),
    );
    for (let index = 0; index < cards.length; index += 1) {
      fireEvent.click(cards[index]);
      const panel = await screen.findByRole("status");
      const span = panel.querySelector(":scope > span")!;
      expect(span.childNodes).toHaveLength(1);
      expect(span.childNodes[0].nodeType).toBe(Node.TEXT_NODE);
      const median =
        durationDays[index] === null
          ? ""
          : t("analyticsPage.v5.ring.explainMedian", {
              days: durationDays[index] as number,
              numerator: durationSamples[index],
            });
      expect(span.textContent).toBe(
        `${leads[index]}${median}${t("analyticsPage.v5.ring.explainTail")}`,
      );
      fireEvent.click(cards[index]);
    }
  });
});

describe("阶段耗时模式切换重挂载", () => {
  it("同一批行文本切模式时行元素全部重建，动画延迟仍为 0/48/96/144ms", () => {
    const rows: TimingRow[] = [
      { text: "row-a", num: 2, denominator: 4, median_days: 2, small_sample: false },
      { text: "row-b", num: 1, denominator: 2, median_days: 4, small_sample: false },
      { text: "row-c", num: 1, denominator: 2, median_days: 1, small_sample: false },
      { text: "row-d", num: 1, denominator: 2, median_days: 1, small_sample: false },
    ];
    const view = (modeApplied: boolean) => (
      <AntdApp>
        <TimingList times={rows} maximum={4} modeApplied={modeApplied} />
      </AntdApp>
    );
    const { container, rerender } = render(view(false));
    const before = [...container.querySelectorAll(".dist")];
    const beforeBars = [...container.querySelectorAll(".stick i")];
    expect(before).toHaveLength(4);
    expect(delays(container)).toEqual(["0ms", "48ms", "96ms", "144ms"]);

    rerender(view(true));
    const after = [...container.querySelectorAll(".dist")];
    const afterBars = [...container.querySelectorAll(".stick i")];
    expect(after).toHaveLength(4);
    expect(delays(container)).toEqual(["0ms", "48ms", "96ms", "144ms"]);
    after.forEach((el, index) => expect(el).not.toBe(before[index]));
    afterBars.forEach((el, index) => expect(el).not.toBe(beforeBars[index]));
  });

  it("「从投递起」四行终点用当前状态名（筛选中/测评/笔试/面试/Offer）并重挂载", async () => {
    const statusDurations = ["screening", "assessment", "interview", "offer"].map((status, i) => ({
      status,
      label: "",
      sample_count: 3 - i,
      denominator: 4,
      median_days: 2 + i,
      skipped_negative: 0,
      small_sample: false,
    }));
    const { container } = renderV5({ status_durations: statusDurations });
    const labels = () =>
      [...container.querySelectorAll(".rf-times .dist")].map((row) => row.children[0].textContent);
    expect(labels()[0]).toBe(
      `${t("analyticsPage.v5.stage.applied")} → ${t("analyticsPage.v5.stage.screening")}`,
    );
    const before = [...container.querySelectorAll(".dist")];

    fireEvent.click(screen.getByText(t("analyticsPage.v5.timing.modeApplied")));

    const expectedTargets: Array<Parameters<typeof t>[0]> = [
      "enumsTracker.status.screening",
      "enumsTracker.status.assessment",
      "enumsTracker.status.interview",
      "trackerForm.status.offer",
    ];
    expect(labels()).toEqual(
      expectedTargets.map((key) => `${t("analyticsPage.v5.stage.applied")} → ${t(key)}`),
    );
    expect(delays(container)).toEqual(["0ms", "48ms", "96ms", "144ms"]);
    const after = [...container.querySelectorAll(".dist")];
    expect(after).toHaveLength(4);
    after.forEach((el, index) => expect(el).not.toBe(before[index]));
  });
});

describe("口径气泡 H5 文本节点分组（与原型一致）", () => {
  it("三个 H5 标题分别渲染为 5 / 3 / 1 个相邻文本节点，总文本不变", async () => {
    renderV5();
    const trigger = screen.getByRole("button", { name: t("analyticsPage.v5.help.aria") });
    fireEvent.click(trigger);
    const panel = await screen.findByRole("region", {
      name: t("analyticsPage.v5.help.panelAria"),
    });
    const headings = [...panel.querySelectorAll("h5")];
    expect(headings).toHaveLength(3);

    const [cohortLead, cohortRest] = t("analyticsPage.v5.help.cohortTitle").split("{eventTracked}");
    const [cohortMid, cohortTail] = cohortRest.split("{total}");
    expect(headings[0].childNodes).toHaveLength(5);
    expect([...headings[0].childNodes].map((n) => n.nodeType)).toEqual([3, 3, 3, 3, 3]);
    expect([...headings[0].childNodes].map((n) => n.textContent)).toEqual([
      cohortLead,
      "4",
      cohortMid,
      "7",
      cohortTail,
    ]);
    expect(headings[0].textContent).toBe(
      t("analyticsPage.v5.help.cohortTitle", { eventTracked: 4, total: 7 }),
    );

    const [effectLead, effectTail] = t("analyticsPage.v5.help.effectTitle").split("{valid}");
    expect(headings[1].childNodes).toHaveLength(3);
    expect([...headings[1].childNodes].map((n) => n.textContent)).toEqual([
      effectLead,
      "6",
      effectTail,
    ]);
    expect(headings[1].textContent).toBe(t("analyticsPage.v5.help.effectTitle", { valid: 6 }));

    expect(headings[2].childNodes).toHaveLength(1);
    expect(headings[2].textContent).toBe(t("analyticsPage.v5.help.exportTitle"));
  });
});

describe("趋势 path d 字面量（AA-01）", () => {
  it("默认 6 月主 path 与面积 path 命令字母后不留空格，字符串逐字稳定", () => {
    const { container } = renderV5();
    const line =
      "M8.333333333333334 100 C14.833333333333332 100 18.5 82.4 25 82.4 " +
      "C31.5 82.4 35.166666666666664 64.8 41.666666666666664 64.8 " +
      "C48.166666666666664 64.8 51.833333333333336 82.4 58.333333333333336 82.4 " +
      "C64.83333333333333 82.4 68.5 47.2 75 47.2 " +
      "C81.5 47.2 85.16666666666667 100 91.66666666666667 100";
    const stroke = container.querySelector(".graph .stroke")!;
    const shade = container.querySelector(".graph .shade")!;
    expect(stroke.getAttribute("d")).toBe(line);
    expect(shade.getAttribute("d")).toBe(`${line} L91.66666666666667 100 L8.333333333333334 100 Z`);
    expect(stroke.getAttribute("d")).not.toMatch(/[MLCZ] /);
    expect(shade.getAttribute("d")).not.toMatch(/[MLCZ] /);
  });
});
