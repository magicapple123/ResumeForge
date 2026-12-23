// SPDX-License-Identifier: Apache-2.0
/**
 * 今日待办抽屉（015-05）：列表渲染、空态、点击条目回调打开详情。
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import TrackerTodayDrawer from "./TrackerTodayDrawer";

const apiMocks = vi.hoisted(() => ({ listTodayTracks: vi.fn() }));
vi.mock("../../api/tracker", () => apiMocks);

function renderDrawer(overrides: Partial<Parameters<typeof TrackerTodayDrawer>[0]> = {}) {
  return render(
    <TrackerTodayDrawer open onClose={vi.fn()} filters={{}} onOpenTrack={vi.fn()} {...overrides} />,
  );
}

const TODAY_ITEM = {
  id: 11,
  company: "示例科技",
  title: "后端开发实习生",
  status: "applied",
  applied_at: "2026-09-18",
  status_date: "",
  next_action: "确认面试时间",
  next_action_date: "2026-12-24",
  stage_note: "",
};

describe("TrackerTodayDrawer", () => {
  it("渲染今日条目，点击回调打开对应进度", async () => {
    apiMocks.listTodayTracks.mockResolvedValue({ total: 1, items: [TODAY_ITEM] });
    const onOpenTrack = vi.fn();
    renderDrawer({ onOpenTrack });

    await waitFor(() => expect(apiMocks.listTodayTracks).toHaveBeenCalled());
    expect(await screen.findByText(TODAY_ITEM.company)).toBeInTheDocument();
    fireEvent.click(document.querySelector(".tracker-today-item") as HTMLElement);
    expect(onOpenTrack).toHaveBeenCalledWith(11);
  });

  it("空结果给待办空态", async () => {
    apiMocks.listTodayTracks.mockResolvedValue({ total: 0, items: [] });
    renderDrawer();

    await waitFor(() => expect(apiMocks.listTodayTracks).toHaveBeenCalled());
    expect(await screen.findByText(t("trackerPage.today.empty"))).toBeInTheDocument();
  });
});
