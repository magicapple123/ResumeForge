// SPDX-License-Identifier: Apache-2.0
/**
 * 求职进度页的深链参数：`?reminder=N`（整改 #13 接线、#18 改语义）。
 *
 * 旧行为：URL 带 reminder 就**打开整个提醒面板**，面板再拉列表并展开详情——
 * 用户从首页「近期提醒」点进来会同时看到面板 + 抽屉两层。
 * 现在的口径：页面级 `ReminderDeepLinkDetail` 用 `GET /api/reminders/{id}` 只取这一条、
 * 只开抽屉；**面板一个都不出现**，只有用户主动点「编辑 / 查看全部提醒」才打开。
 *
 * 钉这几件事：
 * 1. `?reminder=12` → 只开抽屉（标题是 12 号那条），**面板不出现**；
 * 2. 关掉抽屉 → URL 里的 `reminder` 被 replace 掉，面板仍不出现；
 * 3. `?reminder=9999`（已删）→ 说清原因、不开空抽屉、清参数；
 * 4. 非法值（`?reminder=abc`）当作没有深链：不弹提示、不开任何浮层；
 * 5. 归档的提醒也取得到（旧通知点进来还能看）；
 * 6. 「编辑」→ 面板打开且表单预填该条标题；「查看全部提醒」→ 面板打开。
 *
 * 断言里的界面文案一律走 `t()`；条目标题是本文件自造的 ASCII 测试数据
 * （cjkRatchet 对新增文件没有额度）。
 */
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../i18n";
import {
  cleanupTrackerPage,
  makePage,
  makeStats,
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

const reminderMocks = vi.hoisted(() => ({
  listReminders: vi.fn(),
  listUpcomingReminders: vi.fn(),
  getReminder: vi.fn(),
  createReminder: vi.fn(),
  updateReminder: vi.fn(),
  snoozeReminder: vi.fn(),
  deleteReminder: vi.fn(),
}));
vi.mock("../api/reminders", () => reminderMocks);

const settingsMocks = vi.hoisted(() => ({ getAgentTaskEvents: vi.fn() }));
vi.mock("../api/settings", () => settingsMocks);

/** 深链那条提醒的标题（测试数据，不是界面文案）。 */
const LINKED_TITLE = "Board interview with Acme";
const ARCHIVED_TITLE = "Old notice from last week";
const OTHER_TITLE = "Send the portfolio";
const JOB_LABEL = "市场运营专员 · 示例科技";

function makeReminder(id: number, title: string, status = "active") {
  return {
    id,
    title,
    remind_at: "2026-12-02T15:21:00",
    kind: "interview",
    status,
    track_id: null,
    job_id: null,
    resume_id: null,
    note: "",
    created_at: "2026-11-20T08:00:00",
    updated_at: "2026-11-20T08:00:00",
  };
}

/** 读当前 URL：`useLocation` 只有在 Router 内部才拿得到（由 harness 的 renderPage 包裹）。 */
function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

function currentUrl(): string {
  return screen.getByTestId("location").textContent ?? "";
}

/** 打开着的详情抽屉标题（没打开时返回 null，不给"空抽屉"用例蒙混过关的机会）。 */
function drawerTitle(): string | null {
  return document.querySelector(".ant-drawer-title")?.textContent ?? null;
}

/** 打开着的提醒面板（Modal）。深链不应让它出现。 */
function panelOpen(): boolean {
  return document.querySelector(".ant-modal") !== null;
}

/** 点某个动作按钮（antd 图标会进可访问名，用文本节点找更稳）。 */
function clickAction(label: string): void {
  const node = screen.getByText(label);
  const button = node.closest("button");
  expect(button).not.toBeNull();
  fireEvent.click(button as HTMLElement);
}

beforeEach(() => {
  resetTrackerApiMocks(apiMocks, jobApiMocks);
  for (const mock of Object.values(reminderMocks)) mock.mockReset();
  reminderMocks.listReminders.mockResolvedValue([
    makeReminder(12, LINKED_TITLE),
    makeReminder(13, OTHER_TITLE),
  ]);
  reminderMocks.getReminder.mockImplementation((id: number) => {
    if (id === 12) return Promise.resolve(makeReminder(12, LINKED_TITLE));
    if (id === 13) return Promise.resolve(makeReminder(13, ARCHIVED_TITLE, "archived"));
    return Promise.reject(new Error("404"));
  });
  reminderMocks.updateReminder.mockImplementation(() =>
    Promise.resolve(makeReminder(12, LINKED_TITLE, "archived")),
  );
  settingsMocks.getAgentTaskEvents.mockReset().mockResolvedValue({ enabled: false });
});

afterEach(() => {
  // 本文件多条用例都开过 Modal / Drawer 浮层：统一清干净再交给下一条。
  cleanupTrackerPage();
  cleanup();
  document.body.innerHTML = "";
});

describe("TrackerPage 的 ?reminder= 深链", () => {
  it("只展开该条提醒的详情抽屉，不打开提醒面板（#18）", async () => {
    renderPage(["/tracker?reminder=12"], <LocationProbe />);

    await waitFor(() => expect(drawerTitle()).toBe(LINKED_TITLE));
    expect(reminderMocks.getReminder).toHaveBeenCalledWith(12);
    // 核心断言：不再"为了取数把整个面板弹出来"。
    expect(panelOpen()).toBe(false);
    expect(drawerTitle()).not.toBe(OTHER_TITLE);
    expect(currentUrl()).toBe("/tracker?reminder=12");
  });

  it("归档的提醒也能打开（旧通知点进来还能看）", async () => {
    renderPage(["/tracker?reminder=13"], <LocationProbe />);

    await waitFor(() => expect(drawerTitle()).toBe(ARCHIVED_TITLE));
    expect(reminderMocks.listReminders).not.toHaveBeenCalled();
    expect(panelOpen()).toBe(false);
  });

  it("关掉抽屉后 URL 里的 reminder 被清掉，面板仍不出现", async () => {
    renderPage(["/tracker?reminder=12"], <LocationProbe />);
    await waitFor(() => expect(drawerTitle()).toBe(LINKED_TITLE));

    const closeButton = document.querySelector<HTMLElement>(".ant-drawer-close");
    expect(closeButton).not.toBeNull();
    fireEvent.click(closeButton as HTMLElement);

    await waitFor(() => expect(drawerTitle()).toBeNull());
    // replace 而不是 push：返回键要回到"来这页之前"，不是回到带参数的自己。
    await waitFor(() => expect(currentUrl()).toBe("/tracker"));
    expect(panelOpen()).toBe(false);
  });

  it("id 不存在：说清原因、不开空抽屉，并清掉参数", async () => {
    renderPage(["/tracker?reminder=9999"], <LocationProbe />);

    expect(await screen.findByText(t("trackerPage.reminder.notFound"))).toBeInTheDocument();
    expect(drawerTitle()).toBeNull();
    expect(panelOpen()).toBe(false);
    await waitFor(() => expect(currentUrl()).toBe("/tracker"));
  });

  it("非法值当作没有深链：不弹提示、不开任何浮层、URL 原样保留", async () => {
    renderPage(["/tracker?reminder=abc"], <LocationProbe />);

    // 等首屏取数完成（概览/日程接口被调用）之后再看有没有多余的浮层/提示。
    await waitFor(() => expect(apiMocks.getTrackOverview).toHaveBeenCalled());
    expect(drawerTitle()).toBeNull();
    expect(panelOpen()).toBe(false);
    expect(screen.queryByText(t("trackerPage.reminder.notFound"))).toBeNull();
    expect(reminderMocks.getReminder).not.toHaveBeenCalled();
    expect(currentUrl()).toBe("/tracker?reminder=abc");
  });
});

describe("深链详情的两个主动出口（#18）", () => {
  it("点「编辑」：参数清掉、面板打开，且表单预填该条标题", async () => {
    renderPage(["/tracker?reminder=12"], <LocationProbe />);
    await waitFor(() => expect(drawerTitle()).toBe(LINKED_TITLE));

    clickAction(t("reminder.action.edit"));

    await waitFor(() => expect(panelOpen()).toBe(true));
    // 面板内的编辑表单直接带出这条的标题（不是空表单）。
    expect(await screen.findByDisplayValue(LINKED_TITLE)).toBeInTheDocument();
    await waitFor(() => expect(currentUrl()).toBe("/tracker"));
  });

  it("点「查看全部提醒」：只打开面板，不再带深链参数", async () => {
    renderPage(["/tracker?reminder=12"], <LocationProbe />);
    await waitFor(() => expect(drawerTitle()).toBe(LINKED_TITLE));

    clickAction(t("reminder.action.viewAll"));

    await waitFor(() => expect(panelOpen()).toBe(true));
    await waitFor(() => expect(currentUrl()).toBe("/tracker"));
  });
});

/**
 * 三个深链参数共用同一份解析与清理（`features/tracker/useTrackerDeepLink`）：
 * 清理时只删自己那个键，别人的（`job_id` / `track` / `status` / `keyword`）原样保留。
 */
describe("深链参数之间互不覆盖", () => {
  it("关掉提醒抽屉时保留 job_id 与 status 筛选", async () => {
    apiMocks.listTracksPage.mockResolvedValue(makePage([makeTrack({ job_id: 7 })]));
    apiMocks.listTrackStats.mockResolvedValue(makeStats([makeTrack({ job_id: 7 })]));
    jobApiMocks.getJob.mockResolvedValue({ id: 7, title: "Backend intern", company: "Acme" });

    renderPage(["/tracker?job_id=7&status=applied&reminder=12"], <LocationProbe />);
    await waitFor(() => expect(drawerTitle()).toBe(LINKED_TITLE));

    fireEvent.click(document.querySelector(".ant-drawer-close") as HTMLElement);

    await waitFor(() => expect(drawerTitle()).toBeNull());
    await waitFor(() => {
      const url = currentUrl();
      expect(url).not.toContain("reminder=");
      expect(url).toContain("job_id=7");
      expect(url).toContain("status=applied");
    });
  });
});

/**
 * Q-24：首页「近期提醒 → 查看全部」用 `?reminders=1` 进页，直接打开全部提醒面板；
 * 关掉面板要把参数清掉，否则刷新/返回又会自动弹。
 */
describe("?reminders=1 打开全部提醒面板（Q-24）", () => {
  it("进页即打开面板，且不是单条详情抽屉", async () => {
    renderPage(["/tracker?reminders=1"], <LocationProbe />);

    await waitFor(() => expect(panelOpen()).toBe(true));
    // 面板 ≠ 抽屉：这条参数不展开任何单条详情。
    expect(drawerTitle()).toBeNull();
    expect(currentUrl()).toBe("/tracker?reminders=1");
  });

  it("关掉面板后 URL 里的 reminders 消失，刷新不再自动弹", async () => {
    renderPage(["/tracker?reminders=1"], <LocationProbe />);
    await waitFor(() => expect(panelOpen()).toBe(true));

    const closeButton = document.querySelector<HTMLElement>(".ant-modal-close");
    expect(closeButton).not.toBeNull();
    fireEvent.click(closeButton as HTMLElement);

    await waitFor(() => expect(currentUrl()).toBe("/tracker"));
  });

  it("?reminders=0 / 缺省 都不打开面板（开关而不是 id）", async () => {
    renderPage(["/tracker?reminders=0"], <LocationProbe />);
    await waitFor(() => expect(apiMocks.getTrackOverview).toHaveBeenCalled());
    expect(panelOpen()).toBe(false);
  });
});

/**
 * ?job_id= 岗位深链（RF-11）：从原 TrackerPage.import-modal.test.tsx 迁入。
 * ISSUE-002 下线通知导入链路后，导入预览用例随文件删除，这 4 条深链行为仍需保留覆盖。
 */
describe("TrackerPage ?job_id= 深链（RF-11）", () => {
  it("带 job_id 进入：按其过滤并显示带岗位名的筛选标签", async () => {
    jobApiMocks.getJob.mockResolvedValue({ id: 7, title: "市场运营专员", company: "示例科技" });
    renderPage(["/tracker?job_id=7"]);

    await waitFor(() =>
      expect(apiMocks.listTracksPage).toHaveBeenCalledWith(
        expect.objectContaining({ jobId: 7 }),
        1,
        20,
        undefined,
        undefined,
      ),
    );
    const expectedTag = t("trackerPage.linkedJob.prefix", { label: JOB_LABEL });
    await waitFor(() =>
      expect(document.querySelector(".tracker-job-filter-tag")?.textContent).toContain(expectedTag),
    );
  });

  it("清除按钮：移除 job_id 参数并重拉（不再带过滤）", async () => {
    jobApiMocks.getJob.mockResolvedValue({ id: 7, title: "市场运营专员", company: "示例科技" });
    renderPage(["/tracker?job_id=7"]);
    await waitFor(() => expect(document.querySelector(".tracker-job-filter-tag")).not.toBeNull());

    fireEvent.click(screen.getByRole("button", { name: t("trackerPage.action.clearJobFilter") }));

    await waitFor(() =>
      expect(apiMocks.listTracksPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ jobId: undefined }),
        1,
        20,
        undefined,
        undefined,
      ),
    );
    expect(document.querySelector(".tracker-job-filter-tag")).toBeNull();
  });

  it("岗位已删除：标签仍显示但写明实话，仍可清除", async () => {
    jobApiMocks.getJob.mockRejectedValue(new Error("404"));
    renderPage(["/tracker?job_id=7"]);

    await waitFor(() =>
      expect(document.querySelector(".tracker-job-filter-tag")?.textContent).toContain(
        t("trackerPage.linkedJob.deleted"),
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: t("trackerPage.action.clearJobFilter") }));
    await waitFor(() => expect(document.querySelector(".tracker-job-filter-tag")).toBeNull());
  });

  it("非法 job_id（非数字/≤0）一律忽略：不过滤、不出标签", async () => {
    renderPage(["/tracker?job_id=abc"]);
    await waitFor(() =>
      expect(apiMocks.listTracksPage).toHaveBeenCalledWith(
        expect.objectContaining({ jobId: undefined }),
        1,
        20,
        undefined,
        undefined,
      ),
    );
    expect(document.querySelector(".tracker-job-filter-tag")).toBeNull();

    cleanup();
    renderPage(["/tracker?job_id=-3"]);
    await waitFor(() =>
      expect(apiMocks.listTracksPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ jobId: undefined }),
        1,
        20,
        undefined,
        undefined,
      ),
    );
    expect(document.querySelector(".tracker-job-filter-tag")).toBeNull();
  });
});
