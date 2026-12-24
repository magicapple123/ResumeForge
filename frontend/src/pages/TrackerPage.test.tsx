// SPDX-License-Identifier: Apache-2.0
/**
 * 求职进度页（ISSUE-015 编排壳）：顶部概览、并行日程、筛选、分页、删除撤销、深链口径与 T9 指标配色。
 *
 * 旧版漏斗/构成条/记录卡片已下线（由线路图 TrackerRouteMap 与并行日程 TrackerAgenda 取代），
 * 本文件只守页面接线层：数据口径、空态/错误态、分页、删除刷新、URL 恢复与指标类名。
 */
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../i18n";
import {
  cleanupTrackerPage,
  makeOverview,
  makePage,
  makeTrack,
  renderPage,
  resetTrackerApiMocks,
} from "../test/trackerPageHarness";

const apiMocks = vi.hoisted(() => ({
  listTracks: vi.fn(),
  listTrackStats: vi.fn(),
  listTracksPage: vi.fn(),
  getTrack: vi.fn(),
  createTrack: vi.fn(),
  updateTrack: vi.fn(),
  deleteTrack: vi.fn(),
  getTrackOverview: vi.fn(),
  listTodayTracks: vi.fn(),
  exportTracks: vi.fn(),
}));

vi.mock("../api/tracker", () => apiMocks);
vi.mock("../utils/download", () => ({ downloadBlob: vi.fn(), printHtml: vi.fn() }));

const jobApiMocks = vi.hoisted(() => ({ listJobs: vi.fn(), getJob: vi.fn() }));
vi.mock("../api/jobs", () => jobApiMocks);

beforeEach(() => {
  resetTrackerApiMocks(apiMocks, jobApiMocks);
});

afterEach(cleanupTrackerPage);

describe("TrackerPage 概览与日程", () => {
  it("概览加载中渲染骨架占位、不渲染 0 值指标；完成后骨架消失", async () => {
    apiMocks.getTrackOverview.mockReturnValueOnce(new Promise(() => {}));
    const { unmount } = renderPage();
    expect(screen.queryByText(t("trackerPage.stat.total"))).not.toBeInTheDocument();
    expect(document.querySelector(".tracker-summary-skeleton")).not.toBeNull();
    expect(document.querySelector(".tracker-summary")).toHaveAttribute("aria-busy", "true");
    unmount();

    renderPage();
    expect(await screen.findByText(t("trackerPage.stat.total"))).toBeInTheDocument();
    expect(document.querySelector(".tracker-summary-skeleton")).toBeNull();
    expect(document.querySelector(".tracker-summary")).not.toHaveAttribute("aria-busy");
  });

  it("日程行渲染公司、岗位与阶段说明；⋯ 菜单有编辑、不含来源项", async () => {
    apiMocks.listTracksPage.mockResolvedValue(
      makePage([makeTrack({ status: "interview", stage_note: "二面" })]),
    );
    apiMocks.getTrackOverview.mockResolvedValue(makeOverview([makeTrack({ status: "interview" })]));
    renderPage();

    expect(await screen.findByText("示例科技")).toBeInTheDocument();
    expect(screen.getByText("后端开发实习生")).toBeInTheDocument();
    expect(screen.getByText("二面")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: t("trackerUi.card.aria.more", { name: "示例科技" }),
      }),
    );
    const menu = await screen.findByRole("menu");
    expect(
      within(menu).getByRole("menuitem", { name: t("trackerUi.card.action.edit") }),
    ).toBeInTheDocument();
    expect(within(menu).queryByRole("menuitem", { name: t("trackerUi.source.apply") })).toBeNull();
  });

  it("逾期的下一步带逾期标记，未逾期行不带", async () => {
    const tracks = [
      makeTrack({ id: 1, next_action: "确认面试时间", next_action_date: "2000-01-01" }),
      makeTrack({ id: 99, next_action_date: "2999-01-01" }),
    ];
    apiMocks.listTracksPage.mockResolvedValue(makePage(tracks));
    apiMocks.getTrackOverview.mockResolvedValue(makeOverview(tracks));
    renderPage();

    expect(await screen.findByText(/确认面试时间/)).toBeInTheDocument();
    expect(document.querySelectorAll(".agenda-next-overdue")).toHaveLength(1);
  });

  it("翻页时用新页码重新拉取，取到旧截断之外的记录", async () => {
    const pageOne = Array.from({ length: 20 }, (_, index) =>
      makeTrack({ id: index + 1, company: `公司-${String(index + 1).padStart(3, "0")}` }),
    );
    apiMocks.listTracksPage
      .mockResolvedValueOnce(makePage(pageOne, 21))
      .mockResolvedValueOnce(makePage([makeTrack({ id: 21, company: "深层历史公司" })], 21));
    apiMocks.getTrackOverview.mockResolvedValue(makeOverview(pageOne));
    renderPage();

    expect(await screen.findByText("公司-001")).toBeInTheDocument();
    expect(screen.queryByText("深层历史公司")).not.toBeInTheDocument();

    fireEvent.click(within(screen.getAllByTitle("2")[0]).getByText("2"));

    await waitFor(() =>
      expect(apiMocks.listTracksPage).toHaveBeenLastCalledWith(
        { status: "", keyword: "", jobId: undefined, hideCollectedJobs: false },
        2,
        20,
        undefined,
        undefined,
      ),
    );
    expect(await screen.findByText("深层历史公司")).toBeInTheDocument();
  });

  it("空列表只在日程卡内渲染一个空态", async () => {
    renderPage();
    expect(await screen.findByText(t("trackerPage.empty.filtered"))).toBeInTheDocument();
    expect(screen.getAllByText(t("trackerPage.empty.filtered"))).toHaveLength(1);
  });

  it("列表加载失败给错误态，不渲染空列表", async () => {
    apiMocks.listTracksPage.mockRejectedValue(new Error("接口不可用"));
    renderPage();

    expect(await screen.findByText("接口不可用")).toBeInTheDocument();
    // 错误态下不再同时渲染日程卡与「没有符合条件」空态（避免错误 + 空态双提示）。
    expect(screen.queryByText(t("trackerPage.empty.filtered"))).not.toBeInTheDocument();
    expect(document.querySelector(".agenda")).toBeNull();
  });
});

describe("TrackerPage 删除与刷新", () => {
  it("删除一条：调删除端点并给撤销入口，列表与概览一起重拉", async () => {
    apiMocks.listTracksPage.mockResolvedValue(makePage([makeTrack()]));
    apiMocks.getTrackOverview.mockResolvedValue(makeOverview([makeTrack()]));
    apiMocks.deleteTrack.mockResolvedValue(undefined);
    renderPage();
    await screen.findByText("示例科技");

    const listBefore = apiMocks.listTracksPage.mock.calls.length;
    const overviewBefore = apiMocks.getTrackOverview.mock.calls.length;

    fireEvent.click(
      screen.getByRole("button", {
        name: t("trackerUi.card.aria.more", { name: "示例科技" }),
      }),
    );
    fireEvent.click(await screen.findByText(t("trackerUi.card.action.delete")));

    await waitFor(() => expect(apiMocks.deleteTrack).toHaveBeenCalledWith(1));
    expect(await screen.findByText(t("toast.deleted.single"))).toBeInTheDocument();
    await waitFor(() => {
      expect(apiMocks.listTracksPage.mock.calls.length).toBeGreaterThan(listBefore);
      expect(apiMocks.getTrackOverview.mock.calls.length).toBeGreaterThan(overviewBefore);
    });
  });
});

describe("TrackerPage 深链与筛选口径", () => {
  it("job_id 深链：概览、列表、导出都带岗位", async () => {
    jobApiMocks.getJob.mockResolvedValue({ id: 7, title: "市场运营专员", company: "示例科技" });
    apiMocks.exportTracks.mockResolvedValue({ blob: new Blob(["x"]), filename: "a.csv" });
    apiMocks.listTracksPage.mockResolvedValue(makePage([makeTrack({ job_id: 7 })]));
    apiMocks.getTrackOverview.mockResolvedValue(makeOverview([makeTrack({ job_id: 7 })]));
    renderPage(["/tracker?job_id=7"]);
    await screen.findByText(/只看该岗位的投递/);

    await waitFor(() =>
      expect(apiMocks.getTrackOverview).toHaveBeenCalledWith(expect.objectContaining({ jobId: 7 })),
    );
    expect(apiMocks.listTracksPage).toHaveBeenCalledWith(
      expect.objectContaining({ jobId: 7 }),
      1,
      20,
      undefined,
      undefined,
    );

    // 导出菜单只在点击时展开：悬停不该弹出浮层。
    const exportButton = screen.getByRole("button", { name: /导出/ });
    fireEvent.mouseEnter(exportButton);
    expect(document.querySelector(".ant-dropdown:not(.ant-dropdown-hidden)")).toBeNull();

    fireEvent.click(exportButton);
    await waitFor(() =>
      expect(document.querySelector(".ant-dropdown:not(.ant-dropdown-hidden)")).not.toBeNull(),
    );
    fireEvent.click(await screen.findByText(t("trackerPage.export.csv")));
    await waitFor(() =>
      expect(apiMocks.exportTracks).toHaveBeenCalledWith("csv", {
        status: "",
        keyword: "",
        jobId: 7,
        hideCollectedJobs: false,
      }),
    );
  });

  it("从 URL 恢复状态筛选与关键词，搜索框回填", async () => {
    apiMocks.listTracksPage.mockResolvedValue(makePage([]));
    apiMocks.getTrackOverview.mockResolvedValue(makeOverview([]));
    renderPage(["/tracker?status=interview&keyword=%E7%A4%BA%E4%BE%8B"]);

    await waitFor(() =>
      expect(apiMocks.listTracksPage).toHaveBeenLastCalledWith(
        { status: "interview", keyword: "示例", jobId: undefined, hideCollectedJobs: false },
        1,
        20,
        undefined,
        undefined,
      ),
    );
    const searchInput = screen.getByPlaceholderText(
      "搜索公司、岗位、备注或下一步",
    ) as HTMLInputElement;
    expect(searchInput.value).toBe("示例");
  });

  it("筛选条件变化时回到第 1 页再拉取", async () => {
    apiMocks.listTracksPage.mockResolvedValue({ items: [], total: 21 });
    apiMocks.getTrackOverview.mockResolvedValue(makeOverview([]));
    renderPage();
    await screen.findByText(t("trackerPage.empty.filtered"));

    fireEvent.click(within(screen.getAllByTitle("2")[0]).getByText("2"));
    await waitFor(() =>
      expect(apiMocks.listTracksPage).toHaveBeenLastCalledWith(
        { status: "", keyword: "", jobId: undefined, hideCollectedJobs: false },
        2,
        20,
        undefined,
        undefined,
      ),
    );

    // 勾选「隐藏投递台采集的岗位」属筛选条件变化：页码必须归位到第 1 页。
    fireEvent.click(
      screen.getByRole("checkbox", { name: t("trackerPage.filter.hideCollectedJobs") }),
    );

    await waitFor(() =>
      expect(apiMocks.listTracksPage).toHaveBeenLastCalledWith(
        { status: "", keyword: "", jobId: undefined, hideCollectedJobs: true },
        1,
        20,
        undefined,
        undefined,
      ),
    );
  });
});

/**
 * T9：指标带上的五项从 `:nth-child` 换成语义类名；概览到手后五项类名一个不少。
 */
describe("TrackerPage 指标带配色（T9）", () => {
  const STAT_KEYS = ["total", "active", "month", "offer", "closed"];

  it("5 项指标各带自己的语义类名", async () => {
    apiMocks.listTracksPage.mockResolvedValue(makePage([makeTrack()]));
    apiMocks.getTrackOverview.mockResolvedValue(makeOverview([makeTrack()]));
    renderPage();
    await screen.findByText(t("trackerPage.stat.total"));

    for (const key of STAT_KEYS) {
      expect(
        document.querySelector(`.tracker-metric--${key}`),
        `缺少 .tracker-metric--${key}`,
      ).not.toBeNull();
    }
  });
});
