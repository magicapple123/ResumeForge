// SPDX-License-Identifier: Apache-2.0
/**
 * 顶部概览卡（015-03）状态契约：
 *
 * 1. 加载中只出骨架，不印指标假 0；
 * 2. 失败只出错误文案，不把指标带渲染成 0；
 * 3. overview 到手后印五项指标，线路图槽位（route）原样落进卡片。
 */
import { App as AntdApp } from "antd";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { t } from "../../i18n";
import type { TrackOverviewOut } from "../../types";
import TrackerSummary, { type TrackerSummaryProps } from "./TrackerSummary";

function makeOverview(over: Partial<TrackOverviewOut> = {}): TrackOverviewOut {
  return {
    total: 12,
    status_counts: {
      applied: 5,
      screening: 4,
      assessment: 2,
      interview: 1,
      offer: 0,
      rejected: 3,
      unknown: 2,
    },
    active_count: 12,
    offer_count: 0,
    rejected_count: 3,
    month_count: 6,
    stage_samples: {},
    today_count: 0,
    today_items: [],
    ...over,
  };
}

function renderSummary(props: Partial<TrackerSummaryProps> = {}) {
  return render(
    <AntdApp>
      <TrackerSummary overview={undefined} loading={false} error="" {...props} />
    </AntdApp>,
  );
}

describe("TrackerSummary", () => {
  it("shows skeleton while loading and no fake metric numbers", () => {
    renderSummary({ loading: true });
    expect(document.querySelectorAll(".tracker-summary-skeleton").length).toBe(5);
    expect(screen.queryByText(t("trackerPage.stat.total"))).not.toBeInTheDocument();
  });

  it("shows error text without rendering zeros on failure", () => {
    const errorText = t("trackerPage.stats.error", { error: "network" });
    renderSummary({ error: "network" });
    expect(screen.getByText(errorText)).toBeInTheDocument();
    expect(screen.queryByText(t("trackerPage.stat.total"))).not.toBeInTheDocument();
  });

  it("renders the five metrics from overview and drops the route slot", () => {
    renderSummary({
      overview: makeOverview({
        total: 12,
        active_count: 12,
        month_count: 6,
        offer_count: 0,
        rejected_count: 3,
      }),
      route: <div data-testid="route-slot">route</div>,
    });
    expect(screen.getByText(t("trackerPage.stat.total"))).toBeInTheDocument();
    expect(screen.getByText(t("trackerPage.stat.active"))).toBeInTheDocument();
    expect(screen.getByText(t("trackerPage.stat.month"))).toBeInTheDocument();
    expect(screen.getByText(t("trackerForm.status.offer"))).toBeInTheDocument();
    expect(screen.getByText(t("trackerPage.stat.closed"))).toBeInTheDocument();
    expect(screen.getByTestId("route-slot")).toBeInTheDocument();
  });
});
