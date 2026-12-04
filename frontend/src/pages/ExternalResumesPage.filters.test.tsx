// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历页的筛选行为：URL 深链可还原、改关键词不丢岗位筛选、零结果给明确出路、
 * 超过一页要说明「只显示最近一百条」、上传后清筛选并解释列表为什么变了。
 *
 * 这些状态手工点一遍都「看起来正常」——只有刷新、分享链接、上传之后才会暴露。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { t } from "../i18n";
import ExternalResumesPage from "./ExternalResumesPage";

const api = vi.hoisted(() => ({
  listExternalResumes: vi.fn(),
  uploadExternalResume: vi.fn(),
  deleteExternalResume: vi.fn(),
  getExternalResume: vi.fn(),
  getExternalResumeAnalysis: vi.fn(),
  externalResumeFileUrl: (id: number) => `/api/external-resumes/${id}/file`,
}));
const jobs = vi.hoisted(() => ({ listJobs: vi.fn(), getJob: vi.fn() }));
vi.mock("../api/externalResumes", () => api);
vi.mock("../api/jobs", () => jobs);
const JOB = { id: 3, title: "Agent manager", company: "Acme" };
const ITEM = {
  id: 1,
  file_id: 1,
  name: "resume.txt",
  mime: "text/plain",
  text_chars: 100,
  has_text: true,
  job_id: 3,
  job_title: JOB.title,
  warnings: [],
  created_at: "2026-11-13T00:00:00",
  updated_at: "2026-11-13T00:00:00",
};
function Location() {
  return <output data-testid="search">{useLocation().search}</output>;
}
function renderPage(search = "") {
  return render(
    <MemoryRouter initialEntries={[`/resumes/external${search}`]}>
      <AntdApp>
        <ExternalResumesPage />
        <Location />
      </AntdApp>
    </MemoryRouter>,
  );
}
beforeEach(() => {
  api.listExternalResumes.mockReset().mockResolvedValue({ items: [ITEM], total: 1 });
  api.uploadExternalResume.mockReset().mockResolvedValue({ ...ITEM, id: 2, name: "uploaded.txt" });
  jobs.listJobs.mockReset().mockResolvedValue({ items: [JOB], total: 1 });
  jobs.getJob.mockReset().mockResolvedValue(JOB);
});
afterEach(cleanup);

it("restores keyword/job deep links and filters on the server", async () => {
  renderPage("?keyword=Acme&job_id=3");
  expect(screen.getByPlaceholderText(t("resumesPage.external.searchPlaceholder"))).toHaveValue(
    "Acme",
  );
  await screen.findByText(ITEM.name);
  // 列表改成服务端分页 + 排序之后，调用参数多了 page / page_size / sort / order
  // （`PAGE_SIZE = 20`，默认按 `created_at` 倒序）。这些默认值本身就是契约的一部分：
  // 它们决定了"打开页面看到的是最新 20 份"，不是全部。
  expect(api.listExternalResumes).toHaveBeenCalledWith({
    keyword: "Acme",
    job_id: 3,
    page: 1,
    page_size: 20,
    sort: "created_at",
    order: "desc",
    // 组级分页（#2）：请求固定带 `group=job`，响应里才有 units。
    group: "job",
  });
  // 已选岗位时无障碍名是「按岗位筛选：<完整岗位名>」（下拉文本会省略，读屏只能从这里拿全名）。
  // 选项的 label 是「岗位 · 公司」，所以按前缀 + 包含岗位名来匹配，不依赖公司名的拼接格式。
  const selectedNamePrefix = t("resumesPage.jobFilter.selectedAria", { job: "" }).trim();
  expect(
    screen
      .getByRole("combobox", {
        name: (accessibleName) =>
          accessibleName.startsWith(selectedNamePrefix) && accessibleName.includes(JOB.title),
      })
      .closest(".ant-select"),
  ).toHaveTextContent(JOB.title);
  expect(
    screen.getByText(t("resumesPage.external.filteredTotal", { count: 1 })),
  ).toBeInTheDocument();
});

it("changing the keyword refetches while preserving the job and unrelated URL values", async () => {
  renderPage("?job_id=3&keep=yes");
  await screen.findByText(ITEM.name);
  fireEvent.change(screen.getByPlaceholderText(t("resumesPage.external.searchPlaceholder")), {
    target: { value: "Agent" },
  });
  await waitFor(() =>
    expect(api.listExternalResumes).toHaveBeenLastCalledWith({
      keyword: "Agent",
      job_id: 3,
      page: 1,
      page_size: 20,
      sort: "created_at",
      order: "desc",
      group: "job",
    }),
  );
  expect(screen.getByTestId("search")).toHaveTextContent("keyword=Agent");
  expect(screen.getByTestId("search")).toHaveTextContent("keep=yes");
});

it("filtered zero results show a clear action instead of upload guidance", async () => {
  api.listExternalResumes.mockResolvedValue({ items: [], total: 0 });
  renderPage("?keyword=missing&job_id=3&keep=yes");
  await screen.findByText(t("resumesPage.external.noMatches"));
  expect(screen.queryByText(t("resumesPage.external.emptyHint"))).not.toBeInTheDocument();
  fireEvent.click(
    screen.getAllByRole("button", { name: t("resumesPage.external.clearFilters") })[0],
  );
  await screen.findByText(t("resumesPage.external.empty"));
  expect(screen.getByTestId("search")).toHaveTextContent("?keep=yes");
  expect(api.listExternalResumes).toHaveBeenLastCalledWith({
    keyword: undefined,
    job_id: undefined,
    page: 1,
    page_size: 20,
    sort: "created_at",
    order: "desc",
    // 组级分页（#2）：请求固定带 `group=job`，响应里才有 units。
    group: "job",
  });
});

it("shows the server total and renders pagination for the rest", async () => {
  // 服务端分页之后，"只显示最近 100 份"那句提示已经没有意义了：每页 20 条，其余在翻页里。
  // 这一条改成钉住新契约——总数来自服务端（不是当页条数），分页器常驻并自己写明「共 N 份」。
  api.listExternalResumes.mockResolvedValue({
    items: Array.from({ length: 20 }, (_, index) => ({
      ...ITEM,
      id: index + 1,
      name: `resume-${index}.txt`,
    })),
    total: 101,
  });
  renderPage();
  expect(
    await screen.findByText(t("resumesPage.external.total", { count: 101 })),
  ).toBeInTheDocument();
  // 101 条 / 每页 20 → 6 页；控件存在即说明用户能翻到其余 81 条。
  const pagination = document.querySelector(".external-resume-pagination");
  expect(pagination).not.toBeNull();
  // 没有筛选时总数只写在这一处（筛选条不再重复一遍同样的数字）。
  expect(
    within(pagination as HTMLElement).getByText(t("resumesPage.external.total", { count: 101 })),
  ).toBeInTheDocument();
});

it("clears filters after upload and tells the user why the list changed", async () => {
  renderPage("?keyword=Acme&job_id=3");
  await screen.findByText(ITEM.name);
  fireEvent.click(
    screen.getByRole("button", { name: new RegExp(t("resumesPage.external.upload")) }),
  );
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, "files", {
    value: [new File(["body"], "uploaded.txt", { type: "text/plain" })],
    configurable: true,
  });
  fireEvent.change(input);
  await screen.findByText("uploaded.txt");
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: t("resumesPage.external.upload"),
    }),
  );
  await waitFor(() => expect(api.uploadExternalResume).toHaveBeenCalled());
  await waitFor(() => expect(screen.getByTestId("search").textContent).toBe(""));
  expect(
    await screen.findByText(t("resumesPage.external.uploadFiltersCleared")),
  ).toBeInTheDocument();
});
