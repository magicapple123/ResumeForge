// SPDX-License-Identifier: Apache-2.0
/**
 * 「应用视觉结果」的落地回归（#17C）。
 *
 * 为什么单独一个文件：`ImportFromUrlModal.test.tsx` 已贴着 500 行预算，而这里要守住的是
 * **真实响应形状**——`/visual` 返回的是整行 `{row:{data,field_states,...},method,image,...}`，
 * 且 `row.data` 里**只出现识别到的字段**（没识别到的 `posted_at` / `requirements` 干脆没有键），
 * `field_states` 还带着 `origin_source` 这种不属于 `data` 的键。
 *
 * 用简化假数据（每个字段都有值、四态全是 filled）测不出这类边界：一旦有人把整份 `row`
 * 当成 `data` 传下去，`field_states` 会被当成字段名写进草稿，表格那一格既不是识别值
 * 也不像「页面未提供」。所以固定用 2026-12-03 对
 * `https://job-boards.greenhouse.io/anthropic/jobs/5456619008` 实抓的响应体。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import type { FromUrlPreview, FromUrlRow, VisualResult } from "./importFromUrlApi";
import { ImportFromUrlModal } from "./ImportFromUrlModal";
import { applyJobUrlImportResult, resetJobUrlImportState } from "./jobUrlImportStore";
import { urlImportTaskStub } from "../../test/urlImportTaskHarness";
import { visualFieldsOf } from "./useUrlImportBatch";

const previewFromUrl = vi.fn();
const fetchRowDetails = vi.fn();
const commitFromUrl = vi.fn();
const recaptureVisual = vi.fn();

/** 抓取现在是服务端任务：替身逐条调预览接口，抓完把结果派发回结果登记台。 */
const taskMocks = vi.hoisted(() => ({
  startAiTask: vi.fn(),
  attachAiTaskUi: vi.fn(() => () => {}),
  cancelAiTaskEntry: vi.fn(),
}));

vi.mock("../../utils/aiTaskEntry", () => taskMocks);

vi.mock("./importFromUrlApi", () => ({
  previewFromUrl: (...args: unknown[]) => previewFromUrl(...args),
  fetchRowDetails: (...args: unknown[]) => fetchRowDetails(...args),
  commitFromUrl: (...args: unknown[]) => commitFromUrl(...args),
  recaptureVisual: (...args: unknown[]) => recaptureVisual(...args),
}));

const JOB_URL = "https://job-boards.greenhouse.io/anthropic/jobs/5456619008";
/** rules 路径抓到的原文字结果：只有标题与描述，其余「页面未提供」。 */
const PREVIEW_TITLE = "3P Revenue Accounting & Operations";
const VISUAL_TITLE = "3P Revenue Accounting & Reporting";
const VISUAL_COMPANY = "Anthropic";
const VISUAL_LOCATION = "San Francisco, CA | Seattle, WA";
const VISUAL_SALARY = "$190,000 - $230,000 USD";
const VISUAL_JOB_TYPE = "社招"; // i18n-ok: 岗位类型是落库的协议值
/** 真实响应里的职责正文（节选原文前两行，形状与全量一致）。 */
const VISUAL_DESCRIPTION =
  "Lead the revenue close for cloud service provider Marketplace within a listed company timeline.";

function previewRow(): FromUrlRow {
  return {
    data: {
      title: PREVIEW_TITLE,
      company: "",
      location: "",
      salary: "",
      job_type: "其他", // i18n-ok: 岗位类型是落库的协议值（推断前的默认值）
      status: "开放中", // i18n-ok: 岗位状态是落库的协议值
      posted_at: "",
      source_url: JOB_URL,
      description: VISUAL_DESCRIPTION,
    },
    detail_url: JOB_URL,
    summary: PREVIEW_TITLE,
    evidence: {},
    field_states: {
      title: "filled",
      company: "not_on_page",
      location: "not_on_page",
      salary: "not_on_page",
      job_type: "filled",
      status: "filled",
      posted_at: "not_on_page",
      source_url: "filled",
      description: "filled",
      requirements: "not_on_page",
      additional_info: "not_on_page",
    },
    detail_error: "",
    posted_at_raw: "",
    posted_at_inferred: false,
    job_type_inferred: false,
    jd_split: false,
    existing_job_id: null,
  };
}

/**
 * `/visual` 的真实响应（curl 实抓，2026-12-03，HTTP 200 / 13.9s / deepseek-flash）。
 *
 * 注意形状而不是文案：`data` 里没有 `posted_at` / `requirements` / `additional_info`，
 * `field_states` 里却有它们（外加 `origin_source`）。
 */
function visualResult(): VisualResult {
  return {
    row: {
      data: {
        title: VISUAL_TITLE,
        company: VISUAL_COMPANY,
        location: VISUAL_LOCATION,
        salary: VISUAL_SALARY,
        job_type: VISUAL_JOB_TYPE,
        status: "开放中", // i18n-ok: 岗位状态是落库的协议值
        source_url: JOB_URL,
        description: VISUAL_DESCRIPTION,
      },
      detail_url: JOB_URL,
      summary: `Back to jobs ${VISUAL_TITLE} San Francisco`,
      evidence: {},
      field_states: {
        title: "filled",
        company: "filled",
        location: "filled",
        salary: "filled",
        job_type: "filled",
        status: "filled",
        source_url: "filled",
        posted_at: "not_on_page",
        description: "filled",
        requirements: "not_on_page",
        additional_info: "not_on_page",
        origin_source: "not_on_page",
      },
      detail_error: "",
      posted_at_raw: "",
      posted_at_inferred: false,
      job_type_inferred: false,
      jd_split: false,
      existing_job_id: null,
    },
    method: "visual",
    image: { width: 900, height: 1600, bytes: 352776 },
    model: "deepseek-flash",
    warnings: [],
  };
}

function preview(): FromUrlPreview {
  return {
    url: JOB_URL,
    engine: "browser",
    method: "rules",
    fetched_on: "2026-12-03",
    total: 1,
    pages_requested: 1,
    pages_fetched: 1,
    truncated: false,
    stop_reason: "no_next",
    rows: [previewRow()],
    warnings: [],
  };
}

function renderModal() {
  return render(
    <MemoryRouter>
      <AntdApp>
        <ImportFromUrlModal open onClose={vi.fn()} onImported={vi.fn()} />
      </AntdApp>
    </MemoryRouter>,
  );
}

/** 抓一次链接，等结果列表出现（标题是可编辑输入框，按值找），并展开这一行的详情区。 */
async function fetchPreview() {
  renderModal();
  fireEvent.change(screen.getByPlaceholderText(t("jobsImport.form.urlPlaceholder")), {
    target: { value: JOB_URL },
  });
  fireEvent.click(screen.getByRole("button", { name: t("jobsImport.action.fetch") }));
  await screen.findByDisplayValue(PREVIEW_TITLE);
  // #7：地点/薪资/发布时间/来源/摘要都在展开区里，首层只放岗位名与公司。
  fireEvent.click(screen.getByRole("button", { name: t("jobsImport.action.expand") }));
}

/** 走完「视觉重抓 → 确认发送 → 审阅面板出现」，停在待审阅态。 */
async function openReview() {
  fireEvent.click(screen.getByRole("button", { name: t("jobsImport.visual.action") }));
  fireEvent.click(await screen.findByRole("button", { name: t("jobsImport.visual.send") }));
  await screen.findByText(t("jobsImport.visual.reviewTitle"));
}

beforeEach(() => {
  previewFromUrl.mockReset().mockResolvedValue(preview());
  fetchRowDetails.mockReset();
  commitFromUrl.mockReset();
  recaptureVisual.mockReset().mockResolvedValue(visualResult());
  taskMocks.startAiTask.mockReset();
  taskMocks.startAiTask.mockImplementation(
    urlImportTaskStub(previewFromUrl, applyJobUrlImportResult),
  );
  resetJobUrlImportState();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("应用视觉结果（真实响应形状）", () => {
  it("公司/地点/薪资/岗位类型/岗位描述变成识别值，标题不被清空，发布时间照旧未提供", async () => {
    await fetchPreview();
    // 应用前：四格「页面未提供」，标题是原文字结果。
    expect(screen.getAllByText(t("jobsImport.state.notOnPage"))).toHaveLength(4);

    await openReview();
    fireEvent.click(screen.getByRole("button", { name: t("jobsImport.visual.apply") }));

    // 值真的落进了草稿（不是"被清空"）：四格都变成识别值。
    await screen.findByDisplayValue(VISUAL_COMPANY);
    expect(screen.getByDisplayValue(VISUAL_LOCATION)).toBeInTheDocument();
    expect(screen.getByDisplayValue(VISUAL_SALARY)).toBeInTheDocument();
    // 标题用的是视觉识别到的那条，**不是**空串。
    expect(screen.getByDisplayValue(VISUAL_TITLE)).toBeInTheDocument();
    expect(screen.queryByDisplayValue(PREVIEW_TITLE)).toBeNull();

    // 视觉没认出发布时间：这一格如实保持「页面未提供」，其余三格已不再是未提供。
    expect(screen.getAllByText(t("jobsImport.state.notOnPage"))).toHaveLength(1);

    // 面板关掉后仍看得出哪几格是视觉结果（首层两格 + 展开区里识别到值的五格）。
    expect(screen.getAllByText(t("jobsImport.tag.visualFilled"))).toHaveLength(7);

    // 岗位类型与岗位描述没有独立列，只能从提交给后端的行里验证。
    commitFromUrl.mockResolvedValue({ imported: 1, updated: 0, skipped: [], failed: [] });
    fireEvent.click(
      screen.getByRole("button", { name: t("jobsImport.action.import", { count: 1 }) }),
    );
    await waitFor(() => expect(commitFromUrl).toHaveBeenCalledOnce());
    const [rows] = commitFromUrl.mock.calls[0] as [FromUrlRow[]];
    expect(rows).toHaveLength(1);
    expect(rows[0].data.title).toBe(VISUAL_TITLE);
    expect(rows[0].data.job_type).toBe(VISUAL_JOB_TYPE);
    expect(rows[0].data.description).toBe(VISUAL_DESCRIPTION);
    expect(rows[0].field_states.job_type).toBe("filled");
    expect(rows[0].field_states.company).toBe("filled");
    // 没识别到的字段既不写值、也不改四态（发布时间仍是"页面没有"）。
    expect(rows[0].data.posted_at).toBe("");
    expect(rows[0].field_states.posted_at).toBe("not_on_page");
    // 界面标记不能跟着提交（后端行模型严格校验，多一个键整批 422）。
    expect(rows[0]).not.toHaveProperty("visual_fields");
    expect(rows[0]).not.toHaveProperty("key");
  });

  it("放弃视觉结果：草稿一格都不动，也不留标记", async () => {
    await fetchPreview();
    await openReview();
    fireEvent.click(screen.getByRole("button", { name: t("jobsImport.visual.discard") }));

    await waitFor(() => expect(screen.queryByText(t("jobsImport.visual.reviewTitle"))).toBeNull());
    expect(screen.getByDisplayValue(PREVIEW_TITLE)).toBeInTheDocument();
    expect(screen.getAllByText(t("jobsImport.state.notOnPage"))).toHaveLength(4);
    expect(screen.queryByText(t("jobsImport.tag.visualFilled"))).toBeNull();
  });

  it("手改某格后该格的「视觉结果」标记消失（它不再是被识别填的值）", async () => {
    await fetchPreview();
    await openReview();
    fireEvent.click(screen.getByRole("button", { name: t("jobsImport.visual.apply") }));
    await screen.findByDisplayValue(VISUAL_COMPANY);
    expect(screen.getAllByText(t("jobsImport.tag.visualFilled"))).toHaveLength(7);

    fireEvent.change(screen.getByDisplayValue(VISUAL_COMPANY), {
      target: { value: "Anthropic PBC" },
    });
    expect(screen.getAllByText(t("jobsImport.tag.visualFilled"))).toHaveLength(6);
  });
});

describe("visualFieldsOf：把整份 row 传进来也不会污染草稿", () => {
  it("取 row.data，而不是把 data/field_states 当成字段名", () => {
    const fields = visualFieldsOf(visualResult().row);
    expect(fields.company).toBe(VISUAL_COMPANY);
    expect(fields).not.toHaveProperty("data");
    expect(fields).not.toHaveProperty("field_states");
    expect(fields).not.toHaveProperty("detail_url");
  });

  it("空串、纯空白、非字符串与未知键一律不进草稿", () => {
    const fields = visualFieldsOf({
      title: "   ",
      company: "",
      salary: 120000,
      posted_at: null,
      origin_source: "采集",
      location: " 上海 ",
    });
    expect(fields).toEqual({ location: "上海" });
  });

  it("入参不是对象时安全返回空（不抛错、不清空行）", () => {
    expect(visualFieldsOf(undefined)).toEqual({});
    expect(visualFieldsOf(null)).toEqual({});
    expect(visualFieldsOf("nope")).toEqual({});
  });
});
