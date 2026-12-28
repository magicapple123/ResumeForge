// SPDX-License-Identifier: Apache-2.0
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { App as AntdApp } from "antd";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import I18nProvider from "../../../i18n/I18nProvider";
import type { SaveStatus } from "../../core/model";
import type { BrowserPlatform } from "../../platform/contracts";
import { BrowserPlatformProvider } from "../../platform/context";
import HomePage from "./HomePage";
import { loadBrowserHomeSnapshot, searchBrowserHome, type BrowserHomeSnapshot } from "./homeData";

vi.mock("./homeData", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./homeData")>();
  return {
    ...actual,
    loadBrowserHomeSnapshot: vi.fn(),
    searchBrowserHome: vi.fn(),
  };
});

const loadMock = vi.mocked(loadBrowserHomeSnapshot);
const searchMock = vi.mocked(searchBrowserHome);

function snapshot(overrides: Partial<BrowserHomeSnapshot> = {}): BrowserHomeSnapshot {
  return {
    stats: { job_count: 0, open_job_count: 0, resume_count: 0 },
    latest: { latest_jobs: [], latest_resumes: [], latest_applications: [] },
    reminders: [],
    reminderRows: [],
    profileReady: false,
    trackCount: 0,
    overdueReminderCount: 0,
    ...overrides,
  };
}

let saveListeners: ((status: SaveStatus) => void)[] = [];

const platform = {
  db: {
    subscribeSave: (listener: (status: SaveStatus) => void) => {
      saveListeners.push(listener);
      return () => {
        saveListeners = saveListeners.filter((item) => item !== listener);
      };
    },
  },
  autoBackup: {
    getStatus: vi.fn().mockResolvedValue({ hasPendingChanges: false }),
    subscribe: () => () => undefined,
  },
  storage: {
    getStatus: vi.fn().mockResolvedValue({
      permission: "granted",
      usageBytes: 1024,
      quotaBytes: 10 * 1024 * 1024,
      persistenceSupported: true,
    }),
  },
  version: {
    getInfo: vi.fn().mockResolvedValue({
      browserVersion: "2.6.6-browser.test",
      commit: "abc1234",
      latestDesktopRelease: "v2.6.6",
    }),
    desktopReleasesUrl: "https://example.test/releases",
  },
  backup: { exportAll: vi.fn() },
} as unknown as BrowserPlatform;

function renderHome() {
  return render(
    <I18nProvider>
      <AntdApp>
        <BrowserPlatformProvider platform={platform}>
          <MemoryRouter initialEntries={["/"]}>
            <HomePage />
          </MemoryRouter>
        </BrowserPlatformProvider>
      </AntdApp>
    </I18nProvider>,
  );
}

beforeEach(() => {
  saveListeners = [];
  loadMock.mockReset();
  searchMock.mockReset();
  searchMock.mockResolvedValue({ jobs: [], resumes: [], more: [] });
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("browser HomePage states", () => {
  it("shows loading placeholders while the local snapshot is pending, then the empty state", async () => {
    let resolveSnapshot!: (value: BrowserHomeSnapshot) => void;
    loadMock.mockImplementation(
      () =>
        new Promise<BrowserHomeSnapshot>((resolve) => {
          resolveSnapshot = resolve;
        }),
    );
    renderHome();
    await waitFor(() =>
      expect(document.querySelectorAll(".ant-skeleton").length).toBeGreaterThan(0),
    );
    expect(screen.getByTestId("home-stat-jobs")).toBeInTheDocument();

    await act(async () => {
      resolveSnapshot(snapshot());
    });
    await waitFor(() => expect(screen.getByTestId("first-delivery-panel")).toBeInTheDocument());
    expect(screen.getByTestId("home-todos")).toHaveTextContent("补全姓名与联系方式");
    expect(screen.getByTestId("home-backup-state")).toHaveTextContent("尚未在外部文件中保存备份");
  });

  it("renders data counts, reminders and local search results from the snapshot", async () => {
    loadMock.mockResolvedValueOnce(
      snapshot({
        stats: { job_count: 4, open_job_count: 3, resume_count: 2 },
        latest: {
          latest_jobs: [
            {
              id: 3,
              title: "内容运营专员",
              company: "青禾示例数据",
              created_at: "2026-12-28 13:17:12",
            },
          ],
          latest_resumes: [{ id: 2, title: "通用版-产品运营", created_at: "2026-12-28 13:17:12" }],
          latest_applications: [
            {
              id: 2,
              job_title: "用户增长运营（校招）",
              company: "云杉示例网络",
              status: "applied",
              updated_at: "2026-12-28 13:17:12",
            },
          ],
        },
      }),
    );
    renderHome();

    await waitFor(() => expect(screen.getByTestId("home-stat-jobs")).toHaveTextContent("4"));
    expect(screen.getByTestId("home-stat-open-jobs")).toHaveTextContent("3");
    expect(screen.getByTestId("home-stat-resumes")).toHaveTextContent("2");
    expect(screen.queryByTestId("first-delivery-panel")).toBeNull();
    expect(screen.getByRole("link", { name: /内容运营专员/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /通用版-产品运营/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /用户增长运营（校招）/ })).toHaveAttribute(
      "href",
      "/tracker?track=2",
    );
  });

  it("refreshes the counts after a save event (saving → saved)", async () => {
    loadMock
      .mockResolvedValueOnce(snapshot())
      .mockResolvedValueOnce(
        snapshot({ stats: { job_count: 1, open_job_count: 1, resume_count: 0 } }),
      );
    renderHome();
    await waitFor(() => expect(screen.getByTestId("home-stat-jobs")).toHaveTextContent("0"));

    await act(async () => {
      for (const listener of saveListeners) listener({ status: "saved" });
    });
    await waitFor(() => expect(screen.getByTestId("home-stat-jobs")).toHaveTextContent("1"));
    expect(loadMock).toHaveBeenCalledTimes(2);
  });
});
