// SPDX-License-Identifier: Apache-2.0
/**
 * 进度表单的「选岗位自动填公司 / 岗位名」（PR-16）。
 *
 * 规则一条，边界三条——每条做错都**没人看得出来**，只有用户下次手抄时才发现：
 * 1. 只填空：用户已经填过的公司 / 岗位名不覆盖；
 * 2. 岗位自己没填就不填：不替用户造一个空值，更不能把已有内容抹成空；
 * 3. 清空岗位不带走：取消关联是关联动作，不是清空表单动作。
 *
 * 与 `TrackFormModal.autoLink.test.tsx` 分文件：那边只验链接那条异步规则；
 * 这里只验公司 / 岗位名两栏的预填，两处各自读得完。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import TrackFormModal from "./TrackFormModal";

const COMPANY = "示例科技";
const JOB_TITLE = "后端开发";
/** 用户手填的公司名：自动带出不该碰它。 */
const MANUAL_COMPANY = "手填的公司";

const JOB_OPTIONS = [
  { id: 11, title: JOB_TITLE, company: COMPANY },
  { id: 12, title: "前端开发", company: "另一家" },
];

vi.mock("../../api/tracker", () => ({
  createTrack: vi.fn(),
  getTrack: vi.fn(),
  updateTrack: vi.fn(),
}));

const jobsMocks = vi.hoisted(() => ({ listJobs: vi.fn(), getJob: vi.fn() }));
const resumesMocks = vi.hoisted(() => ({ listResumes: vi.fn(), getResume: vi.fn() }));
vi.mock("../../api/jobs", () => jobsMocks);
vi.mock("../../api/resumes", () => resumesMocks);

/** 岗位详情：公司 / 岗位名与下拉选项同源，另外带一个投递链接（链接那条规则另有测试）。 */
function jobDetail(id: number, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const base = JOB_OPTIONS.find((job) => job.id === id) ?? JOB_OPTIONS[0];
  return { ...base, source_url: "", ...overrides };
}

/** 打开岗位下拉并点选某一项（antd v6 的展开热区是 `.ant-select-content`）。 */
async function pickJob(optionLabel: string): Promise<void> {
  const combobox = screen.getByLabelText(t("trackerForm.field.job"));
  const trigger = combobox.closest(".ant-select-content") ?? combobox;
  fireEvent.mouseDown(trigger);
  const option = await screen.findByText(optionLabel);
  fireEvent.mouseDown(option);
  fireEvent.click(option);
}

/** 点岗位下拉的清除按钮（`allowClear`），等于「取消岗位关联」。 */
function clearJob(): void {
  const combobox = screen.getByLabelText(t("trackerForm.field.job"));
  const clear = combobox.closest(".ant-select")?.querySelector(".ant-select-clear");
  if (!clear) throw new Error("job select clear icon not found");
  fireEvent.mouseDown(clear);
  fireEvent.click(clear);
}

function companyInput(): HTMLElement {
  return screen.getByLabelText(t("trackerForm.field.company"));
}

function titleInput(): HTMLElement {
  return screen.getByLabelText(t("trackerForm.field.title"));
}

function renderModal() {
  return render(
    <AntdApp>
      <TrackFormModal open track={null} onClose={() => {}} onSaved={() => {}} />
    </AntdApp>,
  );
}

beforeEach(() => {
  jobsMocks.listJobs.mockReset().mockResolvedValue({ items: JOB_OPTIONS, total: 2 });
  jobsMocks.getJob.mockReset().mockImplementation((id: number) => Promise.resolve(jobDetail(id)));
  resumesMocks.listResumes.mockReset().mockResolvedValue({ items: [], total: 0 });
  resumesMocks.getResume.mockReset().mockResolvedValue(null);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  document.body.innerHTML = "";
  sessionStorage.clear();
});

describe("TrackFormModal 的公司 / 岗位名自动填充（PR-16）", () => {
  it("选了岗位 → 公司 / 岗位名一起填上", async () => {
    renderModal();

    await pickJob(`${JOB_TITLE} · ${COMPANY}`);

    await waitFor(() => expect(companyInput()).toHaveValue(COMPANY));
    expect(titleInput()).toHaveValue(JOB_TITLE);
  });

  it("公司已经手填过 → 不覆盖，岗位名照常补上", async () => {
    renderModal();

    fireEvent.change(companyInput(), { target: { value: MANUAL_COMPANY } });
    await pickJob(`${JOB_TITLE} · ${COMPANY}`);

    // 用户写下的公司名是他自己的东西：选个岗位不该把它换掉。
    await waitFor(() => expect(titleInput()).toHaveValue(JOB_TITLE));
    expect(companyInput()).toHaveValue(MANUAL_COMPANY);
  });

  it("岗位自己没填公司 → 不把空值写进表单（也不清掉已有内容）", async () => {
    jobsMocks.getJob.mockImplementation((id: number) =>
      Promise.resolve(jobDetail(id, { company: "" })),
    );
    renderModal();

    await pickJob(`${JOB_TITLE} · ${COMPANY}`);

    // 岗位名仍被填上（说明回查确实回来了），公司保持空着——没填就是没填。
    await waitFor(() => expect(titleInput()).toHaveValue(JOB_TITLE));
    expect(companyInput()).toHaveValue("");
  });

  it("清空岗位不带走公司 / 岗位名", async () => {
    renderModal();

    await pickJob(`${JOB_TITLE} · ${COMPANY}`);
    await waitFor(() => expect(companyInput()).toHaveValue(COMPANY));

    clearJob();

    // 「取消岗位关联」是关联动作，不是清空表单动作。
    expect(companyInput()).toHaveValue(COMPANY);
    expect(titleInput()).toHaveValue(JOB_TITLE);
  });
});
