// SPDX-License-Identifier: Apache-2.0
/**
 * 从链接导入弹窗：多行批量（去重/非法行/取消）→ 逐链接状态 → 编辑勾选 → 视觉重抓待审阅
 * → 分批补详情（进度与失败）→ 导入与仅补空字段。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import type {
  FromUrlDetailsResult,
  FromUrlPreview,
  FromUrlRow,
  VisualResult,
} from "./importFromUrlApi";
import { ImportFromUrlModal } from "./ImportFromUrlModal";

const previewFromUrl = vi.fn();
const fetchRowDetails = vi.fn();
const commitFromUrl = vi.fn();
const recaptureVisual = vi.fn();

vi.mock("./importFromUrlApi", () => ({
  previewFromUrl: (...args: unknown[]) => previewFromUrl(...args),
  fetchRowDetails: (...args: unknown[]) => fetchRowDetails(...args),
  commitFromUrl: (...args: unknown[]) => commitFromUrl(...args),
  recaptureVisual: (...args: unknown[]) => recaptureVisual(...args),
}));

const URL = "https://jobs.example.com/campus/position";
// 后端返回的告警/错误是服务端文案，测试里作为**数据**（不是断言的界面文案）保存。
const WARNING = "这一页共 3 条，本次最多导入 2 条";
const FETCH_ERROR = "抓取超时（5 秒），页面可能太慢或需要登录";
const TITLE_A = "后端开发工程师";
const TITLE_B = "前端开发工程师";
const VISUAL_TITLE = "视觉识别出的岗位名称";
// 后端/模型给的失败原文按**数据**保存：断言用变量，避免新增中文断言行。
const VISUAL_ERROR = "模型不支持看图";

/** 列表页能填的字段都算 filled，详情类字段是 not_fetched（未抓详情）。 */
const BASE_STATES: FromUrlRow["field_states"] = {
  title: "filled",
  company: "filled",
  location: "filled",
  salary: "filled",
  job_type: "filled",
  status: "filled",
  posted_at: "filled",
  source_url: "filled",
  description: "not_fetched",
  requirements: "not_fetched",
  additional_info: "not_fetched",
};

function row(overrides: Partial<FromUrlRow> = {}): FromUrlRow {
  const detail = "https://jobs.example.com/campus/position/1";
  return {
    data: {
      title: TITLE_A,
      company: "示例科技",
      location: "北京",
      salary: "25-40K",
      job_type: "校招",
      status: "开放中",
      posted_at: "2026-10-30",
      source_url: detail,
    },
    detail_url: detail,
    summary: "后端开发工程师 示例科技 北京 25-40K",
    evidence: {},
    field_states: { ...BASE_STATES },
    detail_error: "",
    posted_at_raw: "",
    posted_at_inferred: false,
    job_type_inferred: true,
    jd_split: false,
    existing_job_id: null,
    ...overrides,
  };
}

function buildPreview(): FromUrlPreview {
  return {
    url: URL,
    engine: "http",
    method: "rules",
    fetched_on: "2026-11-11",
    total: 2,
    pages_requested: 1,
    pages_fetched: 1,
    truncated: false,
    stop_reason: "no_next",
    rows: [
      row(),
      row({
        data: {
          ...row().data,
          title: TITLE_B,
          company: "示例网络",
          location: "上海",
          salary: "20-35K",
        },
        detail_url: "https://jobs.example.com/campus/position/2",
        summary: "前端开发工程师 示例网络 上海 20-35K",
        existing_job_id: 7,
      }),
    ],
    warnings: [WARNING],
  };
}

function Harness({ onImported = vi.fn() }: { onImported?: () => void }) {
  return (
    <AntdApp>
      <ImportFromUrlModal open onClose={vi.fn()} onImported={onImported} />
    </AntdApp>
  );
}

function textarea(): HTMLTextAreaElement {
  return screen.getByPlaceholderText(t("jobsImport.form.urlPlaceholder")) as HTMLTextAreaElement;
}

function fillUrl(value = URL) {
  fireEvent.change(textarea(), { target: { value } });
}

async function fetchPreview() {
  render(<Harness />);
  fillUrl();
  fireEvent.click(screen.getByRole("button", { name: t("jobsImport.action.fetch") }));
  // 岗位名是表格里的 Input（可编辑），不是纯文本。
  await screen.findByDisplayValue(TITLE_A);
}

beforeEach(() => {
  previewFromUrl.mockReset();
  fetchRowDetails.mockReset();
  commitFromUrl.mockReset();
  recaptureVisual.mockReset();
  previewFromUrl.mockResolvedValue(buildPreview());
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("ImportFromUrlModal 预览", () => {
  it("allows explicit detail recapture after an automatic preview", async () => {
    await fetchPreview();
    fireEvent.click(screen.getByRole("button", { name: t("jobsImport.action.refetchDetail") }));
    await waitFor(() =>
      expect(previewFromUrl).toHaveBeenLastCalledWith(
        expect.objectContaining({ intent: "job_detail", pages: 1 }),
        expect.anything(),
      ),
    );
  });

  it("抓取后显示来源 URL、原文摘要、四态与已在库标记", async () => {
    await fetchPreview();
    expect(previewFromUrl).toHaveBeenCalledWith(
      expect.objectContaining({
        url: URL,
        engine: "auto",
        limit: 0,
        intent: "auto",
        pages: 1,
      }),
      expect.anything(),
    );
    // 原文摘要（防幻觉）与来源链接都在行里。
    expect(screen.getByText(row().summary)).toBeInTheDocument();
    expect(screen.getAllByText(/jobs\.example\.com\/campus\/position/).length).toBeGreaterThan(0);
    // 详情没抓：显示「待补详情」，不是「页面未提供」。
    expect(screen.getAllByText(t("jobsImport.tag.detailPending")).length).toBeGreaterThan(0);
    expect(screen.getByText(t("jobsImport.tag.existing"))).toBeInTheDocument();
    expect(screen.getByText(WARNING)).toBeInTheDocument();
    expect(screen.getByText(t("jobsImport.preview.total", { count: 2 }))).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: t("jobsImport.action.import", { count: 2 }) }),
    ).toBeEnabled();
  });

  it("编辑行内容后导入：提交的是编辑后的值", async () => {
    commitFromUrl.mockResolvedValue({ imported: 2, updated: 0, skipped: [], failed: [] });
    const onImported = vi.fn();
    render(<Harness onImported={onImported} />);
    fillUrl();
    fireEvent.click(screen.getByRole("button", { name: t("jobsImport.action.fetch") }));
    const titleInput = await screen.findByDisplayValue(TITLE_A);
    fireEvent.change(titleInput, { target: { value: "后端开发工程师（已改）" } });
    fireEvent.click(
      screen.getByRole("button", { name: t("jobsImport.action.import", { count: 2 }) }),
    );
    await waitFor(() => expect(commitFromUrl).toHaveBeenCalled());
    const [rowsArg, fillEmptyOnly] = commitFromUrl.mock.calls[0] as [FromUrlRow[], boolean];
    expect(rowsArg).toHaveLength(2);
    expect(rowsArg[0].data.title).toBe("后端开发工程师（已改）");
    expect(fillEmptyOnly).toBe(false);
    await waitFor(() => expect(onImported).toHaveBeenCalled());
  });

  it("取消勾选的行不会被导入", async () => {
    commitFromUrl.mockResolvedValue({ imported: 1, updated: 0, skipped: [], failed: [] });
    await fetchPreview();
    const checkboxes = screen.getAllByRole("checkbox");
    // 第 0 个是表头全选；取消第二行。
    fireEvent.click(checkboxes[2]);
    fireEvent.click(
      screen.getByRole("button", { name: t("jobsImport.action.import", { count: 1 }) }),
    );
    await waitFor(() => expect(commitFromUrl).toHaveBeenCalled());
    const [rowsArg] = commitFromUrl.mock.calls[0] as [FromUrlRow[]];
    expect(rowsArg).toHaveLength(1);
    expect(rowsArg[0].data.title).toBe(TITLE_A);
  });

  it("有已在库的行时可选「仅补空字段」并传给后端", async () => {
    commitFromUrl.mockResolvedValue({ imported: 0, updated: 1, skipped: [], failed: [] });
    await fetchPreview();
    fireEvent.click(screen.getByRole("radio", { name: t("jobsImport.merge.fillEmpty") }));
    fireEvent.click(
      screen.getByRole("button", { name: t("jobsImport.action.import", { count: 2 }) }),
    );
    await waitFor(() => expect(commitFromUrl).toHaveBeenCalled());
    expect(commitFromUrl.mock.calls[0][1]).toBe(true);
  });
});

describe("ImportFromUrlModal 多链接批量（#17A/B）", () => {
  it("一行一个链接：两条链接各发一次请求，重复行只跑一次并标「重复」", async () => {
    previewFromUrl.mockImplementation((payload: { url: string }) =>
      Promise.resolve({ ...buildPreview(), url: payload.url }),
    );
    render(<Harness />);
    fillUrl(
      [
        "https://a.example.com/j/1?utm_source=x",
        "https://b.example.com/j/2",
        "https://A.example.com/j/1#top",
      ].join("\n"),
    );
    fireEvent.click(screen.getByRole("button", { name: t("jobsImport.action.fetch") }));
    await waitFor(() => expect(previewFromUrl).toHaveBeenCalledTimes(2));
    // 第 3 行与第 1 行归一化后相同：标「重复」并说明和第几行重了。
    expect(await screen.findByText(t("jobsImport.batch.status.duplicate"))).toBeInTheDocument();
    expect(screen.getByText(t("jobsImport.batch.duplicateOf", { line: 1 }))).toBeInTheDocument();
  });

  it("输入期就标出非法行（不用先点抓取）", async () => {
    render(<Harness />);
    fillUrl(`${URL}\nftp://a.example.com/x`);
    expect(
      await screen.findByText(t("jobsImport.error.lineUnsupported", { line: 2 })),
    ).toBeInTheDocument();
    expect(previewFromUrl).not.toHaveBeenCalled();
  });

  it("非法行给出行号与原因，合法行继续跑", async () => {
    render(<Harness />);
    fillUrl(`${URL}\n这不是链接`);
    fireEvent.click(screen.getByRole("button", { name: t("jobsImport.action.fetch") }));
    await screen.findByDisplayValue(TITLE_A);
    expect(previewFromUrl).toHaveBeenCalledTimes(1);
    expect(screen.getByText(t("jobsImport.error.lineInvalid", { line: 2 }))).toBeInTheDocument();
  });

  it("全是非法行时不发请求，提示在输入区并聚焦输入框", async () => {
    render(<Harness />);
    fillUrl("这不是链接");
    fireEvent.click(screen.getByRole("button", { name: t("jobsImport.action.fetch") }));
    expect(await screen.findByText(t("jobsImport.error.enterAtLeastOne"))).toBeInTheDocument();
    expect(previewFromUrl).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(textarea());
  });

  it("停止抓取：等待中的链接标「已取消」", async () => {
    previewFromUrl.mockImplementation(() => new Promise(() => {}));
    render(<Harness />);
    fillUrl(["https://a.example.com/j/1", "https://b.example.com/j/2"].join("\n"));
    fireEvent.click(screen.getByRole("button", { name: t("jobsImport.action.fetch") }));
    await waitFor(() => expect(previewFromUrl).toHaveBeenCalledTimes(2));
    // 页脚与列表里各有一枚「停止抓取」，点页脚那枚（常驻可见）。
    fireEvent.click(screen.getAllByRole("button", { name: t("jobsImport.batch.cancel") })[0]);
    expect(
      (await screen.findAllByText(t("jobsImport.progress.batchCancelled", { count: 2 }))).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText(t("jobsImport.batch.status.cancelled")).length).toBe(2);
  });

  it("单链接成功时不出现逐链接进度面板（与改动前一致）", async () => {
    await fetchPreview();
    expect(screen.queryByText(t("jobsImport.batch.title"))).toBeNull();
  });
});

describe("ImportFromUrlModal 视觉重抓（#17C）", () => {
  const visualResult: VisualResult = {
    row: row({ data: { ...row().data, title: VISUAL_TITLE } }),
    method: "visual",
    image: { width: 1280, height: 1600, bytes: 412345 },
    model: "deepseek-flash",
    warnings: [],
  };

  it("点按钮先说明截图会发给模型，确认后才发请求；应用后才覆盖草稿", async () => {
    recaptureVisual.mockResolvedValue(visualResult);
    await fetchPreview();
    fireEvent.click(screen.getAllByRole("button", { name: t("jobsImport.visual.action") })[0]);
    // 说明文字在确认层里，且此时还没有任何请求。
    expect(await screen.findByText(t("jobsImport.visual.confirm"))).toBeInTheDocument();
    expect(recaptureVisual).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: t("jobsImport.visual.send") }));
    await waitFor(() => expect(recaptureVisual).toHaveBeenCalledTimes(1));
    expect(recaptureVisual.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        url: "https://jobs.example.com/campus/position/1",
        engine: "auto",
      }),
    );
    // 待审阅：显示识别结果，草稿还没变。
    expect(await screen.findByText(t("jobsImport.visual.reviewTitle"))).toBeInTheDocument();
    expect(screen.getByText(VISUAL_TITLE)).toBeInTheDocument();
    expect(screen.getByDisplayValue(TITLE_A)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: t("jobsImport.visual.apply") }));
    await screen.findByDisplayValue(VISUAL_TITLE);
    // 审阅面板收起，草稿已经是视觉值。
    expect(screen.queryByText(t("jobsImport.visual.reviewTitle"))).toBeNull();
  });

  it("放弃视觉结果时保留原文字结果", async () => {
    recaptureVisual.mockResolvedValue(visualResult);
    await fetchPreview();
    fireEvent.click(screen.getAllByRole("button", { name: t("jobsImport.visual.action") })[0]);
    fireEvent.click(await screen.findByRole("button", { name: t("jobsImport.visual.send") }));
    await screen.findByText(t("jobsImport.visual.reviewTitle"));
    fireEvent.click(screen.getByRole("button", { name: t("jobsImport.visual.discard") }));
    await waitFor(() => expect(screen.queryByText(t("jobsImport.visual.reviewTitle"))).toBeNull());
    expect(screen.getByDisplayValue(TITLE_A)).toBeInTheDocument();
  });

  it("视觉重抓失败时显示失败原因", async () => {
    recaptureVisual.mockRejectedValue(new Error(VISUAL_ERROR));
    await fetchPreview();
    fireEvent.click(screen.getAllByRole("button", { name: t("jobsImport.visual.action") })[0]);
    fireEvent.click(await screen.findByRole("button", { name: t("jobsImport.visual.send") }));
    expect(await screen.findByText(VISUAL_ERROR)).toBeInTheDocument();
    expect(screen.queryByText(t("jobsImport.visual.reviewTitle"))).toBeNull();
  });
});

describe("ImportFromUrlModal 补详情", () => {
  it("分批补齐详情：成功行显示已区分职责/要求，失败行显示原因", async () => {
    commitFromUrl.mockResolvedValue({ imported: 2, updated: 0, skipped: [], failed: [] });
    const failedStates = {
      ...row().field_states,
      description: "fetch_failed" as const,
      requirements: "fetch_failed" as const,
      additional_info: "fetch_failed" as const,
    };
    const updated: FromUrlDetailsResult = {
      rows: [
        row({
          field_states: {
            ...row().field_states,
            description: "filled",
            requirements: "filled",
            additional_info: "not_on_page",
          },
          jd_split: true,
        }),
        row({
          detail_url: "https://jobs.example.com/campus/position/2",
          field_states: failedStates,
          detail_error: "这个详情页打不开",
        }),
      ],
      warnings: [],
    };
    fetchRowDetails.mockResolvedValue(updated);
    await fetchPreview();
    fireEvent.click(
      screen.getByRole("button", { name: t("jobsImport.action.fetchDetails", { count: 2 }) }),
    );
    await waitFor(() => expect(fetchRowDetails).toHaveBeenCalled());
    // 一批 ≤5 条：2 条一次请求，且带上来源页。
    expect((fetchRowDetails.mock.calls[0][0] as FromUrlRow[]).length).toBe(2);
    expect(fetchRowDetails.mock.calls[0][2]).toBe(URL);
    expect(await screen.findByText(t("jobsImport.tag.jdSplit"))).toBeInTheDocument();
    expect(await screen.findByText(t("jobsImport.tag.detailFailed"))).toBeInTheDocument();
    expect(
      await screen.findByText(t("jobsImport.toast.detailFailed", { count: 1 })),
    ).toBeInTheDocument();
  });

  it("没有待补详情的行时按钮不可点", async () => {
    previewFromUrl.mockResolvedValue({
      ...buildPreview(),
      rows: [
        row({
          field_states: {
            ...row().field_states,
            description: "filled",
            requirements: "filled",
            additional_info: "not_on_page",
          },
        }),
      ],
      total: 1,
    });
    await fetchPreview();
    expect(
      screen.getByRole("button", { name: t("jobsImport.action.fetchDetails", { count: 0 }) }),
    ).toBeDisabled();
  });
});

describe("ImportFromUrlModal 错误与条数", () => {
  it("抓取失败时显示后端给的原因", async () => {
    previewFromUrl.mockRejectedValue(new Error(FETCH_ERROR));
    render(<Harness />);
    fillUrl();
    fireEvent.click(screen.getByRole("button", { name: t("jobsImport.action.fetch") }));
    expect(await screen.findByText(FETCH_ERROR)).toBeInTheDocument();
    expect(await screen.findByText(t("jobsImport.batch.status.failed"))).toBeInTheDocument();
  });

  it("填了条数就把它传给后端（不预设条数）", async () => {
    render(<Harness />);
    fillUrl();
    fireEvent.change(screen.getAllByRole("spinbutton")[0], { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: t("jobsImport.action.fetch") }));
    await waitFor(() => expect(previewFromUrl).toHaveBeenCalledTimes(1));
    expect(previewFromUrl.mock.calls[0][0].limit).toBe(10);
  });

  it("未填写链接时不发请求并给出提示", async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: t("jobsImport.action.fetch") }));
    expect(await screen.findByText(t("jobsImport.error.enterAtLeastOne"))).toBeInTheDocument();
    expect(previewFromUrl).not.toHaveBeenCalled();
  });
});

describe("ImportFromUrlModal 分页（#16 收尾）", () => {
  it("抓取页数默认 1，改成 3 后传给后端", async () => {
    render(<Harness />);
    fillUrl();
    const spinbuttons = screen.getAllByRole("spinbutton");
    // 第 0 个是导入条数，第 1 个是抓取页数。
    fireEvent.change(spinbuttons[1], { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: t("jobsImport.action.fetch") }));
    await waitFor(() => expect(previewFromUrl).toHaveBeenCalledTimes(1));
    expect(previewFromUrl.mock.calls[0][0].pages).toBe(3);
  });

  it("多页结果如实显示「共抓取 N/M 页」，达到页数上限时给出截断提示", async () => {
    previewFromUrl.mockResolvedValue({
      ...buildPreview(),
      pages_requested: 2,
      pages_fetched: 2,
      truncated: true,
      stop_reason: "limit",
    });
    await fetchPreview();
    expect(
      screen.getByText(t("jobsImport.preview.pages", { fetched: 2, requested: 2 })),
    ).toBeInTheDocument();
    expect(
      screen.getByText(t("jobsImport.notice.truncatedLimit", { fetched: 2, requested: 2 })),
    ).toBeInTheDocument();
  });

  it("第 2 页抓取失败时说明已保留前 1 页", async () => {
    previewFromUrl.mockResolvedValue({
      ...buildPreview(),
      pages_requested: 2,
      pages_fetched: 1,
      truncated: true,
      stop_reason: "http_error",
      warnings: ["抓取第 2 页失败，已保留前 1 页：页面返回 HTTP 500，抓不到内容"],
    });
    await fetchPreview();
    expect(
      screen.getByText(t("jobsImport.notice.truncatedHttpError", { fetched: 1 })),
    ).toBeInTheDocument();
    // 第一页的行仍然在（不整体回滚）。
    expect(screen.getByDisplayValue(TITLE_A)).toBeInTheDocument();
  });
});
