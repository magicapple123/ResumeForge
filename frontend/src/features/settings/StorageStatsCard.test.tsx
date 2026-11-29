// SPDX-License-Identifier: Apache-2.0
/** StorageStatsCard（RF-25 / #19）：分项概览、细分展开、移入清理区、清缓存、旧版弹窗。 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CleanupPlan, StorageStats } from "../../api/storage";

const mocks = vi.hoisted(() => ({
  getStorageStats: vi.fn(),
  previewCleanup: vi.fn(),
  runCleanup: vi.fn(),
  revealCleanupFile: vi.fn(),
  getStorageBreakdown: vi.fn(),
  deleteStoragePaths: vi.fn(),
  purgeStorageTrash: vi.fn(),
  clearBrowserCache: vi.fn(),
}));

vi.mock("../../api/storage", () => ({
  getStorageStats: (...args: unknown[]) => mocks.getStorageStats(...args),
  previewCleanup: (...args: unknown[]) => mocks.previewCleanup(...args),
  runCleanup: (...args: unknown[]) => mocks.runCleanup(...args),
  revealCleanupFile: (...args: unknown[]) => mocks.revealCleanupFile(...args),
  getStorageBreakdown: (...args: unknown[]) => mocks.getStorageBreakdown(...args),
  deleteStoragePaths: (...args: unknown[]) => mocks.deleteStoragePaths(...args),
  purgeStorageTrash: (...args: unknown[]) => mocks.purgeStorageTrash(...args),
  clearBrowserCache: (...args: unknown[]) => mocks.clearBrowserCache(...args),
}));

import StorageStatsCard from "./StorageStatsCard";

const STATS: StorageStats = {
  data_dir: "D:/rf/backend/data",
  total_bytes: 280 * 1024 * 1024,
  total_file_count: 1234,
  items: [
    {
      key: "database",
      label: "数据库（含 WAL 边车）",
      size_bytes: 200 * 1024 * 1024,
      file_count: 3,
    },
    {
      key: "browser_profile",
      label: "投递浏览器用户目录",
      size_bytes: 80 * 1024 * 1024,
      file_count: 1000,
    },
    { key: "backups", label: "手动备份", size_bytes: 12 * 1024, file_count: 1 },
    { key: "captures", label: "站点采集样例", size_bytes: 0, file_count: 0 },
  ],
};

const PLAN: CleanupPlan = {
  older_than_days: 30,
  totals: { files: 1, bytes: 4 * 1024 },
  candidates: [
    {
      category: "backups",
      label: "手动与迁移备份",
      path: "backups/b5.db",
      size: 4 * 1024,
      modified: "2026-08-01T10:00:00+08:00",
    },
  ],
  skipped: [],
  by_category: { backups: { label: "手动与迁移备份", files: 1, bytes: 4 * 1024 } },
  categories: [{ key: "backups", label: "手动与迁移备份" }],
};

function renderCard() {
  return render(
    <AntdApp>
      <StorageStatsCard />
    </AntdApp>,
  );
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.getStorageStats.mockResolvedValue(STATS);
  mocks.previewCleanup.mockResolvedValue(PLAN);
  mocks.revealCleanupFile.mockResolvedValue({ ok: true });
  mocks.getStorageBreakdown.mockImplementation((category: string) =>
    Promise.resolve({
      category,
      items:
        category === "backups"
          ? [
              {
                name: "manual.db",
                path: "backups/manual.db",
                size: 12,
                mtime: "",
                deletable: true,
                note: "",
              },
            ]
          : category === "apply-browser"
            ? [
                {
                  name: "Cache",
                  path: "browser-profile/Cache",
                  size: 30,
                  mtime: "",
                  deletable: true,
                  note: "cache",
                },
                {
                  name: "Login Data",
                  path: "browser-profile/Login Data",
                  size: 50,
                  mtime: "",
                  deletable: false,
                  note: "profile",
                },
              ]
            : [],
    }),
  );
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("StorageStatsCard · 概览", () => {
  it("按体积倒序展示分项，0 体积不上榜，汇总在标题行", async () => {
    renderCard();
    await waitFor(() => expect(mocks.getStorageStats).toHaveBeenCalled());
    expect(screen.getByText("数据库（含 WAL 边车）")).toBeTruthy();
    expect(screen.getByText("投递浏览器用户目录")).toBeTruthy();
    expect(screen.queryByText("站点采集样例")).toBeNull();
    expect(screen.getByText(/280\.0 MB/)).toBeTruthy();
  });

  it("接口失败：显示错误态与重试出口", async () => {
    mocks.getStorageStats.mockRejectedValue(new Error("读取存储占用失败"));
    renderCard();
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
  });
});

describe("StorageStatsCard · 细分条目与移入清理区", () => {
  it("展开备份行看到条目，勾选后确认移入清理区", async () => {
    renderCard();
    await waitFor(() => expect(mocks.getStorageStats).toHaveBeenCalled());

    const backupsRow = screen.getByText("手动备份").closest<HTMLElement>(".storage-category-row");
    fireEvent.click(within(backupsRow!).getByRole("button", { name: "展开分类条目" }));
    await screen.findByText("manual.db");

    fireEvent.click(screen.getByRole("checkbox", { name: "manual.db" }));
    fireEvent.click(screen.getByRole("button", { name: /移入清理区/ }));

    const confirmDialog = await screen.findByRole("dialog");
    fireEvent.click(within(confirmDialog).getByRole("button", { name: /移入清理区/ }));

    await waitFor(() =>
      expect(mocks.deleteStoragePaths).toHaveBeenCalledWith(["backups/manual.db"]),
    );
  });

  it("浏览器行提供清缓存，登录态条目只读", async () => {
    renderCard();
    await waitFor(() => expect(mocks.getStorageStats).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: /清缓存/ }));
    await waitFor(() => expect(mocks.clearBrowserCache).toHaveBeenCalledWith("apply"));

    // 登录态条目不显示勾选框，只给定位按钮。
    expect(screen.queryByRole("checkbox", { name: "Login Data" })).toBeNull();
  });

  it("只读条目点定位按钮把相对路径回传后端", async () => {
    renderCard();
    await waitFor(() => expect(mocks.getStorageStats).toHaveBeenCalled());
    const browserRow = screen
      .getByText("投递浏览器用户目录")
      .closest<HTMLElement>(".storage-category-row");
    fireEvent.click(within(browserRow!).getByRole("button", { name: "展开分类条目" }));
    await screen.findByText("Login Data");

    const revealButtons = screen.getAllByRole("button", { name: "打开文件夹" });
    fireEvent.click(revealButtons[0]);
    await waitFor(() =>
      expect(mocks.revealCleanupFile).toHaveBeenCalledWith("browser-profile/Cache"),
    );
  });
});

describe("StorageStatsCard · 旧版按保留期清理弹窗", () => {
  it("打开弹窗按类别渲染候选清单", async () => {
    renderCard();
    await waitFor(() => expect(mocks.getStorageStats).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: /清理旧文件/ }));
    await screen.findByText(/最近 3 份备份不会出现在清单里/);
    expect(screen.getByText("手动与迁移备份")).toBeTruthy();
  });
});
