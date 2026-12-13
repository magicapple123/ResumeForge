// SPDX-License-Identifier: Apache-2.0
/**
 * 多来源视觉重抓的归属回归（#8）。
 *
 * 事故形态（2026-12-04 实机，`import-reference-batch.png`）：粘贴两条真实来源后点重抓，
 * 结果面板把 A 的岗位显示成 B 的字段，甚至把"整段多行输入"当成 URL 去抓。
 *
 * 这里用受控 Promise 固定住五种时序：乱序返回、同一行重复请求、移除行、换批晚到、
 * 以及"请求发出后用户改过某格"时的应用保护。真实请求的整链路由主代理实机验收，
 * 单测只负责证明这些边界不会互相串。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import type { FromUrlPreview, FromUrlRow, VisualResult } from "./importFromUrlApi";
import { ImportFromUrlModal } from "./ImportFromUrlModal";
import type { EditableRow } from "./ImportFromUrlPreviewTable";
import { applyJobUrlImportResult, resetJobUrlImportState } from "./jobUrlImportStore";
import { resolveRowSource } from "./importRowSource";
import type { RunnerItem } from "./importUrlQueue";
import { mergeVisualReview, visualFieldsOf } from "./useUrlImportBatch";
import type { VisualReview } from "./useVisualRecapture";
import { urlImportTaskStub } from "../../test/urlImportTaskHarness";

const previewFromUrl = vi.fn();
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
  fetchRowDetails: vi.fn(),
  commitFromUrl: vi.fn(),
  recaptureVisual: (...args: unknown[]) => recaptureVisual(...args),
}));

const SOURCE_A = "https://a.example.com/j/1";
const SOURCE_B = "https://b.example.com/j/2";
const TITLE_A = "Backend Engineer";
const TITLE_B = "Frontend Engineer";
const COMPANY = "Example Corp";
const COMPANY_EDITED = "My Own Company";
const VISUAL_A = "Backend Engineer II";
const VISUAL_B = "Frontend Engineer II";
const VISUAL_COMPANY = "Visual Corp";

function rowOf(title: string, url: string): FromUrlRow {
  return {
    data: {
      title,
      company: COMPANY,
      location: "",
      salary: "",
      job_type: "社招", // i18n-ok: 岗位类型是落库的协议值
      status: "开放中", // i18n-ok: 岗位状态是落库的协议值
      posted_at: "",
      source_url: url,
      description: "",
    },
    detail_url: url,
    summary: `${title} ${COMPANY}`,
    evidence: {},
    field_states: {
      title: "filled",
      company: "filled",
      location: "not_on_page",
      salary: "not_on_page",
      job_type: "filled",
      status: "filled",
      posted_at: "not_on_page",
      source_url: "filled",
      description: "not_fetched",
      requirements: "not_fetched",
      additional_info: "not_fetched",
    },
    detail_error: "",
    posted_at_raw: "",
    posted_at_inferred: false,
    job_type_inferred: false,
    jd_split: false,
    existing_job_id: null,
  };
}

function previewFor(payload: { url: string }): FromUrlPreview {
  const title = payload.url === SOURCE_B ? TITLE_B : TITLE_A;
  return {
    url: payload.url,
    engine: "http",
    method: "rules",
    fetched_on: "2026-12-04",
    total: 1,
    pages_requested: 1,
    pages_fetched: 1,
    truncated: false,
    stop_reason: "no_next",
    rows: [rowOf(title, payload.url)],
    warnings: [],
  };
}

function visualResult(title: string, company = VISUAL_COMPANY): VisualResult {
  const base = rowOf(title, SOURCE_A);
  return {
    row: { ...base, data: { ...base.data, title, company } },
    method: "visual",
    image: { width: 900, height: 1600, bytes: 204800 },
    model: "deepseek-flash",
    warnings: [],
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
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

function textarea(): HTMLTextAreaElement {
  return screen.getByPlaceholderText(t("jobsImport.form.urlPlaceholder")) as HTMLTextAreaElement;
}

/** 抓取给定链接，等结果列表出现。 */
async function fetchSources(...urls: string[]) {
  renderModal();
  fireEvent.change(textarea(), { target: { value: urls.join("\n") } });
  fireEvent.click(screen.getByRole("button", { name: t("jobsImport.action.fetch") }));
  for (const url of urls) {
    await waitFor(() => expect(rowsOf(url)).toBeTruthy());
  }
}

/** 按输入顺序取某条来源的行（行按批次 + 来源项 + 行序号排序，A 在 B 前面）。 */
function rowsOf(url: string): HTMLElement {
  const container = document.querySelector(".jobs-import-results") as HTMLElement | null;
  const index = url === SOURCE_B ? 1 : 0;
  const found = container?.querySelectorAll<HTMLElement>(".jobs-import-result")[index];
  if (!found) throw new Error(`row not found for ${url}`);
  return found;
}

/** 点某一行的「视觉重抓」并在确认层里同意发送截图。 */
async function requestVisual(url: string) {
  const row = rowsOf(url);
  fireEvent.click(within(row).getByRole("button", { name: t("jobsImport.visual.action") }));
  // 上一行的确认层可能还在收拢动画里：取最后打开的那一个，别点到别人的。
  const sendButtons = await screen.findAllByRole("button", { name: t("jobsImport.visual.send") });
  fireEvent.click(sendButtons[sendButtons.length - 1]);
}

function reviewCards(): HTMLElement[] {
  return screen.queryAllByLabelText(t("jobsImport.visual.reviewTitle"));
}

beforeEach(() => {
  previewFromUrl
    .mockReset()
    .mockImplementation((payload: { url: string }) => Promise.resolve(previewFor(payload)));
  recaptureVisual.mockReset();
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

describe("多来源视觉重抓的归属（#8）", () => {
  it("两条来源各发各的请求：乱序返回也各自待审阅，不互相覆盖", async () => {
    const first = deferred<VisualResult>();
    const second = deferred<VisualResult>();
    recaptureVisual.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    await fetchSources(SOURCE_A, SOURCE_B);

    await requestVisual(SOURCE_A);
    await requestVisual(SOURCE_B);
    await waitFor(() => expect(recaptureVisual).toHaveBeenCalledTimes(2));
    // 每次只发**这一行自己的**地址，不是整段多行输入。
    expect(recaptureVisual.mock.calls[0][0]).toMatchObject({ url: SOURCE_A });
    expect(recaptureVisual.mock.calls[1][0]).toMatchObject({ url: SOURCE_B });

    // 后发的先回：两条都留在待审阅里，各显示自己的岗位与来源。
    second.resolve(visualResult(VISUAL_B));
    await screen.findByText(VISUAL_B);
    first.resolve(visualResult(VISUAL_A));

    await waitFor(() => expect(reviewCards()).toHaveLength(2));
    expect(screen.getByText(VISUAL_A)).toBeInTheDocument();
    // 两张卡各自写着"这是哪个岗位"（标题在卡片标签与差异列里各出现一次）。
    expect(screen.getAllByText(TITLE_A).length).toBeGreaterThan(0);
    expect(screen.getAllByText(TITLE_B).length).toBeGreaterThan(0);
    expect(screen.getAllByText(SOURCE_A).length).toBeGreaterThan(0);
    expect(screen.getAllByText(SOURCE_B).length).toBeGreaterThan(0);

    // 只应用 B 那张：A 的草稿逐字段保持不变，A 仍在待审阅。
    // 卡片按岗位名找（乱序返回时它们的顺序就是返回顺序，不是点击顺序）。
    const cardOf = (title: string) =>
      reviewCards().find((card) => within(card).queryAllByText(title).length > 0);
    const cardB = cardOf(TITLE_B) as HTMLElement;
    fireEvent.click(within(cardB).getByRole("button", { name: t("jobsImport.visual.apply") }));
    await waitFor(() => expect(reviewCards()).toHaveLength(1));
    expect(rowsOf(SOURCE_A)).toBeTruthy();
    expect(within(rowsOf(SOURCE_A)).getByDisplayValue(COMPANY)).toBeInTheDocument();
    expect(within(rowsOf(SOURCE_B)).getByDisplayValue(VISUAL_COMPANY)).toBeInTheDocument();
  });

  it("同一行重复请求：只认最新那次的结果", async () => {
    const older = deferred<VisualResult>();
    const newer = deferred<VisualResult>();
    recaptureVisual.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    await fetchSources(SOURCE_A);

    await requestVisual(SOURCE_A);
    await waitFor(() => expect(recaptureVisual).toHaveBeenCalledTimes(1));
    await requestVisual(SOURCE_A);
    await waitFor(() => expect(recaptureVisual).toHaveBeenCalledTimes(2));

    newer.resolve(visualResult(VISUAL_A));
    await screen.findByText(VISUAL_A);
    older.resolve(visualResult("Outdated Title"));

    await waitFor(() => expect(reviewCards()).toHaveLength(1));
    expect(screen.queryByText("Outdated Title")).toBeNull();
    expect(screen.getByText(VISUAL_A)).toBeInTheDocument();
  });

  it("移除这一行后它的待审阅一起消失", async () => {
    recaptureVisual.mockResolvedValue(visualResult(VISUAL_A));
    await fetchSources(SOURCE_A);
    await requestVisual(SOURCE_A);
    await waitFor(() => expect(reviewCards()).toHaveLength(1));

    fireEvent.click(
      within(rowsOf(SOURCE_A)).getByRole("button", { name: t("jobsImport.action.remove") }),
    );
    await waitFor(() => expect(reviewCards()).toHaveLength(0));
    expect(screen.queryByText(VISUAL_A)).toBeNull();
  });

  it("换批后晚到的旧结果丢弃：不写审阅、不弹提示", async () => {
    const pending = deferred<VisualResult>();
    recaptureVisual.mockReturnValueOnce(pending.promise);
    await fetchSources(SOURCE_A);
    await requestVisual(SOURCE_A);
    await waitFor(() => expect(recaptureVisual).toHaveBeenCalledTimes(1));

    // 「按单条详情重新抓取」= 开一个新批次（会作废上一批的待审阅与在飞请求）。
    fireEvent.click(screen.getByRole("button", { name: t("jobsImport.action.refetchDetail") }));
    await waitFor(() => expect(previewFromUrl).toHaveBeenCalledTimes(2));

    pending.resolve(visualResult(VISUAL_A));
    await waitFor(() => expect(rowsOf(SOURCE_A)).toBeTruthy());
    expect(reviewCards()).toHaveLength(0);
    expect(screen.queryByText(VISUAL_A)).toBeNull();
    // 旧批次既不写审阅，也不该弹"已应用 / 失败"这类误导提示。
    expect(screen.queryByText(t("jobsImport.visual.applied"))).toBeNull();
    expect(screen.queryByText(t("jobsImport.visual.failed"))).toBeNull();
  });

  it("请求发出后被人工改过的字段：应用时保留人工值并标成未覆盖", async () => {
    recaptureVisual.mockResolvedValue(visualResult(TITLE_A));
    await fetchSources(SOURCE_A);
    await requestVisual(SOURCE_A);
    await waitFor(() => expect(reviewCards()).toHaveLength(1));

    // 待审阅期间用户自己改了公司名。
    fireEvent.change(within(rowsOf(SOURCE_A)).getByDisplayValue(COMPANY), {
      target: { value: COMPANY_EDITED },
    });
    fireEvent.click(
      within(reviewCards()[0]).getByRole("button", { name: t("jobsImport.visual.apply") }),
    );

    await waitFor(() =>
      expect(
        screen.getAllByText(t("jobsImport.visual.appliedKept", { count: 1 })).length,
      ).toBeGreaterThan(0),
    );
    // 人工值留下，没被截图盖掉；卡片里标出这个字段未覆盖。
    expect(within(rowsOf(SOURCE_A)).getByDisplayValue(COMPANY_EDITED)).toBeInTheDocument();
    expect(screen.getByText(t("jobsImport.visual.kept"))).toBeInTheDocument();
    expect(reviewCards()).toHaveLength(1);
    // 收起这张已应用的卡片，草稿仍然保留人工值。
    fireEvent.click(
      within(reviewCards()[0]).getByRole("button", { name: t("jobsImport.visual.close") }),
    );
    await waitFor(() => expect(reviewCards()).toHaveLength(0));
    expect(within(rowsOf(SOURCE_A)).getByDisplayValue(COMPANY_EDITED)).toBeInTheDocument();
  });
});

describe("来源归属的优先级（importRowSource）", () => {
  const item: RunnerItem = {
    id: 7,
    lineNo: 2,
    url: SOURCE_B,
    host: "b.example.com",
    status: "success",
    duplicateOf: null,
    preview: null,
    errorDetail: "",
    errorKind: null,
  };

  function editableRow(overrides: Partial<EditableRow> = {}): EditableRow {
    return {
      ...rowOf(TITLE_B, ""),
      key: 7002,
      batchId: 1,
      sourceItemId: 7,
      ...overrides,
    };
  }

  it("详情 URL 优先，其次是来源 URL，最后才是这行所属的那条输入", () => {
    const url = "https://b.example.com/detail/9";
    const withDetail = editableRow({
      detail_url: url,
      data: { ...rowOf(TITLE_B, "").data, source_url: SOURCE_A },
    });
    expect(resolveRowSource(withDetail, [item])).toMatchObject({ url, kind: "detail", lineNo: 2 });

    const sourceOnly = editableRow({ detail_url: "", data: rowOf(TITLE_B, SOURCE_A).data });
    expect(resolveRowSource(sourceOnly, [item])).toMatchObject({ url: SOURCE_A, kind: "source" });

    const bare = editableRow({ detail_url: "", data: rowOf(TITLE_B, "").data });
    expect(resolveRowSource(bare, [item])).toMatchObject({ url: SOURCE_B, kind: "input" });
  });

  it("没有可用来源时返回 null（调用方给这一行提示，而不是拿整段文本去抓）", () => {
    const bare = editableRow({ detail_url: "", data: rowOf(TITLE_B, "").data, sourceItemId: 99 });
    expect(resolveRowSource(bare, [item])).toBeNull();
  });
});

describe("mergeVisualReview：只合并这一行的有效字段", () => {
  function reviewOf(overrides: Partial<VisualReview> = {}): VisualReview {
    return {
      requestId: 1,
      batchId: 1,
      rowKey: 1,
      sourceItemId: 1,
      url: SOURCE_A,
      label: TITLE_A,
      // 真实调用方给的是请求那一刻的完整草稿快照（`{...row.data}`）。
      current: { ...rowOf(TITLE_A, SOURCE_A).data },
      result: visualResult(VISUAL_A),
      ...overrides,
    };
  }

  function editableRow(): EditableRow {
    return { ...rowOf(TITLE_A, SOURCE_A), key: 1, batchId: 1, sourceItemId: 1 };
  }

  it("没被改过的字段写识别值，来源不动", () => {
    const merged = mergeVisualReview(editableRow(), reviewOf());
    expect(merged.applied).toContain("company");
    expect(merged.row.data.company).toBe(VISUAL_COMPANY);
    expect(merged.row.data.source_url).toBe(SOURCE_A);
    expect(merged.kept).toEqual([]);
  });

  it("请求发出后被改过的字段保留人工值，并记为未覆盖", () => {
    const row = editableRow();
    row.data.company = COMPANY_EDITED;
    const merged = mergeVisualReview(row, reviewOf());
    expect(merged.kept).toEqual(["company"]);
    expect(merged.row.data.company).toBe(COMPANY_EDITED);
    expect(merged.row.visual_fields ?? []).not.toContain("company");
  });

  it("视觉结果里的来源地址不参与合并（来源跟着行，不跟着截图）", () => {
    expect(visualFieldsOf(visualResult(VISUAL_A).row)).not.toHaveProperty("source_url");
  });
});
