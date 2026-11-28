// SPDX-License-Identifier: Apache-2.0
/**
 * 目标岗位 chip + 选择弹层（#16）：钉住单值外键的四条行为。
 *
 * 1. 已关联时显示岗位名，**不显示数字 id**（旧 Select 回退把 value 原样渲染成 `23` 的回归）；
 * 2. 点开弹层即拉首页候选（旧实现没有 reload，打开必然假空态）；
 * 3. 选择岗位 → PATCH `{ job_id }`，chip 换成新标题；
 * 4. `×` 解绑 → PATCH `{ job_id: null }`；
 * 5. 保存失败 → 提示且 chip 保持原值。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import type { ExternalResumeDetail } from "../../api/externalResumes";
import { ExternalResumeJobLink } from "./ExternalResumeJobLink";

const api = vi.hoisted(() => ({ updateExternalResume: vi.fn() }));
const jobs = vi.hoisted(() => ({ listJobs: vi.fn(), getJob: vi.fn() }));

vi.mock("../../api/externalResumes", () => api);
vi.mock("../../api/jobs", () => jobs);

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

function renderLink(overrides: Partial<ExternalResumeDetail> = {}, linkProps: object = {}) {
  const onRecordChange = vi.fn();
  const view = (
    <AntdApp>
      <MemoryRouter>
        <ExternalResumeJobLink
          record={record(overrides)}
          onRecordChange={onRecordChange}
          {...linkProps}
        />
      </MemoryRouter>
    </AntdApp>
  );
  return { onRecordChange, rendered: render(view) };
}

beforeEach(() => {
  api.updateExternalResume.mockReset();
  jobs.listJobs.mockReset().mockResolvedValue({ items: [], total: 0 });
  jobs.getJob.mockReset().mockResolvedValue(null);
});
afterEach(cleanup);

describe("ExternalResumeJobLink · 已关联", () => {
  it("chip 显示岗位名，不显示数字 id", () => {
    renderLink({ job_id: 23, job_title: "Backend Engineer" });

    expect(screen.getByTestId("external-job-chip")).toHaveTextContent("Backend Engineer");
    expect(screen.getByTestId("external-job-chip")).not.toHaveTextContent("23");
  });

  it("岗位被删（标题空串）时回退成「目标岗位 #id（可能已删除）」，不留空白", () => {
    renderLink({ job_id: 9, job_title: "" });

    const chip = screen.getByTestId("external-job-chip");
    expect(chip.textContent).toContain("#9");
  });

  it("点 `×` 解绑：PATCH `{ job_id: null }`，成功后回传最新详情", async () => {
    const updated = record({ job_id: null, job_title: "" });
    api.updateExternalResume.mockResolvedValue(updated);
    const { onRecordChange } = renderLink({ job_id: 23, job_title: "Backend Engineer" });

    fireEvent.click(screen.getByTestId("external-job-chip").querySelector(".ant-tag-close-icon")!);

    await waitFor(() => expect(api.updateExternalResume).toHaveBeenCalledWith(7, { job_id: null }));
    await waitFor(() => expect(onRecordChange).toHaveBeenCalledWith(updated));
  });
});

describe("ExternalResumeJobLink · 未关联", () => {
  it("常驻「+ 设置目标岗位」入口；点开拉首页候选并渲染选项", async () => {
    jobs.listJobs.mockResolvedValue({
      items: [{ id: 23, title: "Backend Engineer", company: "Acme" }],
      total: 1,
    });
    renderLink();

    fireEvent.click(screen.getByTestId("external-job-set"));

    await waitFor(() => expect(jobs.listJobs).toHaveBeenCalledTimes(1));
    const options = await screen.findByTestId("external-job-options");
    expect(within(options).getByRole("button")).toBeInTheDocument();
    // 单值说明必须出现在弹层里：消掉"一份简历能挂多个岗位"的误读。
    expect(screen.getByText(t("resumesPage.external.jobLink.singleValueHint"))).toBeInTheDocument();
  });

  it("选择岗位：PATCH `{ job_id }`，成功后 chip 换成新标题并关弹层", async () => {
    jobs.listJobs.mockResolvedValue({
      items: [{ id: 23, title: "Backend Engineer", company: "Acme" }],
      total: 1,
    });
    const updated = record({ job_id: 23, job_title: "Backend Engineer" });
    api.updateExternalResume.mockResolvedValue(updated);
    const { onRecordChange, rendered } = renderLink();

    fireEvent.click(screen.getByTestId("external-job-set"));
    fireEvent.click(
      await within(await screen.findByTestId("external-job-options")).getByRole("button"),
    );

    await waitFor(() => expect(api.updateExternalResume).toHaveBeenCalledWith(7, { job_id: 23 }));
    await waitFor(() => expect(onRecordChange).toHaveBeenCalledWith(updated));
    // 父级把最新详情回传后重渲染：chip 应显示新标题，弹层已关。
    rendered.rerender(
      <AntdApp>
        <MemoryRouter>
          <ExternalResumeJobLink record={updated} onRecordChange={onRecordChange} />
        </MemoryRouter>
      </AntdApp>,
    );
    expect(screen.getByTestId("external-job-chip")).toHaveTextContent("Backend Engineer");
  });

  it("保存失败：提示且 chip 保持原值（不静默换态）", async () => {
    jobs.listJobs.mockResolvedValue({
      items: [{ id: 23, title: "Backend Engineer", company: "Acme" }],
      total: 1,
    });
    api.updateExternalResume.mockRejectedValue(new Error("network"));
    renderLink();

    fireEvent.click(screen.getByTestId("external-job-set"));
    fireEvent.click(
      await within(await screen.findByTestId("external-job-options")).getByRole("button"),
    );

    await waitFor(() => expect(api.updateExternalResume).toHaveBeenCalledTimes(1));
    // 失败后仍停在未关联入口，不把 chip 换成新标题。
    expect(screen.getByTestId("external-job-set")).toBeInTheDocument();
  });
});

describe("ExternalResumeJobLink · 深链自动展开（#21）", () => {
  it("autoOpen 进来就展开弹层，并只回调一次 onAutoOpened", async () => {
    const onAutoOpened = vi.fn();
    renderLink({}, { autoOpen: true, onAutoOpened });

    await waitFor(() => expect(jobs.listJobs).toHaveBeenCalledTimes(1));
    expect(await screen.findByTestId("external-job-options")).toBeInTheDocument();
    expect(onAutoOpened).toHaveBeenCalledTimes(1);
  });
});
