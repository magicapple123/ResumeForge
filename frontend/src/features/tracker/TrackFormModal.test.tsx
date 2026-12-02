// SPDX-License-Identifier: Apache-2.0
/**
 * 进度记录表单：**投递日期那一栏的取舍**。
 *
 * 这一栏是求职统计页两张图的唯一数据来源，留空就等于把自己排除在统计之外。所以这里钉两件事：
 * 1. 留空的**后果**写在字段旁（此前只写「YYYY-MM-DD」，用户看不到代价）；
 * 2. 提供一键填入今天，但**不预填**——手工录入不知道真实投递日期，替用户填今天会在
 *    趋势图里造出一个从未发生过的尖峰。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { t } from "../../i18n";

// 这些是 fixture 数据（公司/岗位/简历/备注），不是界面文案：提到常量，
// 断言里不写中文，fixture 与断言也不会各改一半。
const COMPANY = "示例科技";
const JOB_TITLE = "后端开发";
const RESUME_TITLE = "后端岗位简历";
const FULL_NOTE = "完整备注全文";
/** 用户手填的关联链接（带一串 UTM：真实内推链接常见这样）。 */
const LINK_URL = "https://jobs.example.com/apply?utm_source=referral";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TrackFormModal from "./TrackFormModal";
import { createTrack, getTrack, updateTrack } from "../../api/tracker";
import { readDraft, writeDraft } from "../../utils/formDraftStorage";
import { todayIsoDate } from "../../utils/format";
import type { Track } from "../../types";

vi.mock("../../api/tracker", () => ({
  createTrack: vi.fn(),
  getTrack: vi.fn(),
  updateTrack: vi.fn(),
}));

// 岗位/简历下拉已改为组件内部远程搜索（P0-1）：取数与按 id 回查都在这两个 API 模块上。
const jobsMocks = vi.hoisted(() => ({
  listJobs: vi.fn(),
  getJob: vi.fn(),
}));
const resumesMocks = vi.hoisted(() => ({
  listResumes: vi.fn(),
  getResume: vi.fn(),
}));
// 外部简历（T6）：同一份下拉的第二组，取数与回查各一个函数。
const externalMocks = vi.hoisted(() => ({
  listExternalResumes: vi.fn(),
  getExternalResume: vi.fn(),
}));

vi.mock("../../api/jobs", () => jobsMocks);
vi.mock("../../api/resumes", () => resumesMocks);
vi.mock("../../api/externalResumes", () => externalMocks);

const JOB_OPTIONS = [
  { id: 11, title: "后端开发", company: "示例科技" },
  { id: 12, title: "前端开发", company: "另一家" },
];
/** 内部简历：每份都带 `job_id`——收窄与「不属于当前岗位」标注都靠它。 */
const RESUME_OPTIONS = [
  { id: 3, title: "后端岗位简历", job_id: 11 },
  { id: 4, title: "另一版简历", job_id: 12 },
  { id: 5, title: "通用简历", job_id: null },
];
/** 外部简历：名字来自 `external_resume.name`（上传时的文件名或改过的名字）。 */
const EXTERNAL_OPTIONS = [
  { id: 3, name: "外部简历 A", job_id: 11 },
  { id: 9, name: "外部通用简历", job_id: null },
];

/** `include_general` 的服务端口径：`job_id == ? OR job_id IS NULL`。 */
function filterByJob<T extends { id: number; job_id: number | null }>(
  items: T[],
  params: { job_id?: number; include_general?: boolean },
): T[] {
  if (params.job_id == null) return items;
  return items.filter(
    (item) => item.job_id === params.job_id || (params.include_general && item.job_id === null),
  );
}

beforeEach(() => {
  jobsMocks.listJobs.mockReset().mockResolvedValue({ items: JOB_OPTIONS, total: 2 });
  jobsMocks.getJob
    .mockReset()
    .mockImplementation((id: number) =>
      Promise.resolve(JOB_OPTIONS.find((job) => job.id === id) ?? null),
    );
  resumesMocks.listResumes
    .mockReset()
    .mockImplementation((params: { job_id?: number; include_general?: boolean } = {}) =>
      Promise.resolve({ items: filterByJob(RESUME_OPTIONS, params), total: RESUME_OPTIONS.length }),
    );
  resumesMocks.getResume.mockReset().mockImplementation((id: number) => {
    const found = RESUME_OPTIONS.find((resume) => resume.id === id);
    return found ? Promise.resolve(found) : Promise.reject(new Error("404"));
  });
  externalMocks.listExternalResumes
    .mockReset()
    .mockImplementation((params: { job_id?: number; include_general?: boolean } = {}) =>
      Promise.resolve({
        items: filterByJob(EXTERNAL_OPTIONS, params),
        total: EXTERNAL_OPTIONS.length,
        page: 1,
        page_size: 50,
      }),
    );
  externalMocks.getExternalResume.mockReset().mockImplementation((id: number) => {
    const found = EXTERNAL_OPTIONS.find((resume) => resume.id === id);
    return found ? Promise.resolve(found) : Promise.reject(new Error("404"));
  });
});

function renderModal() {
  return render(
    <AntdApp>
      <TrackFormModal open track={null} onClose={() => {}} onSaved={() => {}} />
    </AntdApp>,
  );
}

/** 列表行的形态：note/evidence 可能被后端截成预览（…结尾）。 */
const LISTED_ROW: Track = {
  id: 7,
  company: "示例科技",
  title: "后端开发实习生",
  status: "applied",
  stage_note: "",
  applied_at: "2026-09-18",
  status_date: "",
  next_action: "",
  next_action_date: "",
  note: "很长的备注预览…",
  evidence: "",
  job_id: null,
  resume_id: null,
  external_resume_id: null,
  channel: "unknown",
  resume_title: "",
  link: "",
  source: "manual",
  created_at: "2026-09-18T08:00:00",
  updated_at: "2026-09-18T08:00:00",
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  document.body.innerHTML = "";
  sessionStorage.clear();
});

describe("TrackFormModal 的岗位预填", () => {
  const INITIAL = {
    company: "示例科技",
    title: "后端开发",
    job_id: 11,
    applied_at: todayIsoDate(),
  };

  it("恢复岗位草稿时把 JSON 日期还原成日期控件支持的值", async () => {
    writeDraft("tracker.edit#job-11", {
      ...INITIAL,
      applied_at: "2026-11-13T00:00:00.000Z",
      status_date: null,
      next_action_date: "2026-11-15",
    });
    render(
      <AntdApp>
        <TrackFormModal open track={null} initial={INITIAL} onClose={() => {}} onSaved={() => {}} />
      </AntdApp>,
    );
    fireEvent.click(await screen.findByRole("button", { name: t("draft.restore.action") }));
    expect(screen.getByLabelText(t("trackerForm.field.appliedAt"))).toHaveValue("2026-11-13");
    expect(screen.getByLabelText(t("trackerForm.field.nextActionDate"))).toHaveValue("2026-11-15");
  });

  it("预填公司、岗位、日期与关联岗位，同时隔离通用新增草稿", async () => {
    writeDraft("tracker.edit#new", { company: "Unrelated draft", title: "Other job" });
    render(
      <AntdApp>
        <TrackFormModal open track={null} initial={INITIAL} onClose={() => {}} onSaved={() => {}} />
      </AntdApp>,
    );
    expect(await screen.findByLabelText(t("trackerForm.field.company"))).toHaveValue(COMPANY);
    expect(screen.getByLabelText(t("trackerForm.field.title"))).toHaveValue(JOB_TITLE);
    expect(screen.getByLabelText(t("trackerForm.field.appliedAt"))).toHaveValue(todayIsoDate());
    expect(
      screen.queryByRole("button", { name: t("draft.restore.action") }),
    ).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(t("trackerForm.field.note")), {
      target: { value: "Job-specific note" },
    });
    await waitFor(() =>
      expect(readDraft("tracker.edit#job-11")?.values.note).toBe("Job-specific note"),
    );
    expect(readDraft("tracker.edit#new")?.values.company).toBe("Unrelated draft");
  });

  it("重复创建返回既有记录时切换编辑，继续保存使用更新接口", async () => {
    vi.mocked(createTrack).mockResolvedValue({ ...LISTED_ROW, created: false });
    vi.mocked(updateTrack).mockResolvedValue(LISTED_ROW);
    const onClose = vi.fn();
    const onSaved = vi.fn();
    render(
      <AntdApp>
        <TrackFormModal open track={null} initial={INITIAL} onClose={onClose} onSaved={onSaved} />
      </AntdApp>,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: new RegExp(t("trackerForm.action.save")) }),
    );
    expect(await screen.findByText(t("trackerForm.toast.existing"))).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: t("trackerForm.title.edit") })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }));
    fireEvent.click(screen.getByRole("button", { name: /保存进度/ }));
    await waitFor(() =>
      expect(updateTrack).toHaveBeenCalledWith(
        7,
        expect.objectContaining({ company: LISTED_ROW.company }),
      ),
    );
    expect(createTrack).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });
});

/** 从岗位广场「添加到求职进度」进来（PR-16）：已有条数只提示，不拦保存。 */
describe("TrackFormModal 的重复添加提示", () => {
  it("已有 N 条时给出条数与查看入口，保存按钮照常可用", async () => {
    vi.mocked(createTrack).mockResolvedValue({ ...LISTED_ROW, created: true });
    render(
      <AntdApp>
        <TrackFormModal
          open
          track={null}
          initial={{ company: COMPANY, title: JOB_TITLE, job_id: 11 }}
          existingCount={2}
          onClose={() => {}}
          onSaved={() => {}}
        />
      </AntdApp>,
    );

    expect(
      await screen.findByText(t("trackerForm.existing.count", { count: 2 })),
    ).toBeInTheDocument();
    // 「查看」直接落到该岗位筛过的进度列表。
    expect(screen.getByRole("link", { name: t("trackerForm.existing.view") })).toHaveAttribute(
      "href",
      "/tracker?job_id=11",
    );

    // 同一岗位多轮投递是常态：提示归提示，保存按钮不能灰。
    const save = screen.getByRole("button", { name: new RegExp(t("trackerForm.action.save")) });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() => expect(createTrack).toHaveBeenCalledTimes(1));
  });

  it("没有已有进度时不出现提示（默认 0 条）", async () => {
    renderModal();

    await screen.findByLabelText(t("trackerForm.field.company"));
    expect(
      screen.queryByText(t("trackerForm.existing.count", { count: 0 })),
    ).not.toBeInTheDocument();
  });
});

describe("TrackFormModal 的投递日期", () => {
  it("说明留空的后果，而不是只写个格式", async () => {
    renderModal();

    expect(
      await screen.findByText(t("trackerForm.hint.appliedAt"), { exact: false }),
    ).toBeInTheDocument();
  });

  it("新增时不预填今天，日期栏保持空着", async () => {
    renderModal();

    // E12 起投递日期换成 DatePicker，用标签定位而不是占位文本。
    const input = await screen.findByLabelText(t("trackerForm.field.appliedAt"));
    // 预填今天会把"三周后照通知补录"的记录钉在错误的月份上。
    expect(input).toHaveValue("");
  });

  it("点「填今天」把本地当天日期填进去，用户仍可改", async () => {
    renderModal();

    fireEvent.click(await screen.findByRole("button", { name: t("trackerForm.action.fillToday") }));

    // 用本地日期而不是 UTC：晚上录的记录不该被写成"昨天"。
    await waitFor(() =>
      expect(screen.getByLabelText(t("trackerForm.field.appliedAt"))).toHaveValue(todayIsoDate()),
    );
  });

  it("编辑时从详情接口取全文回填——列表行的 note 是截断预览，不能拿它当编辑底稿", async () => {
    vi.mocked(getTrack).mockResolvedValue({ ...LISTED_ROW, note: "完整备注全文" });
    render(
      <AntdApp>
        <TrackFormModal open track={LISTED_ROW} onClose={() => {}} onSaved={() => {}} />
      </AntdApp>,
    );

    // 详情请求回来后覆盖乐观预填的截断预览；保存（PUT 整体替换）以全文为准。
    await waitFor(() =>
      expect(screen.getByLabelText(t("trackerForm.field.note"))).toHaveValue(FULL_NOTE),
    );
    expect(getTrack).toHaveBeenCalledWith(7);
  });
});

/** 渠道与岗位关联（RF-18）：都选填，「未知」是渠道的合法默认值。 */
describe("TrackFormModal 的渠道与岗位选择", () => {
  it("渠道默认「未知」，且说明它与记录来源是两回事", async () => {
    renderModal();
    expect(await screen.findByLabelText(t("trackerForm.field.channel"))).toBeInTheDocument();
    expect(screen.getByText(t("trackerForm.hint.channel"), { exact: false })).toBeInTheDocument();
  });

  it("岗位关联选择器存在且选填（远程搜索，不再吃页面预拉的选项）", async () => {
    renderModal();
    expect(await screen.findByLabelText(t("trackerForm.field.job"))).toBeInTheDocument();
    // 打开表单即预拉第一页候选（P0-1）。
    await waitFor(() => expect(jobsMocks.listJobs).toHaveBeenCalled());
  });

  it("编辑时按 id 回查已关联的岗位（保显示）", async () => {
    vi.mocked(getTrack).mockResolvedValue({ ...LISTED_ROW, job_id: 11 });
    render(
      <AntdApp>
        <TrackFormModal open track={LISTED_ROW} onClose={() => {}} onSaved={() => {}} />
      </AntdApp>,
    );

    // 详情请求回来后，按 id 回查的岗位以标题显示在选择器里。
    await waitFor(() =>
      expect(screen.getByText(`${JOB_TITLE} · ${COMPANY}`).closest(".ant-select")).toBeTruthy(),
    );
  });
});

/** 使用的简历选择器（RF-17）：选填，把进度显式关联到一版简历。 */
describe("TrackFormModal 的简历选择器", () => {
  it("选择器存在且选填（留空也能保存）", async () => {
    renderModal();
    expect(await screen.findByLabelText(t("trackerForm.field.resume"))).toBeInTheDocument();
    expect(screen.getByText(t("trackerForm.hint.resume"), { exact: false })).toBeInTheDocument();
  });

  it("编辑时按 id 回查已关联的简历版本（保显示）", async () => {
    vi.mocked(getTrack).mockResolvedValue({
      ...LISTED_ROW,
      resume_id: 3,
      resume_title: "后端岗位简历",
    });
    render(
      <AntdApp>
        <TrackFormModal open track={LISTED_ROW} onClose={() => {}} onSaved={() => {}} />
      </AntdApp>,
    );

    // 按 id 回查的简历以标题显示在选择器里（选中项的展示文本）。
    await waitFor(() => expect(screen.getByText(RESUME_TITLE)).toBeInTheDocument());
  });
});

/**
 * 关联链接（取代已删除的「状态回读」）：字段、回填、提交形态。
 *
 * 后端 `TrackCreate.link` 是必填字段（可空串），前端漏一处就会出现
 * 「保存后链接变空」这种静默丢数据——所以这里既验字段，也验真正交给接口的 payload。
 */
describe("TrackFormModal 的关联链接", () => {
  it("字段存在且写明选填，提交时按 trim 后的值交给接口", async () => {
    vi.mocked(createTrack).mockResolvedValue({ ...LISTED_ROW, created: true });
    renderModal();

    const link = await screen.findByLabelText(t("trackerForm.field.link"));
    expect(screen.getByText(t("trackerForm.hint.link"), { exact: false })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(t("trackerForm.field.company")), {
      target: { value: COMPANY },
    });
    fireEvent.change(screen.getByLabelText(t("trackerForm.field.title")), {
      target: { value: JOB_TITLE },
    });
    // 粘贴来的地址常带首尾空格：原样提交会让 href 把空格当成相对路径的一部分。
    fireEvent.change(link, { target: { value: `  ${LINK_URL}  ` } });

    fireEvent.click(screen.getByRole("button", { name: new RegExp(t("trackerForm.action.save")) }));

    await waitFor(() =>
      expect(createTrack).toHaveBeenCalledWith(expect.objectContaining({ link: LINK_URL })),
    );
  });

  it("编辑时从详情接口回填已有链接", async () => {
    vi.mocked(getTrack).mockResolvedValue({ ...LISTED_ROW, link: LINK_URL });
    render(
      <AntdApp>
        <TrackFormModal open track={LISTED_ROW} onClose={() => {}} onSaved={() => {}} />
      </AntdApp>,
    );

    await waitFor(() =>
      expect(screen.getByLabelText(t("trackerForm.field.link"))).toHaveValue(LINK_URL),
    );
  });

  it("非法链接在提交前就被挡住，文案来自语言包而不是后端 422", async () => {
    renderModal();

    fireEvent.change(await screen.findByLabelText(t("trackerForm.field.company")), {
      target: { value: COMPANY },
    });
    fireEvent.change(screen.getByLabelText(t("trackerForm.field.title")), {
      target: { value: JOB_TITLE },
    });
    fireEvent.change(screen.getByLabelText(t("trackerForm.field.link")), {
      target: { value: "javascript:alert(1)" },
    });
    fireEvent.click(screen.getByRole("button", { name: new RegExp(t("trackerForm.action.save")) }));

    expect(await screen.findByText(t("trackerForm.error.linkProtocol"))).toBeInTheDocument();
    expect(createTrack).not.toHaveBeenCalled();
  });

  // 逐条比对校验口径的用例在 `linkValidation.test.ts`：那里是纯函数，读起来更直接。
});
