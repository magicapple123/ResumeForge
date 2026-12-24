// SPDX-License-Identifier: Apache-2.0
/**
 * 并行日程动画同步的组件契约（ISSUE-019）：
 * 同一次渲染里表头刻度、竖向网格与每一行都拿到同一组当前帧边界；连续快点可重定向；
 * 卸载不残留 rAF；减弱动效直接到终态、不调度帧。rAF 与时钟由测试桩接管。
 */
import { App as AntdApp } from "antd";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import type { Track } from "../../types";
import { AGENDA_VIEW_STORAGE_KEY } from "./agendaViewState";
import TrackerAgenda, { type TrackerAgendaProps } from "./TrackerAgenda";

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

function makeItem(id: number): Track {
  return { ...BASE, id };
}

function renderAgenda(items: Track[]) {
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
        <TrackerAgenda items={items} totalCount={items.length} actions={actions} />
      </AntdApp>
    </MemoryRouter>,
  );
  return { onOpenDetail, utils };
}

/** 收集某选择器下每个元素的内联 left 百分比，逐帧比对同一坐标系。 */
function leftStyles(selector: string): string[] {
  return [...document.querySelectorAll(selector)].map((el) => (el as HTMLElement).style.left);
}

/** 行内状态圆点（排除图例里的同名圆点）。 */
const STATUS_DOT_SELECTOR = ".agenda-markers .agenda-dot--status";

describe("agenda slide single-source", () => {
  let rafCallbacks: FrameRequestCallback[];
  let rafSpy: ReturnType<typeof vi.fn>;
  let cancelSpy: ReturnType<typeof vi.fn>;
  let nowValue: number;

  beforeEach(() => {
    window.localStorage.removeItem(AGENDA_VIEW_STORAGE_KEY);
    rafCallbacks = [];
    rafSpy = vi.fn((callback: FrameRequestCallback) => {
      rafCallbacks.push(callback);
      return rafCallbacks.length;
    });
    cancelSpy = vi.fn();
    vi.stubGlobal("requestAnimationFrame", rafSpy);
    vi.stubGlobal("cancelAnimationFrame", cancelSpy);
    nowValue = 1000;
    vi.stubGlobal("performance", { now: () => nowValue });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function runLatestFrame(offsetMs: number): void {
    const callback = rafCallbacks[rafCallbacks.length - 1];
    act(() => {
      callback(nowValue + offsetMs);
    });
  }

  it("ticks and guides share the same bounds in every frame; rows share them too", () => {
    renderAgenda([makeItem(7), makeItem(8)]);
    fireEvent.click(screen.getByRole("button", { name: t("trackerPage.agenda.moveLater") }));
    expect(rafSpy).toHaveBeenCalledTimes(1);

    for (const frame of [0, 120, 240]) {
      runLatestFrame(frame);
      const ticks = leftStyles(".agenda-head-tick");
      const guides = leftStyles(".agenda-guide");
      expect(ticks.length).toBeGreaterThan(0);
      expect(guides).toEqual(ticks);
      // 两行的状态圆点落在同一坐标系：左值逐帧一致。
      const dots = leftStyles(STATUS_DOT_SELECTOR);
      expect(dots.length).toBe(2);
      expect(dots[0]).toBe(dots[1]);
    }
  });

  it("a second click mid-slide cancels the old frame and settles on the new target", () => {
    renderAgenda([makeItem(7)]);
    fireEvent.click(screen.getByRole("button", { name: t("trackerPage.agenda.moveLater") }));

    fireEvent.click(screen.getByRole("button", { name: t("trackerPage.agenda.moveLater") }));
    // 旧帧被取消，新帧重新排队；重定向不死锁。
    expect(cancelSpy).toHaveBeenCalledWith(1);
    expect(rafSpy).toHaveBeenCalledTimes(2);
    runLatestFrame(240);

    const ticks = leftStyles(".agenda-head-tick");
    const guides = leftStyles(".agenda-guide");
    expect(guides).toEqual(ticks);
  });

  it("cancels the pending rAF when the component unmounts", () => {
    const { utils } = renderAgenda([makeItem(7)]);
    fireEvent.click(screen.getByRole("button", { name: t("trackerPage.agenda.moveEarlier") }));
    expect(rafCallbacks).toHaveLength(1);
    utils.unmount();
    expect(cancelSpy).toHaveBeenCalledWith(1);
  });

  it("jumps to the final state without scheduling rAF under reduced motion", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: true,
        media: query,
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
      })),
    );
    renderAgenda([makeItem(7)]);
    fireEvent.click(screen.getByRole("button", { name: t("trackerPage.agenda.moveLater") }));
    expect(rafSpy).not.toHaveBeenCalled();
    expect(leftStyles(".agenda-guide")).toEqual(leftStyles(".agenda-head-tick"));
  });
});
