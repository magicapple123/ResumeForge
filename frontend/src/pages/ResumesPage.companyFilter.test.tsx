// SPDX-License-Identifier: Apache-2.0
/**
 * 简历页的「按公司筛选」（001）：选项带份数、选中后按公司过滤、未关联公司走独立参数、
 * 清除时两个参数一起删、深链按公司名保显示。
 *
 * 与 `ResumesPage.jobFilter.test.tsx` 分开：那个文件现在只管 `?job_id=` 深链的**标签**，
 * 这里管公司下拉本身。`vi.mock` 不跨文件 hoist，所以自带一份 api mock 脚手架。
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
  apiMocks.listResumeCompanies.mockReset().mockResolvedValue([
    { company: "示例制造企业", count: 3 },
    { company: "星海数据", count: 1 },
  ]);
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

/** 打开公司下拉，返回下拉面板本身（选项渲染在 body 的 portal 里）。 */
async function openCompanyDropdown() {
  const combobox = await screen.findByRole("combobox", {
    name: t("resumesPage.companyFilter.label"),
  });
  fireEvent.mouseDown(combobox);
  await waitFor(() => expect(document.querySelector(".ant-select-dropdown")).not.toBeNull());
  return document.querySelector(".ant-select-dropdown") as HTMLElement;
}

/**
 * 点开某一项选项。
 *
 * 不用 `getByText`：antd 6 的 Select 除了可见的选项行，还会渲染一套 `role="option"`
 * 的无障碍镜像节点（文本被拆开），同一个选项会命中两次。这里直接按可见选项行定位。
 */
async function clickCompanyOption(dropdown: HTMLElement, label: string) {
  const option = await waitFor(() => {
    const hit = Array.from(
      dropdown.querySelectorAll<HTMLElement>(".ant-select-item-option-content"),
    ).find((node) => (node.textContent ?? "").startsWith(label));
    expect(hit).toBeTruthy();
    return hit as HTMLElement;
  });
  fireEvent.click(option);
  return option;
}

describe("ResumesPage 按公司筛选（001）", () => {
  it("下拉选项带份数，选中后按公司过滤并写回 URL", async () => {
    renderPage(["/resumes"]);
    await screen.findByText(RESUME.title);

    const dropdown = await openCompanyDropdown();
    // 选项文案 = 公司名 + 份数：选了不会出现空列表，用户点之前就知道有几份。
    const option = await clickCompanyOption(dropdown, RESUME.company);
    expect(option.textContent).toContain(t("resumesPage.companyFilter.count", { count: 3 }));

    await waitFor(() =>
      expect(apiMocks.listResumes).toHaveBeenLastCalledWith(
        expect.objectContaining({ company: RESUME.company, page: 1 }),
      ),
    );
    const location = screen.getByTestId("location").textContent ?? "";
    expect(location).toContain(`company=${encodeURIComponent(RESUME.company)}`);
    // 空公司哨兵只属于「未关联公司」，选真实公司时不许出现。
    expect(location).not.toContain("company_empty");
    // 回到第 1 页：本页的 URL 约定是 "page 只在 >1 时出现"。
    expect(location).not.toContain("page=");
  });

  it("公司列表接口失败时空态给「加载失败 + 重试」，不假装没有公司", async () => {
    apiMocks.listResumeCompanies.mockRejectedValue(new Error("boom"));
    renderPage(["/resumes"]);
    await screen.findByText(RESUME.title);

    // 失败提示直接在下拉旁边（下拉里永远有「未关联公司」，notFoundContent 不会出现）。
    expect(await screen.findByText(t("resumesPage.companyFilter.loadFailed"))).toBeTruthy();

    // 重试要沿用最后一次关键词重新请求，成功后就地恢复选项。
    apiMocks.listResumeCompanies.mockResolvedValue([{ company: "星海数据", count: 1 }]);
    fireEvent.click(screen.getByRole("button", { name: t("resumesPage.companyFilter.retry") }));
    await waitFor(() => expect(apiMocks.listResumeCompanies).toHaveBeenCalledTimes(2));
  });

  it("选「未关联公司」走独立参数 company_empty，不写公司名", async () => {
    renderPage(["/resumes"]);
    await screen.findByText(RESUME.title);

    const dropdown = await openCompanyDropdown();
    await clickCompanyOption(dropdown, t("resumesPage.companyFilter.noneOption"));

    await waitFor(() =>
      expect(apiMocks.listResumes).toHaveBeenLastCalledWith(
        expect.objectContaining({ company_empty: true, page: 1 }),
      ),
    );
    const location = screen.getByTestId("location").textContent ?? "";
    expect(location).toContain("company_empty=1");
    expect(location).not.toContain("company=");
  });

  it("清除时 company 与 company_empty 两个参数一起删，其它筛选原样保留", async () => {
    const other = encodeURIComponent("示例制造企业");
    renderPage([`/resumes?company=${other}&keyword=%E5%88%B6%E9%80%A0&has_job=1`]);
    await screen.findByText(RESUME.title);
    await waitFor(() =>
      expect(apiMocks.listResumes).toHaveBeenLastCalledWith(
        expect.objectContaining({ company: "示例制造企业" }),
      ),
    );

    // 清除入口只有一个，就在公司下拉旁边。
    fireEvent.click(screen.getByRole("button", { name: t("resumesPage.companyFilter.clear") }));

    await waitFor(() =>
      expect(screen.getByTestId("location").textContent).not.toContain("company"),
    );
    const location = screen.getByTestId("location").textContent ?? "";
    expect(location).toContain("keyword=");
    expect(location).toContain("has_job=1");
    // 清除后那个入口自己也消失（没有可清除的条件）。
    expect(screen.queryByRole("button", { name: t("resumesPage.companyFilter.clear") })).toBeNull();
    // 列表请求同样只剩关键词与关联条件（公司两个参数都归 undefined）。
    await waitFor(() =>
      expect(apiMocks.listResumes).toHaveBeenLastCalledWith(
        expect.objectContaining({ company: undefined, company_empty: undefined, keyword: "制造" }),
      ),
    );
  });

  it("深链 ?company=：公司不在第一页选项里时，已选值仍然显示得出名字", async () => {
    // 首页只回两家别的公司（深链的公司按拼音排在后面，当前页拿不到）。
    apiMocks.listResumeCompanies.mockResolvedValue([{ company: "星海数据", count: 1 }]);
    renderPage([`/resumes?company=${encodeURIComponent("深链公司")}`]);

    expect(
      await screen.findByRole("combobox", {
        name: t("resumesPage.companyFilter.selectedAria", { company: "深链公司" }),
      }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(apiMocks.listResumes).toHaveBeenLastCalledWith(
        expect.objectContaining({ company: "深链公司" }),
      ),
    );
  });

  it("搜索框输入按关键词请求 /resumes/companies（远程搜索，不是全量）", async () => {
    renderPage(["/resumes"]);
    await screen.findByText(RESUME.title);
    await waitFor(() => expect(apiMocks.listResumeCompanies).toHaveBeenCalled());

    const combobox = screen.getByRole("combobox", {
      name: t("resumesPage.companyFilter.label"),
    });
    fireEvent.change(combobox, { target: { value: "星海" } });

    await waitFor(() =>
      expect(apiMocks.listResumeCompanies).toHaveBeenLastCalledWith(
        expect.objectContaining({ keyword: "星海" }),
      ),
    );
  });
});
