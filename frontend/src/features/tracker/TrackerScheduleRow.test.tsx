// SPDX-License-Identifier: Apache-2.0
/**
 * 并行日程行的展示与动作契约（ISSUE-015 · 015-04）。
 * 今天固定为 2026-12-24，窗口 [-20, 8] 天；日期算术本身在 trackTimeline.test.ts 里覆盖，
 * 这里钉住渲染结构、回调接线与安全链接规则。
 */
import { App as AntdApp } from "antd";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import { TRACK_STATUS_LABEL_KEYS } from "../../i18n/enum/tracker";
import type { Track } from "../../types";
import TrackerScheduleRow, { type ScheduleRowActions } from "./TrackerScheduleRow";

const TODAY = "2026-12-24";
const LEFT = -20;
const RIGHT = 8;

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

function renderRow(patch: Partial<Track> = {}, actions: Partial<ScheduleRowActions> = {}) {
  const track = { ...BASE, ...patch };
  const callbacks: ScheduleRowActions = {
    onOpenDetail: vi.fn(),
    onEdit: vi.fn(),
    onDelete: vi.fn(),
    onOpenJob: vi.fn(),
    ...actions,
  };
  const utils = render(
    <MemoryRouter initialEntries={["/tracker"]}>
      <AntdApp>
        <TrackerScheduleRow
          track={track}
          today={TODAY}
          leftDiff={LEFT}
          rightDiff={RIGHT}
          rowIndex={0}
          guides={[0, 100]}
          {...callbacks}
        />
      </AntdApp>
    </MemoryRouter>,
  );
  return { track, callbacks, utils };
}

describe("agenda row identity", () => {
  it("shows company and job, opens detail on company click", () => {
    const { callbacks } = renderRow();
    expect(document.querySelector(".agenda-company")?.textContent).toBe("澄光科技");
    expect(document.querySelector(".agenda-job-link")?.textContent).toBe("前端开发实习生");
    fireEvent.click(document.querySelector(".agenda-company") as HTMLElement);
    expect(callbacks.onOpenDetail).toHaveBeenCalledTimes(1);
  });

  it("renders a safe external link with noopener", () => {
    renderRow();
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("href", "https://example.com/jobs/7");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("does not render an unsafe scheme link", () => {
    renderRow({ link: "javascript:alert(1)" });
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});

describe("agenda row timeline", () => {
  it("opens detail when clicking the timeline track", () => {
    const { callbacks } = renderRow();
    fireEvent.click(document.querySelector(".agenda-plot") as HTMLElement);
    expect(callbacks.onOpenDetail).toHaveBeenCalledTimes(1);
  });

  it("draws applied hollow dot, status solid dot and next diamond", () => {
    renderRow();
    expect(document.querySelector(".agenda-dot--applied")).toBeInTheDocument();
    expect(document.querySelector(".agenda-dot--status")).toBeInTheDocument();
    expect(document.querySelector(".agenda-diamond")).toBeInTheDocument();
  });

  it("shows the missing-date note when every date is empty", () => {
    renderRow({ applied_at: "", status_date: "", next_action_date: "" });
    expect(screen.getByText(t("trackerPage.detail.dateEmpty"))).toBeInTheDocument();
    expect(document.querySelector(".agenda-dot--applied")).not.toBeInTheDocument();
    expect(document.querySelector(".agenda-diamond")).not.toBeInTheDocument();
  });

  it("flags an outside edge when a date predates the window", () => {
    renderRow({ applied_at: "2026-11-01", status_date: "", next_action_date: "" });
    expect(document.querySelector(".agenda-edge--before")).toBeInTheDocument();
    expect(document.querySelector(".agenda-edge--after")).not.toBeInTheDocument();
  });

  it("draws no planned segment and no diamond when there is no next date", () => {
    renderRow({ next_action: "", next_action_date: "" });
    expect(document.querySelector(".agenda-line--planned")).not.toBeInTheDocument();
    expect(document.querySelector(".agenda-diamond")).not.toBeInTheDocument();
  });

  it("hides nodes that fall outside the window instead of clamping them to the edge", () => {
    // applied 早于左边界、status 晚于右边界，两个节点都不应出现在时间轴上。
    renderRow({ applied_at: "2026-11-01", status_date: "2027-01-20", next_action_date: "" });
    expect(document.querySelector(".agenda-dot--applied")).not.toBeInTheDocument();
    expect(document.querySelector(".agenda-dot--status")).not.toBeInTheDocument();
    expect(document.querySelector(".agenda-diamond")).not.toBeInTheDocument();
  });

  it("keeps the planned segment clipped to the plot when the next date runs past the right edge", () => {
    renderRow({ next_action_date: "2027-01-20" });
    const planned = document.querySelector(".agenda-line--planned");
    expect(planned).toBeInTheDocument();
    // 右端点在窗口外，菱形不绘制；裁剪区间由 segmentInWindow 纯函数单测钉死。
    expect(document.querySelector(".agenda-diamond")).not.toBeInTheDocument();
  });
});

describe("agenda row status menu", () => {
  it("opens the dropdown and calls onStatusChange for the picked status", () => {
    const onStatusChange = vi.fn();
    renderRow({}, { onStatusChange });
    fireEvent.click(screen.getByRole("button", { name: /更改/ }));
    fireEvent.click(screen.getByText(t(TRACK_STATUS_LABEL_KEYS.offer)));
    expect(onStatusChange).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }), "offer");
  });

  it("keeps the status button read-only without the callback", () => {
    renderRow();
    const button = screen.getByRole("button", { name: /更改/ });
    expect(button).toBeDisabled();
  });
});

describe("agenda row actions", () => {
  it("offers detail, edit and delete in the more menu", () => {
    const { callbacks } = renderRow();
    fireEvent.click(screen.getByRole("button", { name: /更多/ }));
    fireEvent.click(screen.getByText(t("trackerPage.action.viewDetail")));
    expect(callbacks.onOpenDetail).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: /更多/ }));
    fireEvent.click(screen.getByText(t("trackerUi.card.action.edit")));
    expect(callbacks.onEdit).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: /更多/ }));
    fireEvent.click(screen.getByText(t("trackerUi.card.action.delete")));
    expect(callbacks.onDelete).toHaveBeenCalledTimes(1);
  });

  it("offers the linked job entry only when a job id exists", () => {
    const { callbacks } = renderRow({ job_link_id: null });
    fireEvent.contextMenu(document.querySelector(".agenda-row") as HTMLElement);
    expect(screen.queryByText(t("trackerPage.action.viewJob"))).not.toBeInTheDocument();
    expect(callbacks.onOpenJob).not.toHaveBeenCalled();
  });

  it("calls onOpenJob from the context menu linked job entry", () => {
    const { callbacks } = renderRow();
    fireEvent.contextMenu(document.querySelector(".agenda-row") as HTMLElement);
    fireEvent.click(screen.getByText(t("trackerPage.action.viewJob")));
    expect(callbacks.onOpenJob).toHaveBeenCalledWith(42);
  });
});

describe("agenda row quick edit", () => {
  it("renders a static note when no save callback is provided", () => {
    renderRow();
    expect(document.querySelector(".track-stage-note.is-static")).toBeInTheDocument();
  });

  it("renders an editable trigger when the save callback exists", () => {
    const onQuickEditSave = vi.fn().mockResolvedValue({ ok: true } as const);
    renderRow({}, { onQuickEditSave });
    expect(document.querySelector(".track-stage-note.track-quick-trigger")).toBeInTheDocument();
  });
});

describe("agenda row due date", () => {
  it("marks an overdue next step", () => {
    renderRow({ next_action_date: "2026-12-20", next_action: "跟进面试结果" });
    expect(document.querySelector(".agenda-next-overdue")).toBeInTheDocument();
  });
});
