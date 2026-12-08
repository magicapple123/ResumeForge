// SPDX-License-Identifier: Apache-2.0
/**
 * #21：行菜单「设置目标岗位」深链——抽屉打开后目标岗位弹层自动展开一次并拉候选。
 *
 * 从 `ExternalResumePanel.test.tsx` 拆出：主测试文件贴 500 行预算，深链这条独立成文件，
 * 桩与夹具按本文件最小需要复制一份。断言走 role / `t()`，不在测试里写中文 `*ByText`。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import ExternalResumePanel from "./ExternalResumePanel";

const navigateMock = vi.hoisted(() => vi.fn());
const apiMocks = vi.hoisted(() => ({
  listExternalResumes: vi.fn(),
  getExternalResume: vi.fn(),
  externalResumeFileUrl: (id: number) => `/api/external-resumes/${id}/file`,
}));
const jobMocks = vi.hoisted(() => ({ listJobs: vi.fn(), getJob: vi.fn() }));

vi.mock("../../api/externalResumes", () => apiMocks);
vi.mock("../../api/jobs", () => jobMocks);
vi.mock("react-router-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router-dom")>();
  return { ...actual, useNavigate: () => navigateMock };
});

function externalResume(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    file_id: 11,
    name: "external-a.txt",
    mime: "text/plain",
    text_chars: 120,
    has_text: true,
    job_id: null,
    job_title: "",
    created_at: "2026-11-10T10:00:00",
    updated_at: "2026-11-10T10:00:00",
    warnings: [],
    ...overrides,
  };
}

function renderPanel() {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <AntdApp>
        <ExternalResumePanel variant="card" />
      </AntdApp>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  navigateMock.mockReset();
  apiMocks.listExternalResumes
    .mockReset()
    .mockResolvedValue({ items: [], total: 0, page: 1, page_size: 100 });
  apiMocks.getExternalResume.mockReset();
  jobMocks.listJobs.mockReset().mockResolvedValue({ items: [], total: 0 });
  jobMocks.getJob.mockReset().mockResolvedValue(null);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("ExternalResumePanel · #21 菜单「设置目标岗位」深链", () => {
  it("抽屉打开后目标岗位弹层自动展开一次并拉候选", async () => {
    apiMocks.listExternalResumes.mockResolvedValue({
      items: [externalResume()],
      total: 1,
      page: 1,
      page_size: 100,
    });
    apiMocks.getExternalResume.mockResolvedValue(externalResume());
    jobMocks.listJobs.mockResolvedValue({
      items: [{ id: 23, title: "AI 产品经理", company: "阿里云" }],
      total: 1,
    });
    renderPanel();

    await screen.findByText("external-a.txt");
    fireEvent.click(screen.getAllByRole("button", { name: t("common.rowActions.more") })[0]);
    fireEvent.click(
      await screen.findByRole("menuitem", { name: t("resumesPage.external.associateJob") }),
    );

    await waitFor(() => expect(apiMocks.getExternalResume).toHaveBeenCalledWith(1));
    await waitFor(() => expect(jobMocks.listJobs).toHaveBeenCalledTimes(1));
    // 弹层已自动展开：标题走 i18n key，候选渲染由 JobLink 单测覆盖。
    //
    // 断言限定在弹层自己的根节点里（`.rf-ext-job-pop`）：行菜单项「设置目标岗位」与弹层
    // 标题是同一句话，而 antd 的菜单浮层关闭后仍留在 DOM（`ant-dropdown-hidden`）。子行
    // 常驻之后表格不再整表重建，那一份浮层也跟着留下来——全文档找文案会撞到两个节点
    // （条目 4 实证：`Found multiple elements`）。"弹层确实开了"仍由这条钉住。
    const popover = await waitFor(() => {
      const element = document.querySelector<HTMLElement>(".rf-ext-job-pop");
      if (!element) throw new Error("目标岗位弹层没有自动展开");
      return element;
    });
    expect(
      within(popover).getByText(t("resumesPage.external.jobLink.popoverTitle")),
    ).toBeInTheDocument();
  });
});

describe("ExternalResumePanel · Q9 菜单「修改备注」深链", () => {
  it("行菜单直接打开详情里的备注弹窗，并带出已有备注", async () => {
    apiMocks.listExternalResumes.mockResolvedValue({
      items: [externalResume({ note: "client-version" })],
      total: 1,
      page: 1,
      page_size: 100,
    });
    apiMocks.getExternalResume.mockResolvedValue(externalResume({ note: "client-version" }));
    renderPanel();

    await screen.findByText("external-a.txt");
    fireEvent.click(screen.getAllByRole("button", { name: t("common.rowActions.more") })[0]);
    fireEvent.click(
      await screen.findByRole("menuitem", { name: t("resumesPage.external.note.edit") }),
    );

    await waitFor(() => expect(apiMocks.getExternalResume).toHaveBeenCalledWith(1));
    expect(await screen.findByTestId("external-note-input")).toHaveValue("client-version");
  });
});
