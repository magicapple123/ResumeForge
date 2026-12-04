// SPDX-License-Identifier: Apache-2.0
/**
 * 简历页的 `?job_id=` 深链标签（001 之后的岗位筛选形态）。
 *
 * 001（2026-12-04）把简历中心的筛选维度从「岗位」换成「公司」：这一栏不再有岗位下拉
 * （外部简历页仍有，见 `ExternalResumesFilterBar`）。但岗位页/看板跳过来的
 * `?job_id=N` 深链必须继续生效，于是它变成一枚**只读**标签：
 *
 * 1. 名称按 id 回查（不在任何选项列表里，所以只能查）；
 * 2. 清除只删 `job_id`，公司 / 关键词 / 关联关系原样保留（它们是独立维度）；
 * 3. 回查失败（岗位进了回收站 / 真删了）降级显示 `#id`，筛选照常生效。
 *
 * 公司下拉本身的用例在 `ResumesPage.companyFilter.test.tsx`。
 */

import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../i18n";
import { TEMPLATE_CATALOG } from "../test/resumeFixtures";
import type { ResumeBrief } from "../types";
import ResumesPage from "./ResumesPage";

const apiMocks = vi.hoisted(() => ({
  deleteResume: vi.fn(),
  batchDeleteResumes: vi.fn(),
  listResumes: vi.fn(),
  listResumeIds: vi.fn(),
  listResumeCompanies: vi.fn(),
  updateResumeFavorite: vi.fn(),
  getResume: vi.fn(),
  fetchResumePreviewHtml: vi.fn(),
  renderResume: vi.fn(),
}));

vi.mock("../api/resumes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/resumes")>()),
  deleteResume: apiMocks.deleteResume,
  batchDeleteResumes: apiMocks.batchDeleteResumes,
  listResumes: apiMocks.listResumes,
  listResumeIds: apiMocks.listResumeIds,
  listResumeCompanies: apiMocks.listResumeCompanies,
  updateResumeFavorite: apiMocks.updateResumeFavorite,
  getResume: apiMocks.getResume,
  fetchResumePreviewHtml: apiMocks.fetchResumePreviewHtml,
  renderResume: apiMocks.renderResume,
  updateResume: vi.fn(),
  fetchResumeTemplates: vi.fn().mockResolvedValue(TEMPLATE_CATALOG),
}));

// 预览主体是重渲染路径，由它自己的测试负责；本文件只关心筛选与 URL。
vi.mock("../features/resume/preview/ResumeDetailPreview", () => ({
  default: () => <div data-testid="resume-preview-stub" />,
}));

// 岗位深链标签按 id 回查岗位名：这个端点必须桩掉。
const jobMocks = vi.hoisted(() => ({ listJobs: vi.fn(), getJob: vi.fn() }));

vi.mock("../api/jobs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/jobs")>()),
  listJobs: jobMocks.listJobs,
  getJob: jobMocks.getJob,
}));

const RESUME: ResumeBrief = {
  id: 8,
  title: "制造工程师岗位简历",
  job_id: 3,
  job_title: "制造工程师",
  company: "示例制造企业",
  source: "manual",
  favorite: false,
  note: "",
  model: "",
  enhancement_enabled: false,
  enhancement_level: "balanced",
  template: "classic",
  format_name: "",
  format_config: {},
  page_limit: 1,
  font_scale: "standard",
  created_at: "2026-08-20T10:00:00",
};

beforeEach(() => {
  apiMocks.listResumes.mockReset().mockResolvedValue({ items: [RESUME], total: 1 });
  apiMocks.listResumeIds.mockReset().mockResolvedValue([RESUME.id]);
  apiMocks.listResumeCompanies
    .mockReset()
    .mockResolvedValue([{ company: "示例制造企业", count: 3 }]);
  apiMocks.updateResumeFavorite.mockReset().mockResolvedValue({});
  apiMocks.deleteResume.mockReset().mockResolvedValue(undefined);
  apiMocks.batchDeleteResumes.mockReset().mockResolvedValue({ deleted: 2 });
  apiMocks.getResume.mockReset().mockResolvedValue({
    ...RESUME,
    content: {},
    warnings: [],
    parse_error: "",
    rationale: "",
    coverage_notes: [],
  });
  apiMocks.fetchResumePreviewHtml.mockReset().mockResolvedValue("<p>预览</p>");
  apiMocks.renderResume.mockReset().mockResolvedValue("<p>预览</p>");
  jobMocks.listJobs.mockReset().mockResolvedValue({ items: [], total: 0 });
  jobMocks.getJob.mockReset().mockResolvedValue({
    id: 3,
    title: "制造工程师",
    company: "示例制造企业",
  });
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location">{location.pathname + location.search}</span>;
}

function renderPage(initialEntries: string[]) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <AntdApp>
        <ResumesPage />
        <LocationProbe />
      </AntdApp>
    </MemoryRouter>,
  );
}

describe("ResumesPage 岗位深链标签（001）", () => {
  it("?job_id= 深链仍只看该岗位，并出现带岗位名的可清除标签", async () => {
    renderPage(["/resumes?job_id=3"]);
    await screen.findByText(RESUME.title);

    // 标签名来自按 id 回查（岗位不在任何下拉选项里）。
    await waitFor(() =>
      expect(screen.getByTestId("resume-job-filter-tag")).toHaveTextContent(
        t("resumesPage.jobFilter.tag", { job: "制造工程师" }),
      ),
    );
    expect(jobMocks.getJob).toHaveBeenCalledWith(3);
    expect(apiMocks.listResumes).toHaveBeenLastCalledWith(expect.objectContaining({ job_id: 3 }));
    // 岗位下拉已经不在了：筛选栏的岗位表达只有这枚标签。
    expect(screen.queryByRole("combobox", { name: t("resumesPage.jobFilter.label") })).toBeNull();
  });

  it("清除标签只删 job_id，公司 / 关键词 / 关联关系原样保留", async () => {
    const company = encodeURIComponent("示例制造企业");
    renderPage([`/resumes?job_id=3&company=${company}&keyword=%E5%88%B6%E9%80%A0&has_job=1`]);
    await screen.findByText(RESUME.title);
    await waitFor(() => expect(screen.getByTestId("resume-job-filter-tag")).toBeInTheDocument());

    fireEvent.click(
      screen.getByTestId("resume-job-filter-tag").querySelector(".ant-tag-close-icon")!,
    );

    await waitFor(() => expect(screen.getByTestId("location").textContent).not.toContain("job_id"));
    const location = screen.getByTestId("location").textContent ?? "";
    expect(location).toContain(`company=${company}`);
    expect(location).toContain("keyword=");
    expect(location).toContain("has_job=1");
    // 清除后标签自己也消失（没有可清除的岗位了）。
    expect(screen.queryByTestId("resume-job-filter-tag")).toBeNull();
    // 列表请求同步去掉 job_id，其它条件仍在。
    await waitFor(() =>
      expect(apiMocks.listResumes).toHaveBeenLastCalledWith(
        expect.objectContaining({
          job_id: undefined,
          company: "示例制造企业",
          keyword: "制造",
          has_job: true,
        }),
      ),
    );
  });

  it("岗位已不存在时标签降级显示 #id，筛选条件仍然生效", async () => {
    jobMocks.getJob.mockRejectedValue(new Error("岗位不存在或已被删除"));
    renderPage(["/resumes?job_id=3"]);
    await screen.findByText(RESUME.title);

    await waitFor(() =>
      expect(screen.getByTestId("resume-job-filter-tag")).toHaveTextContent(
        t("resumesPage.jobFilter.tag", { job: "#3" }),
      ),
    );
    expect(apiMocks.listResumes).toHaveBeenLastCalledWith(expect.objectContaining({ job_id: 3 }));
  });
});
