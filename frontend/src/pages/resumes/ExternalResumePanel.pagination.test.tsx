// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历列表的分页（#36 / 与内部简历列表对齐）：分页器**常驻**、每页条数可选，
 * 页码与条数都写回 URL。
 *
 * 单开一个文件而不是塞进 `ExternalResumePanel.test.tsx`：那个文件已经 498 行，
 * 测试文件同样受 500 行预算约束（`backend/tests/test_file_size_budget.py`）。
 *
 * 三条钉子：9 条也有分页器且显示「共 9 份」；切条数只请求一次且**回第 1 页**；翻页把
 * `?page=2` 写进 URL 并按下发。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import ExternalResumePanel from "./ExternalResumePanel";

const navigateMock = vi.hoisted(() => vi.fn());
const apiMocks = vi.hoisted(() => ({
  listExternalResumes: vi.fn(),
  uploadExternalResume: vi.fn(),
  deleteExternalResume: vi.fn(),
  getExternalResume: vi.fn(),
  getExternalResumeAnalysis: vi.fn(),
  setExternalResumeFavorite: vi.fn(),
  externalResumeFileUrl: (id: number) => `/api/external-resumes/${id}/file`,
}));
const trashMocks = vi.hoisted(() => ({ restoreTrashItem: vi.fn(), restoreTrashItems: vi.fn() }));
const jobMocks = vi.hoisted(() => ({ listJobs: vi.fn(), getJob: vi.fn() }));

vi.mock("../../api/externalResumes", () => apiMocks);
vi.mock("../../api/trash", () => trashMocks);
vi.mock("../../api/jobs", () => jobMocks);
vi.mock("react-router-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router-dom")>();
  return { ...actual, useNavigate: () => navigateMock };
});

function externalResume(id: number, name: string) {
  return {
    id,
    file_id: id + 10,
    name,
    mime: "text/plain",
    text_chars: 120,
    has_text: true,
    job_id: null,
    job_title: "",
    created_at: "2026-11-10T10:00:00",
    updated_at: "2026-11-10T10:00:00",
    warnings: [],
  };
}

const items = (count: number) =>
  Array.from({ length: count }, (_, index) => externalResume(index + 1, `r-${index + 1}.txt`));

/** 把当前 `location.search` 打出来：分页必须**写回 URL**（刷新/分享才保持）。 */
function LocationProbe() {
  return <div data-testid="location">{useLocation().search}</div>;
}

/**
 * 条数种子的读法与真实应用一致：`useExternalResumes` 挂载时读 `window.location.search`，
 * 而 `MemoryRouter` 只维护自己的位置对象——所以这里两处都摆上（刷新场景真正会同时发生）。
 */
function renderWithProbe(entries: string) {
  const query = entries.includes("?") ? entries.slice(entries.indexOf("?")) : "";
  window.history.replaceState({}, "", `/${query}`);
  return render(
    <MemoryRouter initialEntries={[entries]}>
      <AntdApp>
        <ExternalResumePanel />
        <LocationProbe />
      </AntdApp>
    </MemoryRouter>,
  );
}

const pagination = () =>
  document.querySelector(".external-resume-pagination") as HTMLElement | null;

beforeEach(() => {
  navigateMock.mockReset();
  apiMocks.listExternalResumes
    .mockReset()
    .mockResolvedValue({ items: [], total: 0, page: 1, page_size: 20 });
  apiMocks.deleteExternalResume.mockReset().mockResolvedValue(undefined);
  apiMocks.uploadExternalResume.mockReset();
  apiMocks.setExternalResumeFavorite.mockReset();
  jobMocks.listJobs.mockReset().mockResolvedValue({ items: [], total: 0 });
  jobMocks.getJob.mockReset().mockResolvedValue(null);
  trashMocks.restoreTrashItem.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  window.history.replaceState({}, "", "/");
});

describe("外部简历每页条数偏好（Q1）", () => {
  afterEach(() => {
    window.localStorage.clear();
  });

  it("没有 URL 时用本地存储的条数（10）", async () => {
    window.localStorage.setItem("resumeforge.pageSize.externalResumes", "10");
    apiMocks.listExternalResumes.mockResolvedValue({
      items: items(10),
      total: 30,
      page: 1,
      page_size: 10,
    });

    renderWithProbe("/");

    await waitFor(() =>
      expect(apiMocks.listExternalResumes).toHaveBeenCalledWith(
        expect.objectContaining({ page: 1, page_size: 10 }),
      ),
    );
    expect(await screen.findByText("r-10.txt")).toBeInTheDocument();
  });

  it("URL 的 page_size 优先于存储值", async () => {
    window.localStorage.setItem("resumeforge.pageSize.externalResumes", "10");
    apiMocks.listExternalResumes.mockResolvedValue({
      items: items(10),
      total: 60,
      page: 1,
      page_size: 50,
    });

    renderWithProbe("/?page_size=50");

    await waitFor(() =>
      expect(apiMocks.listExternalResumes).toHaveBeenCalledWith(
        expect.objectContaining({ page: 1, page_size: 50 }),
      ),
    );
  });

  it("用户切换条数后写入本地偏好", async () => {
    apiMocks.listExternalResumes.mockResolvedValue({
      items: items(9),
      total: 9,
      page: 1,
      page_size: 20,
    });
    renderWithProbe("/");
    await screen.findByText("r-1.txt");

    const bar = pagination();
    fireEvent.mouseDown(bar!.querySelector(".ant-pagination-options .ant-select") as Element);
    fireEvent.click(await screen.findByRole("option", { name: /^10\b/ }));

    await waitFor(() =>
      expect(window.localStorage.getItem("resumeforge.pageSize.externalResumes")).toBe("10"),
    );
  });
});

describe("ExternalResumePanel · 分页写回 URL（#36）", () => {
  it("9 条也有分页器并显示「共 9 份」；切 10 条只请求一次、回第 1 页、URL 带 page_size", async () => {
    apiMocks.listExternalResumes.mockResolvedValue({
      items: items(9),
      total: 9,
      page: 1,
      page_size: 20,
    });
    renderWithProbe("/");

    await screen.findByText("r-1.txt");
    const bar = pagination();
    expect(bar).not.toBeNull();
    expect(
      within(bar as HTMLElement).getByText(t("resumesPage.external.total", { count: 9 })),
    ).toBeInTheDocument();

    const before = apiMocks.listExternalResumes.mock.calls.length;
    fireEvent.mouseDown(bar!.querySelector(".ant-pagination-options .ant-select") as Element);
    fireEvent.click(await screen.findByRole("option", { name: /^10\b/ }));

    await waitFor(() =>
      expect(apiMocks.listExternalResumes).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 1, page_size: 10 }),
      ),
    );
    // 一次点击只多一次取数（切条数若走翻页分支会先发一次"旧条数 + 新页码"）。
    expect(apiMocks.listExternalResumes.mock.calls.length).toBe(before + 1);
    expect(screen.getByTestId("location").textContent).toContain("page_size=10");
  });

  it("刷新在 ?page_size=10 上仍按 10 条取", async () => {
    apiMocks.listExternalResumes.mockResolvedValue({
      items: items(2),
      total: 2,
      page: 1,
      page_size: 10,
    });
    renderWithProbe("/?page_size=10");

    await waitFor(() =>
      expect(apiMocks.listExternalResumes).toHaveBeenCalledWith(
        expect.objectContaining({ page_size: 10 }),
      ),
    );
  });

  it("翻页写 ?page=2 并按下发", async () => {
    apiMocks.listExternalResumes.mockResolvedValue({
      items: items(10),
      total: 45,
      page: 1,
      page_size: 10,
    });
    renderWithProbe("/?page_size=10");

    await screen.findByText("r-1.txt");
    fireEvent.click(within(screen.getByTitle("2")).getByText("2"));

    await waitFor(() =>
      expect(apiMocks.listExternalResumes).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 2, page_size: 10 }),
      ),
    );
    expect(screen.getByTestId("location").textContent).toContain("page=2");
  });
});
