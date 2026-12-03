// SPDX-License-Identifier: Apache-2.0
/**
 * 建议页签（#9）：未绑岗位不发请求并出引导块；422 前置错误与暂时故障分开展示。
 *
 * 三条链路：
 * 1. `job_id == null` → 不调建议接口，引导块选岗位；选完 PATCH 并回传最新详情；
 * 2. 有岗位 → 正常拉建议并渲染条目；
 * 3. 后端 422 前置错误（带 businessCode）→ 错误态不给重试；502/网络故障保留重试出口。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../../api/client";
import type { ExternalResumeDetail } from "../../../api/externalResumes";
import { t } from "../../../i18n";
import { ExternalResumeSuggestionsTab } from "./ExternalResumeSuggestionsTab";

const externalApi = vi.hoisted(() => ({
  suggestExternalResumes: vi.fn(),
  updateExternalResume: vi.fn(),
}));
const jobs = vi.hoisted(() => ({ listJobs: vi.fn(), getJob: vi.fn() }));

vi.mock("../../../api/externalResumes", () => externalApi);
vi.mock("../../../api/jobs", () => jobs);

function record(overrides: Partial<ExternalResumeDetail> = {}): ExternalResumeDetail {
  return {
    id: 7,
    file_id: 70,
    name: "external-a.txt",
    mime: "text/plain",
    text_chars: 120,
    has_text: true,
    job_id: null,
    job_title: "",
    favorite: false,
    favorited_at: null,
    note: "",
    created_at: "2026-11-10T10:00:00",
    updated_at: "2026-11-10T10:00:00",
    warnings: [],
    text: "",
    ...overrides,
  };
}

function renderTab(overrides: Partial<ExternalResumeDetail> = {}, props: object = {}) {
  const onRecordChange = vi.fn();
  const view = (
    <AntdApp>
      <MemoryRouter>
        <ExternalResumeSuggestionsTab
          record={record(overrides)}
          onLocate={vi.fn()}
          onRecordChange={onRecordChange}
          {...props}
        />
      </MemoryRouter>
    </AntdApp>
  );
  return { onRecordChange, rendered: render(view) };
}

beforeEach(() => {
  externalApi.suggestExternalResumes.mockReset().mockResolvedValue({ items: [], warnings: [] });
  externalApi.updateExternalResume.mockReset();
  jobs.listJobs.mockReset().mockResolvedValue({ items: [], total: 0 });
  jobs.getJob.mockReset().mockResolvedValue(null);
});
afterEach(cleanup);

describe("ExternalResumeSuggestionsTab · 未绑岗位（#9）", () => {
  it("不发建议请求，渲染选择岗位的引导块", () => {
    renderTab({ job_id: null });

    expect(externalApi.suggestExternalResumes).not.toHaveBeenCalled();
    expect(
      screen.getByText(t("resumesPage.external.suggestions.noJobDescription")),
    ).toBeInTheDocument();
  });

  it("选岗位后 PATCH job_id 并回传最新详情", async () => {
    jobs.listJobs.mockResolvedValue({
      items: [{ id: 23, title: "AI 产品经理", company: "阿里云" }],
      total: 1,
    });
    const updated = record({ job_id: 23, job_title: "AI 产品经理" });
    externalApi.updateExternalResume.mockResolvedValue(updated);
    const { onRecordChange } = renderTab({ job_id: null });

    fireEvent.click(
      screen.getByRole("button", { name: t("resumesPage.external.suggestions.noJobAction") }),
    );
    const option = await within(
      await screen.findByTestId("external-suggest-job-options"),
    ).findByRole("button");
    // 建议页与详情弹层共用 `.rf-ext-job-option`（长标题靠它的 `flex: none` 不被压扁）；
    // 规则本身在 ExternalResumeJobLink.test.tsx 的 CSS 契约里断言，这里只钉"用上了"。
    expect(option).toHaveClass("rf-ext-job-option");
    fireEvent.click(option);

    await waitFor(() =>
      expect(externalApi.updateExternalResume).toHaveBeenCalledWith(7, { job_id: 23 }),
    );
    await waitFor(() => expect(onRecordChange).toHaveBeenCalledWith(updated));
  });
});

describe("ExternalResumeSuggestionsTab · 有岗位", () => {
  it("拉建议并渲染条目", async () => {
    externalApi.suggestExternalResumes.mockResolvedValue({
      items: [
        {
          priority: "high",
          issue: "关键词偏弱",
          suggestion: "补充技术栈",
          fragment: "后端开发",
        },
      ],
      warnings: [],
    });
    renderTab({ job_id: 23, job_title: "AI 产品经理" });

    expect(await screen.findByTestId("external-suggestion-0")).toBeInTheDocument();
    expect(externalApi.suggestExternalResumes).toHaveBeenCalledWith(7);
  });
});

describe("ExternalResumeSuggestionsTab · 错误分支（#9）", () => {
  it("422 前置错误：错误态不给重试按钮", async () => {
    externalApi.suggestExternalResumes.mockRejectedValue(
      new ApiError("岗位还没有填写描述，无法对照生成建议", 422, {
        code: "http",
        businessCode: "job_no_jd",
      }),
    );
    renderTab({ job_id: 23, job_title: "AI 产品经理" });

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /重\s*试/ })).toBeNull();
  });

  it("暂时故障：保留重试出口", async () => {
    externalApi.suggestExternalResumes.mockRejectedValue(new Error("network"));
    renderTab({ job_id: 23, job_title: "AI 产品经理" });

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /重\s*试/ })).toBeInTheDocument();
  });
});
