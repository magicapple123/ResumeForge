// SPDX-License-Identifier: Apache-2.0
/**
 * 岗位广场「添加到求职进度」的预填值（问题 1：右键入口没带出关联链接）。
 *
 * 表单里的「自动带链接」只在**用户手工改变岗位选择**时触发（`TrackFormModal.handleJobChange`），
 * 而右键入口是直接把岗位塞进 `initial` 预填的——所以链接必须由 `useJobTrackForm` 一起给。
 * 因此这里分两层钉住：
 *
 * 1. hook 层：`openFor(带 source_url 的岗位)` → `initial.link` 就是该链接（口径同
 *    `JobDetailDrawer`：空白一律空串，不给 `undefined`）；
 * 2. 页面层：走真实右键菜单打开表单，输入框里能读到预填链接——证明 `source_url` 真的
 *    穿过了 JobsPage → hook → TrackFormModal 整条链路，而不只是表单自己会补。
 *
 * 另外钉住「用户的改动优先」：`initial` 变了或组件重渲染都不能把用户改过的值盖回去。
 */
import { App as AntdApp } from "antd";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import JobsPage from "../../pages/JobsPage";
import type { Job, JobList } from "../../types";
import { useJobTrackForm } from "./useJobTrackForm";

/** 真实数据集里的岗位链接形态（BOSS 直聘详情页）。 */
const JOB_URL = "https://www.zhipin.com/job_detail/78234190.html";
/** 用户手改的链接：用来证明「改值不被预填覆盖」。 */
const USER_URL = "https://jobs.example.com/apply?utm_source=referral";
const JOB_TITLE = "后端开发工程师（校招）";
const JOB_COMPANY = "杭州枢云信息科技有限公司";

const trackerMocks = vi.hoisted(() => ({
  listTracksPage: vi.fn(),
  getTrack: vi.fn(),
  createTrack: vi.fn(),
  updateTrack: vi.fn(),
}));
const jobsMocks = vi.hoisted(() => ({
  getJob: vi.fn(),
  getJobAnalysis: vi.fn(),
  listJobs: vi.fn(),
  deleteJob: vi.fn(),
}));
const resumeMocks = vi.hoisted(() => ({ listResumes: vi.fn(), getResume: vi.fn() }));
const externalMocks = vi.hoisted(() => ({
  listExternalResumes: vi.fn(),
  getExternalResume: vi.fn(),
}));
const pageMocks = vi.hoisted(() => ({
  reload: vi.fn(),
  jobs: [] as JobList[],
}));
const candidateMocks = vi.hoisted(() => ({
  listCandidateJobs: vi.fn(),
  listCandidateJobsPage: vi.fn(),
  listCandidateJobIds: vi.fn(),
  exportCandidatesCsv: vi.fn(),
  getCandidateJob: vi.fn(),
  createCandidateJob: vi.fn(),
  updateCandidateJob: vi.fn(),
  deleteCandidateJob: vi.fn(),
  importCandidateJobs: vi.fn(),
  markCandidateJobImported: vi.fn(),
}));

// 一律 `importOriginal` 后只替换被点名的函数：漏掉一个导出会让它在被测代码里变成 undefined。
vi.mock("../../api/tracker", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../api/tracker")>();
  return { ...actual, ...trackerMocks };
});
vi.mock("../../api/jobs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../api/jobs")>();
  return { ...actual, ...jobsMocks };
});
vi.mock("../../api/resumes", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../api/resumes")>();
  return { ...actual, ...resumeMocks };
});
vi.mock("../../api/externalResumes", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../api/externalResumes")>();
  return { ...actual, ...externalMocks };
});
vi.mock("../../api/candidateJob", () => candidateMocks);
vi.mock("../../hooks/useApi", () => ({
  useApi: () => ({
    data: { items: pageMocks.jobs, total: pageMocks.jobs.length },
    loading: false,
    reload: pageMocks.reload,
    error: null,
  }),
}));

const DETAIL: Job = {
  id: 1,
  title: JOB_TITLE,
  company: JOB_COMPANY,
  location: "杭州",
  salary: "15-25K",
  job_type: "校招",
  description: "负责服务端接口开发。",
  requirements: "熟悉 Python / Go。",
  additional_info: "",
  keywords: [],
  source: "BOSS直聘",
  source_url: JOB_URL,
  posted_at: "2026-11-20",
  status: "开放中",
  note: "",
  note_images: [],
  recognition_source: "",
  origin_source: "",
  favorite: false,
  created_at: "2026-11-20T08:00:00",
  updated_at: "2026-11-20T08:00:00",
};

/** 列表行（JobList）：与详情同字段，只是不带 JD 全文。 */
function makeJobList(overrides: Partial<JobList> = {}): JobList {
  const { description, ...detail } = { ...DETAIL, ...overrides } as Job;
  return { ...detail, has_description: (description ?? "").trim().length > 0, ...overrides };
}

beforeEach(() => {
  trackerMocks.listTracksPage.mockReset();
  trackerMocks.listTracksPage.mockResolvedValue({
    items: [],
    total: 0,
    status_counts: {},
    active_count: 0,
    offer_count: 0,
    rejected_count: 0,
    month_count: 0,
  });
  jobsMocks.getJob.mockReset();
  jobsMocks.getJob.mockResolvedValue({ ...DETAIL });
  jobsMocks.listJobs.mockReset();
  jobsMocks.listJobs.mockResolvedValue({ items: [], total: 0 });
  jobsMocks.getJobAnalysis.mockReset();
  jobsMocks.getJobAnalysis.mockResolvedValue({
    cached: false,
    stale: false,
    generated_at: null,
    result: null,
  });
  resumeMocks.listResumes.mockReset();
  resumeMocks.listResumes.mockResolvedValue({ items: [], total: 0 });
  externalMocks.listExternalResumes.mockReset();
  externalMocks.listExternalResumes.mockResolvedValue({ items: [], total: 0 });
  for (const mock of Object.values(candidateMocks)) mock.mockReset();
  pageMocks.jobs = [makeJobList()];
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("useJobTrackForm 的关联链接预填", () => {
  it("openFor 把岗位的投递链接一并放进 initial.link", async () => {
    const { result } = renderHook(() => useJobTrackForm());

    await act(async () => {
      result.current.openFor(makeJobList());
    });

    expect(result.current.initial).toEqual(
      expect.objectContaining({ job_id: 1, company: JOB_COMPANY, title: JOB_TITLE, link: JOB_URL }),
    );
  });

  it("岗位没有投递链接（空串 / 纯空白）时给空串，不给 undefined", async () => {
    const { result } = renderHook(() => useJobTrackForm());

    await act(async () => {
      result.current.openFor(makeJobList({ source_url: "" }));
    });
    expect(result.current.initial?.link).toBe("");

    await act(async () => {
      result.current.openFor(makeJobList({ source_url: "   " }));
    });
    // 空白串原样传下去会让表单里出现一个"看起来空、实际有值"的链接。
    expect(result.current.initial?.link).toBe("");
  });

  it("initial 的引用只在岗位变化时变（TrackFormModal 的预填 effect 依赖它）", async () => {
    const { result, rerender } = renderHook(() => useJobTrackForm());

    await act(async () => {
      result.current.openFor(makeJobList());
    });
    const first = result.current.initial;

    rerender();
    expect(result.current.initial).toBe(first);

    // 换一行 → 引用必须变，否则表单会停在上一行的预填值上。
    await act(async () => {
      result.current.openFor(makeJobList({ id: 2, source_url: "" }));
    });
    expect(result.current.initial).not.toBe(first);
    expect(result.current.initial?.link).toBe("");
  });
});

describe("岗位广场右键「添加到求职进度」", () => {
  function renderJobsPage() {
    return render(
      <AntdApp>
        <MemoryRouter initialEntries={["/jobs"]}>
          <JobsPage />
        </MemoryRouter>
      </AntdApp>,
    );
  }

  /** 右键第一行 → 点菜单里的「添加到求职进度」（与用户操作路径完全一致）。 */
  async function openTrackFormViaRowMenu() {
    const titleButton = (await screen.findAllByRole("button", { name: JOB_TITLE }))[0]!;
    fireEvent.contextMenu(titleButton.closest("tr") as HTMLElement);
    fireEvent.click(await screen.findByRole("menuitem", { name: /添加到求职进度/ }));
    return screen.findByLabelText(t("trackerForm.field.link"));
  }

  it("带投递链接的岗位：打开表单时「关联链接」已预填该 URL", async () => {
    renderJobsPage();

    const link = await openTrackFormViaRowMenu();

    await waitFor(() => expect(link).toHaveValue(JOB_URL));
    // 预填走的是 initial 而不是"模拟选岗位"：没有触发 getJob 回查，链接也不该丢。
    expect(pageMocks.jobs[0]!.source_url).toBe(JOB_URL);
  });

  it("没有投递链接的岗位：字段为空", async () => {
    pageMocks.jobs = [makeJobList({ source_url: "" })];
    renderJobsPage();

    const link = await openTrackFormViaRowMenu();

    await waitFor(() => expect(link).toHaveValue(""));
  });

  it("用户改过的链接不会被重新渲染 / 异步回调盖回预填值", async () => {
    renderJobsPage();

    const link = await openTrackFormViaRowMenu();
    await waitFor(() => expect(link).toHaveValue(JOB_URL));

    fireEvent.change(link, { target: { value: USER_URL } });
    expect(link).toHaveValue(USER_URL);

    // 让下拉的 ensure / 选项请求回来（它们会触发重渲染），再看值有没有被 effect 重置。
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(link).toHaveValue(USER_URL);

    // 用户清空同理：清空是明确意图，不能"补一次"变回岗位链接。
    fireEvent.change(link, { target: { value: "" } });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(link).toHaveValue("");
  });
});
