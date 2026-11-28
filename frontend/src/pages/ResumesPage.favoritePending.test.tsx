// SPDX-License-Identifier: Apache-2.0
/**
 * 收藏在飞态的口径（L-03，2026-11-28）。
 *
 * 规格 :126：在飞不再传 `disabled`，改 `aria-busy`；重复点击由页面 `pendingFavoriteIdsRef`
 * 拦；金星保留金黄，不再「金→灰→金」。选择态仍 `disabled`（另由 ResumeTable.test 覆盖，
 * 本文件不重复）。
 *
 * 页面级用例：按钮本身不做去重，去重闸在 `toggleFavorite` 的 ref 里；这条用例同时钉住
 * 「aria-busy 口径」与「连点不发第二条请求」两件事。
 */
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../i18n";
import { TEMPLATE_CATALOG } from "../test/resumeFixtures";
import {
  cleanupResumesPage,
  renderResumesPage,
  resetResumesPageMocks,
  RESUME,
} from "../test/resumesPageHarness";

const apiMocks = vi.hoisted(() => ({
  deleteResume: vi.fn(),
  batchDeleteResumes: vi.fn(),
  listResumes: vi.fn(),
  listResumeIds: vi.fn(),
  updateResumeFavorite: vi.fn(),
  getResume: vi.fn(),
  fetchResumePreviewHtml: vi.fn(),
  renderResume: vi.fn(),
}));

// 展开真实模块再覆盖：显式列导出时，生产代码新增一个导出就会让调用方直接抛
// "export is not defined"，看起来像组件崩了。
vi.mock("../api/resumes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/resumes")>()),
  deleteResume: apiMocks.deleteResume,
  batchDeleteResumes: apiMocks.batchDeleteResumes,
  listResumes: apiMocks.listResumes,
  listResumeIds: apiMocks.listResumeIds,
  updateResumeFavorite: apiMocks.updateResumeFavorite,
  getResume: apiMocks.getResume,
  fetchResumePreviewHtml: apiMocks.fetchResumePreviewHtml,
  renderResume: apiMocks.renderResume,
  updateResume: vi.fn(),
  fetchResumeTemplates: vi.fn().mockResolvedValue(TEMPLATE_CATALOG),
}));

const jobMocks = vi.hoisted(() => ({ listJobs: vi.fn(), getJob: vi.fn() }));

vi.mock("../api/jobs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/jobs")>()),
  listJobs: jobMocks.listJobs,
  getJob: jobMocks.getJob,
}));

vi.mock("../features/resume/preview/ResumeDetailPreview", () => ({
  default: () => <div data-testid="resume-preview-stub" />,
}));

beforeEach(() => {
  resetResumesPageMocks(apiMocks, jobMocks);
});

afterEach(() => {
  cleanupResumesPage();
});

describe("ResumesPage 收藏在飞态（L-03）", () => {
  it("在飞：aria-busy=true、不禁用、金星保留金黄；连点两次只发一次请求", async () => {
    let resolveFavorite: (value: unknown) => void = () => undefined;
    apiMocks.updateResumeFavorite.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFavorite = resolve;
        }),
    );
    renderResumesPage();

    const star = await screen.findByRole(
      "button",
      { name: t("resumes.list.favoriteAdd") },
      { timeout: 5000 },
    );
    fireEvent.click(star);

    // 乐观翻转后标签换成「取消收藏」、按钮节点也可能重渲染：按新标签重新取节点再断言。
    const busyStar = await screen.findByRole(
      "button",
      { name: t("resumes.list.favoriteRemove") },
      { timeout: 5000 },
    );
    // 在飞：标 aria-busy，但不进 disabled（重复点击由在飞 ref 拦截）。
    expect(busyStar.getAttribute("aria-busy")).toBe("true");
    expect(busyStar).not.toBeDisabled();
    // 金星不变灰：在飞仍取强调色，不再金→灰→金。
    expect(busyStar.querySelector<HTMLElement>(".anticon-star")?.style.color).toBe(
      "var(--rf-favorite)",
    );

    // 连点第二次：ref 守卫直接吞掉，不发第二条请求。
    fireEvent.click(busyStar);
    expect(apiMocks.updateResumeFavorite).toHaveBeenCalledTimes(1);

    resolveFavorite({ ...RESUME, favorite: true });
    await waitFor(() => {
      const after = screen.queryByRole("button", {
        name: t("resumes.list.favoriteRemove"),
      });
      expect(after?.getAttribute("aria-busy") ?? null).toBeNull();
    });
  });
});
