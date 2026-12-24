// SPDX-License-Identifier: Apache-2.0
/**
 * 并行日程视图的容器契约（ISSUE-015 · 015-04 / 015-08）：
 * 工具栏文案、图例、跨度切换、空态与动作回调透传。行内细节在 TrackerScheduleRow.test.tsx。
 */
import { App as AntdApp } from "antd";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import type { Track } from "../../types";
import { AGENDA_VIEW_STORAGE_KEY } from "./agendaViewState";
import TrackerAgenda, { type TrackerAgendaProps } from "./TrackerAgenda";

beforeEach(() => {
  window.localStorage.removeItem(AGENDA_VIEW_STORAGE_KEY);
});

const BASE: Track = {
  id: 7,
  company: "澄光科技",
  title: "前端开发实习生",
  status: "interview",
  stage_note: "二面安排中",
  applied_at: "2026-12-18",
  status_date: "2026-12-22",
  next_action: "确认二面时间",
  next_action_date: "2026-12-28",
  note: "",
  evidence: "",
  source: "manual",
  job_id: null,
  job_link_id: 42,
  resume_id: null,
  external_resume_id: null,
  resume_title: "",
  channel: "unknown",
  link: "https://example.com/jobs/7",
  created_at: "2026-12-18T08:00:00",
  updated_at: "2026-12-22T08:00:00",
};

function renderAgenda(props: Partial<TrackerAgendaProps> = {}) {
  const onOpenDetail = vi.fn();
  const actions: TrackerAgendaProps["actions"] = {
    onOpenDetail,
    onEdit: vi.fn(),
    onDelete: vi.fn(),
    onOpenJob: vi.fn(),
  };
  const utils = render(
    <MemoryRouter initialEntries={["/tracker"]}>
      <AntdApp>
        <TrackerAgenda items={[BASE]} totalCount={128} actions={actions} {...props} />
      </AntdApp>
    </MemoryRouter>,
  );
  return { onOpenDetail, utils };
}

describe("agenda toolbar", () => {
  it("shows title, totals and legend", () => {
    renderAgenda();
    expect(screen.getByText(t("trackerPage.agenda.title"))).toBeInTheDocument();
    expect(screen.getByText(t("trackerPage.agenda.totals", { count: 128 }))).toBeInTheDocument();
    const legend = document.querySelector(".agenda-legend")?.textContent ?? "";
    expect(legend).toContain(t("trackerPage.agenda.legend.applied"));
    expect(legend).toContain(t("trackerPage.agenda.legend.status"));
    expect(legend).toContain(t("trackerPage.agenda.legend.next"));
  });

  it("offers the three span options", () => {
    renderAgenda();
    expect(screen.getByText(t("trackerPage.agenda.span2"))).toBeInTheDocument();
    expect(screen.getByText(t("trackerPage.agenda.span4"))).toBeInTheDocument();
    expect(screen.getByText(t("trackerPage.agenda.span6"))).toBeInTheDocument();
  });

  it("shows the filter tag with the clear × on the left and clears it on click", () => {
    const onClearStatus = vi.fn();
    renderAgenda({ statusFilter: "interview", statusFilterLabel: "面试", onClearStatus });
    const tag = document.querySelector(".agenda-filter-tag");
    expect(tag?.textContent).toContain("面试");
    // × 在文本之前（原型顺序：「× 面试」）。
    expect(tag?.firstElementChild?.className).toBe("agenda-filter-tag-close");
    fireEvent.click(document.querySelector(".agenda-filter-tag-close") as HTMLElement);
    expect(onClearStatus).toHaveBeenCalledTimes(1);
  });
});

describe("agenda body", () => {
  it("renders one row per item and forwards the detail callback", () => {
    const { onOpenDetail } = renderAgenda();
    expect(document.querySelector(".agenda-company")?.textContent).toBe("澄光科技");
    fireEvent.click(document.querySelector(".agenda-company") as HTMLElement);
    expect(onOpenDetail).toHaveBeenCalledTimes(1);
  });

  it("shows the empty state when there are no items", () => {
    renderAgenda({ items: [], totalCount: 0 });
    expect(screen.getByText(t("trackerPage.empty.filtered"))).toBeInTheDocument();
    expect(document.querySelector(".agenda-company")).not.toBeInTheDocument();
  });

  it("changes the tick count when the span switches to six weeks", () => {
    renderAgenda();
    expect(document.querySelectorAll(".agenda-head-tick")).toHaveLength(8);
    fireEvent.click(screen.getByText(t("trackerPage.agenda.span6")));
    expect(document.querySelectorAll(".agenda-head-tick")).toHaveLength(7);
  });

  it("记忆上次时间轴的跨度与平移位置，下次进入恢复；点「今天」归零并保存", () => {
    const first = renderAgenda();
    fireEvent.click(screen.getByText(t("trackerPage.agenda.span6")));
    // 切跨度后原型行为：偏移先归零；再向左移轴两次（6 周步长 7 天 → offset -14）。
    fireEvent.click(screen.getByRole("button", { name: t("trackerPage.agenda.moveEarlier") }));
    fireEvent.click(screen.getByRole("button", { name: t("trackerPage.agenda.moveEarlier") }));
    expect(JSON.parse(window.localStorage.getItem(AGENDA_VIEW_STORAGE_KEY) || "{}")).toEqual({
      span: 42,
      offset: -14,
    });
    first.utils.unmount();

    // 第二次进入：选中 6 周，且接着向左移一次应从 -14 变 -21（证明 -14 被恢复而非 0）。
    renderAgenda();
    expect(
      screen.getByText(t("trackerPage.agenda.span6")).closest(".ant-segmented-item")?.className,
    ).toContain("ant-segmented-item-selected");
    fireEvent.click(screen.getByRole("button", { name: t("trackerPage.agenda.moveEarlier") }));
    expect(JSON.parse(window.localStorage.getItem(AGENDA_VIEW_STORAGE_KEY) || "{}")).toEqual({
      span: 42,
      offset: -21,
    });

    fireEvent.click(screen.getByRole("button", { name: t("trackerPage.agenda.today") }));
    expect(JSON.parse(window.localStorage.getItem(AGENDA_VIEW_STORAGE_KEY) || "{}")).toEqual({
      span: 42,
      offset: 0,
    });
  });
});
