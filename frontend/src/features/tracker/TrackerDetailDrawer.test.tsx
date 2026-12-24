// SPDX-License-Identifier: Apache-2.0
/**
 * 进度详情抽屉（015-05）：加载后字段、错误重试、外部记录提示条、编辑出口。
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import { makeTrack } from "../../test/trackerPageHarness";
import TrackerDetailDrawer from "./TrackerDetailDrawer";

const apiMocks = vi.hoisted(() => ({ getTrack: vi.fn() }));
vi.mock("../../api/tracker", () => apiMocks);

function renderDrawer(overrides: Partial<Parameters<typeof TrackerDetailDrawer>[0]> = {}) {
  return render(
    <TrackerDetailDrawer
      trackId={1}
      onClose={vi.fn()}
      onEdit={vi.fn()}
      onOpenJob={vi.fn()}
      {...overrides}
    />,
  );
}

const TRACK = makeTrack({
  id: 1,
  company: "示例科技",
  title: "后端开发实习生",
  next_action: "确认面试时间",
  note: "备注内容",
  evidence: "面试邀约截图",
  latest_followup: "2026-12-20T09:00:00",
});

describe("TrackerDetailDrawer", () => {
  it("加载后渲染公司、下一步、备注与依据", async () => {
    apiMocks.getTrack.mockResolvedValue(TRACK);
    renderDrawer();

    await waitFor(() => expect(apiMocks.getTrack).toHaveBeenCalledWith(1));
    expect(await screen.findByText(TRACK.company)).toBeInTheDocument();
    expect(screen.getByText(TRACK.next_action)).toBeInTheDocument();
    expect(screen.getByText(TRACK.note)).toBeInTheDocument();
    expect(screen.getByText(TRACK.evidence)).toBeInTheDocument();
  });

  it("编辑按钮把记录交给宿主转整份编辑", async () => {
    apiMocks.getTrack.mockResolvedValue(TRACK);
    const onEdit = vi.fn();
    renderDrawer({ onEdit });

    await screen.findByText(TRACK.company);
    const editButton = screen.getByText(t("trackerPage.detail.edit")).closest("button");
    expect(editButton).not.toBeNull();
    fireEvent.click(editButton as HTMLElement);
    expect(onEdit).toHaveBeenCalledWith(TRACK);
  });

  it("加载失败给错误态并可重试", async () => {
    apiMocks.getTrack.mockRejectedValue(new Error("404"));
    renderDrawer();

    expect(await screen.findByText(t("trackerPage.detail.error"))).toBeInTheDocument();
    const retryButton = screen.getAllByRole("button", { name: /重\s*试/ })[0];
    expect(retryButton).toBeInTheDocument();
    fireEvent.click(retryButton);
    await waitFor(() => expect(apiMocks.getTrack).toHaveBeenCalledTimes(2));
  });

  it("外部记录显示「不在当前日程中」提示条", async () => {
    apiMocks.getTrack.mockResolvedValue(TRACK);
    renderDrawer({ linkedOutside: true });

    await screen.findByText(TRACK.company);
    expect(screen.getByText(t("trackerPage.detail.linkedOutside"))).toBeInTheDocument();
  });

  it("状态控件与原型一致：阶段色圆点 + 无边框按钮；传入快捷编辑后下一步可点", async () => {
    apiMocks.getTrack.mockResolvedValue(
      makeTrack({ ...TRACK, status: "interview", stage_note: "一面通过" }),
    );
    const onQuickEditSave = vi.fn();
    renderDrawer({
      onStatusChange: vi.fn(),
      onQuickEditSave,
      quickSavingId: null,
    });

    await screen.findByText(TRACK.company);
    const statusButton = screen.getByRole("button", {
      name: t("trackerUi.card.aria.statusMenu", {
        name: TRACK.company,
        status: t("enumsTracker.status.interview"),
      }),
    });
    expect(statusButton).toHaveAttribute("data-hi-stage", "interview");
    expect(statusButton.querySelector(".tracker-detail-status-dot")).not.toBeNull();
    expect(
      screen.getByRole("button", {
        name: t("trackerUi.quick.aria.editNext", { text: TRACK.next_action }),
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: t("trackerUi.quick.aria.editStage", { text: "一面通过" }),
      }),
    ).toBeInTheDocument();
  });
});
