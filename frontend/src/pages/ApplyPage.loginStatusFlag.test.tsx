// SPDX-License-Identifier: Apache-2.0
/**
 * 投递台「登录状态」实验性开关（默认关闭）在页面上的显隐与 Beta 徽标。
 */
import { App as AntdApp } from "antd";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CollectConfigOut } from "../types";
import { t } from "../i18n";
import {
  resetExperimentalFeaturesForTests,
  setExperimentalFeature,
} from "../features/experimental/experimentalFeatures";
import ApplyPage from "./ApplyPage";

const apiMocks = vi.hoisted(() => ({
  getBrowserStatus: vi.fn(),
  startBrowser: vi.fn(),
  stopBrowser: vi.fn(),
  listQueue: vi.fn(),
  createApplyTask: vi.fn(),
  reorderQueue: vi.fn(),
  removeQueueItem: vi.fn(),
  updateQueueItem: vi.fn(),
  previewGreeting: vi.fn(),
  getCurrentTask: vi.fn(),
  getTaskDetail: vi.fn(),
  getCollectTaskDetail: vi.fn(),
  pauseTask: vi.fn(),
  resumeTask: vi.fn(),
  stopTask: vi.fn(),
  listRecords: vi.fn(),
  getApplyRecord: vi.fn(),
  retryRecord: vi.fn(),
  getApplyConfig: vi.fn(),
  updateApplyConfig: vi.fn(),
  getCollectConfig: vi.fn(),
  updateCollectConfig: vi.fn(),
  createCollectTask: vi.fn(),
  listSites: vi.fn(),
  getSiteHealth: vi.fn(),
  getCollectFilterOptions: vi.fn(),
}));

vi.mock("../api/apply", () => ({
  ...apiMocks,
  QueueConflictError: class QueueConflictError extends Error {},
}));

vi.mock("../features/apply/LoginStatusDrawer", () => ({
  default: ({ open, onClose }: { open: boolean; onClose: () => void }) =>
    open ? (
      <div data-testid="login-status-drawer-stub">
        <button type="button" onClick={onClose}>
          close
        </button>
      </div>
    ) : null,
}));

const COLLECT_CONFIG: CollectConfigOut = {
  keywords: [],
  city: "",
  salary_min: null,
  experience: "",
  education: "",
  job_type: "",
  filters: {},
  per_task_limit: 20,
  interval_seconds: 6,
  interval_jitter_seconds: 3,
  defaults: {
    keywords: [],
    city: "",
    salary_min: null,
    experience: "",
    education: "",
    filters: {},
    job_type: "",
    per_task_limit: 20,
    interval_seconds: 6,
    interval_jitter_seconds: 3,
  },
};

function renderPage() {
  return render(
    <MemoryRouter>
      <AntdApp>
        <ApplyPage />
      </AntdApp>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  resetExperimentalFeaturesForTests();
  apiMocks.getBrowserStatus.mockResolvedValue({
    state: "stopped",
    port: 9333,
    profile_dir: "",
    browser_path: "",
    browser_name: "",
    logged_in_hint: "",
  });
  apiMocks.listQueue.mockResolvedValue({ items: [], total: 0, truncated: false });
  apiMocks.getCurrentTask.mockResolvedValue(null);
  apiMocks.listRecords.mockResolvedValue({ items: [], total: 0 });
  apiMocks.getApplyConfig.mockResolvedValue({});
  apiMocks.getCollectConfig.mockResolvedValue(COLLECT_CONFIG);
  apiMocks.listSites.mockResolvedValue({ current: "boss", sites: [] });
  apiMocks.getSiteHealth.mockResolvedValue({ sites: [] });
  apiMocks.getCollectFilterOptions.mockResolvedValue({ groups: [] });
});

afterEach(() => {
  cleanup();
  resetExperimentalFeaturesForTests();
});

describe("投递台「登录状态」实验性开关", () => {
  it("默认关闭时不显示登录状态按钮，开关打开后出现并带 Beta、可打开抽屉", () => {
    renderPage();
    const namePattern = new RegExp(t("applyUi.loginStatus.button"));
    expect(screen.queryByRole("button", { name: namePattern })).toBeNull();
    expect(screen.queryByTestId("login-status-drawer-stub")).toBeNull();

    act(() => {
      setExperimentalFeature("applyLoginStatus", true);
    });
    const button = screen.getByRole("button", { name: namePattern });
    expect(button.textContent).toContain(t("externalEdit.beta.tag"));

    fireEvent.click(button);
    expect(screen.getByTestId("login-status-drawer-stub")).toBeInTheDocument();

    // 抽屉打开状态下关掉实验开关：按钮与抽屉一起消失。
    act(() => {
      setExperimentalFeature("applyLoginStatus", false);
    });
    expect(screen.queryByRole("button", { name: namePattern })).toBeNull();
    expect(screen.queryByTestId("login-status-drawer-stub")).toBeNull();
  });
});
