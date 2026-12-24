// SPDX-License-Identifier: Apache-2.0
/**
 * 线路图折叠（ISSUE-021）契约：
 *
 * 1. 默认展开；开关带 aria-expanded / aria-controls / 动态 aria-label；折叠层 inert + aria-hidden；
 * 2. 点开关只切折叠态并写本地记忆，不触发站点 / 底栏筛选回调；摘要与底栏常驻可点；
 * 3. 刷新按本地记忆首帧恢复折叠 / 展开；存储坏值 / 写入抛错静默降级；
 * 4. 折叠再展开保留既有站点选中态；开关可键盘聚焦；样式守卫钉死开关与折叠层写法。
 */
// @ts-expect-error Node 内置模块：@types/node 未安装，但 vitest 运行在 Node 里。
import { readFileSync } from "node:fs";
import { App as AntdApp } from "antd";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import type { TrackOverviewOut } from "../../types";
import TrackerRouteMap, { type TrackerRouteMapProps } from "./TrackerRouteMap";
import { ROUTE_COLLAPSED_STORAGE_KEY } from "./routeCollapseState";

declare const process: { cwd(): string };

function makeOverview(): TrackOverviewOut {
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

function ruleBlock(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  if (!match) throw new Error(`CSS 中找不到规则：${selector}`);
  return match[1];
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("TrackerRouteMap 折叠", () => {
  it("默认展开：开关 aria-expanded=true，折叠层未隐藏，摘要 / 今日待办 / 底栏常驻", () => {
    renderMap();
    const toggle = screen.getByLabelText(t("trackerPage.route.collapse"));
    expect(toggle).toHaveAttribute("aria-expanded", "true");

    const collapse = document.querySelector(".tracker-route-collapse")!;
    expect(collapse.getAttribute("id")).toBe(toggle.getAttribute("aria-controls"));
    expect(collapse).not.toHaveAttribute("inert");
    expect(collapse).not.toHaveAttribute("aria-hidden");

    expect(document.querySelector(".tracker-route-caption")).toBeInTheDocument();
    expect(document.querySelector(".tracker-route-today")).toBeInTheDocument();
    expect(document.querySelectorAll(".tracker-route-filter")).toHaveLength(2);
  });

  it("点开关收起：折叠层 inert + aria-hidden，写入本地记忆，不触发筛选回调", () => {
    const { callbacks } = renderMap();
    fireEvent.click(screen.getByLabelText(t("trackerPage.route.collapse")));

    const toggle = screen.getByLabelText(t("trackerPage.route.expand"));
    expect(toggle).toHaveAttribute("aria-expanded", "false");

    const collapse = document.querySelector(".tracker-route-collapse")!;
    expect(collapse).toHaveAttribute("inert");
    expect(collapse).toHaveAttribute("aria-hidden", "true");
    expect(window.localStorage.getItem(ROUTE_COLLAPSED_STORAGE_KEY)).toBe("1");

    expect(callbacks.onSelectStatus).not.toHaveBeenCalled();
    expect(document.querySelector(".tracker-route-caption")).toBeInTheDocument();
    expect(document.querySelectorAll(".tracker-route-filter")).toHaveLength(2);
  });

  it("刷新按本地记忆首帧恢复：折叠后重渲染仍折叠，存展开后重渲染仍展开", () => {
    window.localStorage.setItem(ROUTE_COLLAPSED_STORAGE_KEY, "1");
    const first = renderMap();
    expect(document.querySelector(".tracker-route-toggle")).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    first.utils.unmount();

    const second = renderMap();
    expect(document.querySelector(".tracker-route-toggle")).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    second.utils.unmount();

    window.localStorage.setItem(ROUTE_COLLAPSED_STORAGE_KEY, "0");
    const third = renderMap();
    expect(document.querySelector(".tracker-route-toggle")).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    third.utils.unmount();
  });

  it("坏值回落展开；写入抛错时点击仍切换 UI，不向外抛异常", () => {
    window.localStorage.setItem(ROUTE_COLLAPSED_STORAGE_KEY, "{}");
    renderMap();
    expect(document.querySelector(".tracker-route-toggle")).toHaveAttribute(
      "aria-expanded",
      "true",
    );

    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    fireEvent.click(document.querySelector(".tracker-route-toggle")!);
    expect(document.querySelector(".tracker-route-toggle")).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  it("折叠再展开保留既有站点选中态，开关不产生额外 onSelectStatus 调用", () => {
    const { callbacks } = renderMap({ status: "screening" });
    let stop = document.querySelector('[data-stop="screening"]')!;
    expect(stop).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(document.querySelector(".tracker-route-toggle")!);
    fireEvent.click(document.querySelector(".tracker-route-toggle")!);
    stop = document.querySelector('[data-stop="screening"]')!;
    expect(stop).toHaveAttribute("aria-pressed", "true");
    expect(callbacks.onSelectStatus).not.toHaveBeenCalled();
  });

  it("开关是原生 button 且可键盘聚焦", () => {
    renderMap();
    const toggle = document.querySelector(".tracker-route-toggle")! as HTMLButtonElement;
    expect(toggle.type).toBe("button");
    toggle.focus();
    expect(document.activeElement).toBe(toggle);
  });

  it("样式守卫：开关无底色无边框默认半透明；折叠层过渡 grid-template-rows；reduce 去过渡", () => {
    const collapseCss = readFileSync(
      [process.cwd(), "src", "styles", "tracker-route-collapse.css"].join("/"),
      "utf8",
    );
    const toggleBlock = ruleBlock(collapseCss, ".tracker-route-toggle");
    expect(toggleBlock).toMatch(/background:\s*transparent|background:\s*none/);
    expect(toggleBlock).toMatch(/border:\s*0/);
    expect(toggleBlock).toMatch(/opacity:\s*0\.45/);

    const collapseBlock = ruleBlock(collapseCss, ".tracker-route-collapse");
    expect(collapseBlock).toContain("grid-template-rows");
    expect(collapseBlock).toContain("transition");

    expect(collapseCss).toContain("prefers-reduced-motion: reduce");
    const reduceSegment = collapseCss.split("prefers-reduced-motion: reduce")[1];
    expect(reduceSegment).toContain("transition: none");
  });
});
