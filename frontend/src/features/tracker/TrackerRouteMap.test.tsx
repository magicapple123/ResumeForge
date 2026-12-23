// SPDX-License-Identifier: Apache-2.0
/**
 * 求职线路图（015-03）组件契约：
 *
 * 1. 五站计数来自 overview.status_counts，代表岗位来自 stage_samples；
 * 2. 点站点 / 卡底按钮回调 onSelectStatus（再点取消，回退空串），选中态 aria-pressed；
 * 3. 今日待办 Dropdown：0 条禁用，前 6 条预览，超出给「查看全部 N 条」；
 * 4. 渐变 5 个 stop 与五站对齐，颜色走阶段 token（不写 hex）。
 *
 * 组件不取数：所有数据经 props 注入，回调只把选择/打开意图传回父组件。
 */
import { App as AntdApp } from "antd";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import { TRACK_STATUS_LABEL_KEYS } from "../../i18n/enum/tracker";
import { todayStamp } from "./trackDates";
import type { TrackOverviewOut, TrackSampleOut } from "../../types";
import TrackerRouteMap, { type TrackerRouteMapProps } from "./TrackerRouteMap";

function makeSample(over: Partial<TrackSampleOut> = {}): TrackSampleOut {
  return {
    id: 1,
    company: "Acme",
    title: "Product intern",
    status: "applied",
    applied_at: "2026-12-20",
    status_date: todayStamp(),
    next_action: "Follow up",
    next_action_date: todayStamp(),
    stage_note: "",
    ...over,
  };
}

function makeOverview(over: Partial<TrackOverviewOut> = {}): TrackOverviewOut {
  return {
    total: 10,
    status_counts: {
      applied: 4,
      screening: 3,
      assessment: 2,
      interview: 1,
      offer: 0,
      rejected: 3,
      unknown: 2,
    },
    active_count: 10,
    offer_count: 0,
    rejected_count: 3,
    month_count: 6,
    stage_samples: {},
    today_count: 0,
    today_items: [],
    ...over,
  };
}

function renderMap(props: Partial<TrackerRouteMapProps> = {}) {
  const callbacks = {
    onSelectStatus: vi.fn(),
    onOpenDetail: vi.fn(),
    onOpenToday: vi.fn(),
    onShowAllToday: vi.fn(),
  };
  const utils = render(
    <AntdApp>
      <TrackerRouteMap
        overview={makeOverview()}
        status=""
        scoped={false}
        {...callbacks}
        {...props}
      />
    </AntdApp>,
  );
  return { utils, callbacks };
}

const STATION_KEYS = ["applied", "screening", "assessment", "interview", "offer"] as const;

describe("TrackerRouteMap", () => {
  it("renders five stations with counts and region aria", () => {
    renderMap();
    expect(
      screen.getByRole("region", { name: t("trackerPage.route.regionAria") }),
    ).toBeInTheDocument();
    for (const key of STATION_KEYS) {
      expect(document.querySelector(`[data-stop="${key}"]`)).toBeInTheDocument();
    }
    expect(
      screen.getByLabelText(
        t("trackerPage.route.stationAria", {
          stage: t(TRACK_STATUS_LABEL_KEYS.applied),
          count: 4,
        }),
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText(
        t("trackerPage.route.stationAria", { stage: t("trackerForm.status.offer"), count: 0 }),
      ),
    ).toBeInTheDocument();
  });

  it("caption sums only the five main-line stations and switches scoped label", () => {
    const { utils } = renderMap();
    // 4+3+2+1+0 = 10（不含 rejected 3 / unknown 2）。
    expect(screen.getByText(t("trackerPage.route.overallLabel"))).toBeInTheDocument();
    expect(screen.getByText("10")).toBeInTheDocument();
    utils.unmount();

    renderMap({ scoped: true });
    expect(screen.getByText(t("trackerPage.route.overallLabelScoped"))).toBeInTheDocument();
  });

  it("clicking a station selects it; clicking again clears the filter", () => {
    const { callbacks, utils } = renderMap();
    fireEvent.click(document.querySelector('[data-stop="screening"]')!);
    expect(callbacks.onSelectStatus).toHaveBeenLastCalledWith("screening");
    // 点站点只触发筛选，不串到样本详情（站点圆环与样本按钮层级分离）。
    expect(callbacks.onOpenDetail).not.toHaveBeenCalled();

    // 受控组件：父组件把选中态回写后，再点同一站才是取消筛选。
    utils.rerender(
      <AntdApp>
        <TrackerRouteMap
          overview={makeOverview()}
          status="screening"
          scoped={false}
          {...callbacks}
        />
      </AntdApp>,
    );
    fireEvent.click(document.querySelector('[data-stop="screening"]')!);
    expect(callbacks.onSelectStatus).toHaveBeenLastCalledWith("");
  });

  it("keeps the ring button and its sample button as separate siblings (no overlapping hit layer)", () => {
    renderMap({
      overview: makeOverview({ stage_samples: { screening: makeSample({ id: 55 }) } }),
    });
    const station = document
      .querySelector('[data-stop="screening"]')!
      .closest(".tracker-route-station")!;
    const stop = station.querySelector('[data-stop="screening"]')!;
    const sample = station.querySelector(".tracker-route-sample")!;
    expect(stop).toBeInstanceOf(HTMLButtonElement);
    expect(sample).toBeInstanceOf(HTMLButtonElement);
    // 站点在前、样本在后，二者不是同一个可点元素。
    const kids = [...station.children];
    expect(kids.indexOf(stop)).toBeLessThan(kids.indexOf(sample));
    expect(stop.contains(sample)).toBe(false);
  });

  it("zero-count station stays clickable and marked vacant", () => {
    renderMap();
    const offer = document.querySelector('[data-stop="offer"]')!.closest(".tracker-route-station")!;
    expect(offer.className).toContain("is-vacant");
    fireEvent.click(document.querySelector('[data-stop="offer"]')!);
    expect(
      screen.getByLabelText(
        t("trackerPage.route.stationAria", { stage: t("trackerForm.status.offer"), count: 0 }),
      ),
    ).not.toBeDisabled();
  });

  it("shows the sample job under a station and opens detail on click", () => {
    const sample = makeSample({ id: 11, company: "Acme", title: "PM intern" });
    const { callbacks } = renderMap({
      overview: makeOverview({ stage_samples: { applied: sample } }),
    });
    expect(screen.getByText("Acme")).toBeInTheDocument();
    fireEvent.click(document.querySelector('[data-station-job="11"]')!);
    expect(callbacks.onOpenDetail).toHaveBeenCalledWith(sample);
  });

  it("shows empty state when a station has no sample", () => {
    renderMap({ overview: makeOverview({ stage_samples: { applied: makeSample() } }) });
    expect(screen.getAllByText(t("trackerPage.route.emptySample")).length).toBe(4);
  });

  it("today's to-do button is disabled when there are none", () => {
    renderMap();
    const today = document.querySelector(".tracker-route-today")!;
    expect(today).toHaveAttribute("disabled");
  });

  it("lists up to six today items and a view-all entry when over the limit", async () => {
    const items = Array.from({ length: 8 }, (_, i) =>
      makeSample({ id: 100 + i, company: `Corp ${i}`, next_action: "Follow up" }),
    );
    const { callbacks } = renderMap({
      overview: makeOverview({ today_count: 8, today_items: items }),
    });
    fireEvent.click(document.querySelector(".tracker-route-today")!);
    expect(callbacks.onOpenToday).toHaveBeenCalled();

    for (let i = 0; i < 6; i += 1) {
      expect(await screen.findByText(`Corp ${i} · Follow up`)).toBeInTheDocument();
    }
    expect(screen.queryByText("Corp 6 · Follow up")).not.toBeInTheDocument();
    const viewAll = t("trackerPage.route.todayMore", { count: 8 });
    expect(await screen.findByText(viewAll)).toBeInTheDocument();

    fireEvent.click(await screen.findByText(viewAll));
    expect(callbacks.onShowAllToday).toHaveBeenCalled();
  });

  it("today menu item opens that job detail", async () => {
    const sample = makeSample({ id: 77, company: "Today Corp", next_action: "Call back" });
    const { callbacks } = renderMap({
      overview: makeOverview({ today_count: 1, today_items: [sample] }),
    });
    fireEvent.click(document.querySelector(".tracker-route-today")!);
    fireEvent.click(await screen.findByText("Today Corp · Call back"));
    expect(callbacks.onOpenDetail).toHaveBeenCalledWith(sample);
  });

  it("bottom unknown / rejected buttons carry counts and share status aria-pressed", () => {
    renderMap({ status: "unknown" });
    const filters = document.querySelectorAll(".tracker-route-filter");
    const unknown = filters[0];
    const rejected = filters[1];
    expect(unknown).toHaveAttribute("aria-pressed", "true");
    expect(rejected).toHaveAttribute("aria-pressed", "false");
    expect(unknown.textContent).toContain("2");
    expect(rejected.textContent).toContain("3");
  });

  it("clicking a bottom button toggles its status", () => {
    const { callbacks } = renderMap();
    const rejected = document.querySelectorAll(".tracker-route-filter")[1];
    fireEvent.click(rejected!);
    expect(callbacks.onSelectStatus).toHaveBeenLastCalledWith("rejected");
  });

  it("gradient has five stops aligned to the five stations", () => {
    renderMap();
    const stops = [...document.querySelectorAll(".tracker-route-track stop")];
    expect(stops).toHaveLength(5);
    expect(stops.map((s) => s.getAttribute("data-stage"))).toEqual([...STATION_KEYS]);
    expect(stops.map((s) => s.getAttribute("offset"))).toEqual(["10%", "30%", "50%", "70%", "90%"]);
  });

  it("maps overview status_counts and stage_samples onto the matching station (screening=6)", () => {
    const screeningSample = makeSample({ id: 601, company: "Real Co", status: "screening" });
    renderMap({
      overview: makeOverview({
        status_counts: {
          applied: 1,
          screening: 6,
          assessment: 0,
          interview: 0,
          offer: 0,
          rejected: 1,
          unknown: 0,
        },
        stage_samples: { screening: screeningSample },
      }),
    });

    const countOf = (key: string) =>
      document.querySelector(`[data-stage="${key}"] .tracker-route-count`)!.textContent;
    expect(countOf("applied")).toBe("1");
    expect(countOf("screening")).toBe("6");
    expect(countOf("assessment")).toBe("0");
    expect(countOf("interview")).toBe("0");
    expect(countOf("offer")).toBe("0");

    // 代表岗位挂在筛选站下方，而不是错落到其它站点。
    const screeningStation = document
      .querySelector('[data-stop="screening"]')!
      .closest(".tracker-route-station")!;
    expect(screeningStation.querySelector(".tracker-route-sample-company")!.textContent).toBe(
      "Real Co",
    );
    for (const key of ["applied", "assessment", "interview", "offer"] as const) {
      const station = document
        .querySelector(`[data-stop="${key}"]`)!
        .closest(".tracker-route-station")!;
      expect(station.querySelector(".tracker-route-sample")).toBeNull();
    }
  });

  it("anchors stations at the prototype geometry and keeps the SVG 1000x176 viewbox", () => {
    renderMap();
    const svg = document.querySelector(".tracker-route-track")!;
    expect(svg.getAttribute("viewBox")).toBe("0 0 1000 176");

    const anchors = STATION_KEYS.map(
      (key) => document.querySelector(`.tracker-route-station[data-stage="${key}"]`) as HTMLElement,
    );
    expect(anchors.map((el) => el.style.getPropertyValue("--at-x"))).toEqual([
      "10%",
      "30%",
      "50%",
      "70%",
      "90%",
    ]);
    expect(anchors.map((el) => el.style.getPropertyValue("--at-y"))).toEqual([
      "96px",
      "96px",
      "70px",
      "70px",
      "44px",
    ]);
  });
});
