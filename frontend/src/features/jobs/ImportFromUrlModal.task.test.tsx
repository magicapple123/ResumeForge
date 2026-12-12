// SPDX-License-Identifier: Apache-2.0
/**
 * Q-10 · #14：批量抓取改成**服务端任务**之后的四条硬要求。
 *
 * 这四条此前无法表达（抓取跑在浏览器里）：任务类型与输入必须对得上、切页回来草稿还在、
 * 结果经 sink 回填（含"已有预览要先确认再替换"）、停止要真的调任务取消。
 *
 * 界面契约的其余部分（逐链接状态、四态、补详情、视觉重抓）仍由
 * `ImportFromUrlModal.test.tsx` 覆盖——本文件只为"任务化"这一刀单独守门。
 */
import { App as AntdApp } from "antd";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import type { FromUrlRow } from "./importFromUrlApi";
import { ImportFromUrlModal } from "./ImportFromUrlModal";
import {
  applyJobUrlImportResult,
  readJobUrlImportDraft,
  resetJobUrlImportState,
  setJobUrlImportActive,
  writeJobUrlImportDraft,
} from "./jobUrlImportStore";

vi.mock("./importFromUrlApi", () => ({
  previewFromUrl: vi.fn(),
  fetchRowDetails: vi.fn(),
  commitFromUrl: vi.fn(),
  recaptureVisual: vi.fn(),
}));

const taskMocks = vi.hoisted(() => ({
  startAiTask: vi.fn(),
  attachAiTaskUi: vi.fn(() => () => {}),
  cancelAiTaskEntry: vi.fn(),
}));

vi.mock("../../utils/aiTaskEntry", () => taskMocks);

const settingsMocks = vi.hoisted(() => ({
  getSearchConfig: vi.fn(),
}));

vi.mock("../../api/settings", () => settingsMocks);

const URL = "https://jobs.example.com/campus/position";
const TITLE = "Backend Engineer";

function row(overrides: Partial<FromUrlRow> = {}): FromUrlRow {
  const detail = `${URL}/1`;
  return {
    data: {
      title: TITLE,
      company: "Example Corp",
      location: "",
      salary: "",
      job_type: "",
      status: "",
      posted_at: "",
      source_url: detail,
      description: "",
    },
    detail_url: detail,
    summary: TITLE,
    evidence: {},
    field_states: {
      title: "filled",
      company: "filled",
      location: "not_on_page",
      salary: "not_on_page",
      job_type: "not_on_page",
      status: "not_on_page",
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
    ...overrides,
  };
}

/** 造一次"服务端跑完"的结果：行、逐链接诊断与总数都要对上（形状同后端 `result_ref`）。 */
function resultFor(url: string, rows: FromUrlRow[]): Record<string, unknown> {
  return {
    rows,
    failed: [],
    total: rows.length,
    requested: 1,
    entries: [
      {
        index: 0,
        url,
        page_url: url,
        engine: "http",
        method: "rules",
        fetched_on: "2026-12-12",
        count: rows.length,
        warnings: [],
        pages_requested: 1,
        pages_fetched: 1,
        truncated: false,
        stop_reason: "no_next",
      },
    ],
  };
}

function Harness() {
  return (
    <AntdApp>
      <MemoryRouter>
        <ImportFromUrlModal open onClose={vi.fn()} onImported={vi.fn()} />
      </MemoryRouter>
    </AntdApp>
  );
}

function textarea(): HTMLTextAreaElement {
  return screen.getByPlaceholderText(t("jobsImport.form.urlPlaceholder")) as HTMLTextAreaElement;
}

function fillUrl(value: string) {
  fireEvent.change(textarea(), { target: { value } });
}

/** 点「抓取并预览」并等到任务已建；结果由各用例自己派发（这就是"任务在服务端"的形状）。 */
async function startBatch(value = URL) {
  fillUrl(value);
  fireEvent.click(screen.getByRole("button", { name: t("jobsImport.action.fetch") }));
  await waitFor(() => expect(taskMocks.startAiTask).toHaveBeenCalled());
}

beforeEach(() => {
  taskMocks.startAiTask.mockReset();
  taskMocks.cancelAiTaskEntry.mockReset();
  taskMocks.cancelAiTaskEntry.mockResolvedValue(undefined);
  // 默认"任务建好了、还在跑"：结果由用例显式派发。
  taskMocks.startAiTask.mockResolvedValue({ id: 1, key: "job_url_import#1" });
  settingsMocks.getSearchConfig.mockReset();
  settingsMocks.getSearchConfig.mockResolvedValue({ deepseek_key_ready: true });
  resetJobUrlImportState();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("从链接导入的任务化（Q-10 #14）", () => {
  it("发起的是服务端任务：kind 与 payload 逐字段对得上", async () => {
    render(<Harness />);
    await startBatch(
      [`${URL}?utm_source=x`, "https://other.example.com/j/2", `${URL}#top`].join("\n"),
    );
    const input = taskMocks.startAiTask.mock.calls[0][0] as {
      kind: string;
      payload: Record<string, unknown>;
      label: string;
    };
    expect(input.kind).toBe("job_url_import");
    // 同批重复行只跑一次：第 3 行与第 1 行是同一个页面（碎片与跟踪参数不参与去重判断）。
    expect(input.payload).toMatchObject({
      urls: [`${URL}?utm_source=x`, "https://other.example.com/j/2"],
      engine: "auto",
      limit: 0,
      intent: "auto",
      pages: 1,
    });
    // 人话标签带条数，页头任务条直接显示它。
    expect(input.label).toBe(t("jobsImport.task.label", { count: 2 }));
  });

  it("结果经 sink 回填预览行（不等 Promise：切页回来也能接上）", async () => {
    render(<Harness />);
    await startBatch();
    // 还没派发结果时界面上没有行：只有逐链接进度里的「等待」。
    expect(screen.queryByDisplayValue(TITLE)).toBeNull();

    act(() => {
      applyJobUrlImportResult(1, resultFor(URL, [row()]));
    });
    expect(await screen.findByDisplayValue(TITLE)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: t("jobsImport.action.import", { count: 1 }) }),
    ).toBeEnabled();
  });

  it("已有预览结果时先确认再替换（不静默丢掉正在核对的草稿）", async () => {
    render(<Harness />);
    await startBatch();
    act(() => {
      applyJobUrlImportResult(1, resultFor(URL, [row()]));
    });
    expect(await screen.findByDisplayValue(TITLE)).toBeInTheDocument();

    const fresh = row({ data: { ...row().data, title: "Fresh Batch Job" } });
    act(() => {
      applyJobUrlImportResult(2, resultFor(URL, [fresh]));
    });
    // 确认框先出现：旧行此刻一个字都不该被换掉。
    expect(await screen.findByText(t("jobsImport.replace.body", { count: 1 }))).toBeInTheDocument();
    expect(screen.getByDisplayValue(TITLE)).toBeInTheDocument();

    // antd 会给两个汉字的按钮文案插一个空格（「替 换」）：按空白容忍。
    fireEvent.click(screen.getByRole("button", { name: /替\s*换/ }));
    expect(await screen.findByDisplayValue("Fresh Batch Job")).toBeInTheDocument();
  });

  it("停止抓取调的是任务取消，不是只改界面状态", async () => {
    render(<Harness />);
    await startBatch();
    fireEvent.click(screen.getAllByRole("button", { name: t("jobsImport.batch.cancel") })[0]);
    await waitFor(() =>
      expect(taskMocks.cancelAiTaskEntry).toHaveBeenCalledWith("job_url_import#1"),
    );
  });

  it("粘贴的链接与抓取参数存草稿：重开弹窗能接上", async () => {
    const { unmount } = render(<Harness />);
    fillUrl(`${URL}\nexample.com/j/2`);
    fireEvent.change(screen.getAllByRole("spinbutton")[1], { target: { value: "3" } });
    await waitFor(() =>
      expect(readJobUrlImportDraft()).toMatchObject({
        text: `${URL}\nexample.com/j/2`,
        pages: 3,
      }),
    );

    unmount();
    render(<Harness />);
    // 恢复发生在渲染期（一次性），所以打开就看得见。
    expect(textarea()).toHaveValue(`${URL}\nexample.com/j/2`);
    expect(screen.getAllByRole("spinbutton")[1]).toHaveValue("3");
  });

  it("草稿为空时不落盘（首帧空值不许抹掉已恢复的链接）", async () => {
    writeJobUrlImportDraft({ text: URL, engine: "browser", limit: null, pages: 2 });
    render(<Harness />);
    expect(textarea()).toHaveValue(URL);
    // 恢复出来的链接不会被"首帧空值"覆盖成空草稿。
    await waitFor(() => expect(readJobUrlImportDraft()?.text).toBe(URL));
  });

  it("切页回来接上正在跑的那一批：逐链接状态与停止入口都在，停止仍打到同一个任务", async () => {
    // 用户切走时弹窗被卸载，`useState` 没了；这一批活在服务端（ai_task 行）+ 模块级 store 里。
    setJobUrlImportActive({
      taskId: 5,
      key: "job_url_import#5",
      batchId: 3,
      plan: [
        { id: 1, lineNo: 1, url: URL, host: "jobs.example.com", duplicateOf: null },
        {
          id: 2,
          lineNo: 2,
          url: "https://other.example.com/j/2",
          host: "other.example.com",
          duplicateOf: null,
        },
      ],
    });
    render(<Harness />);

    // 直接接着显示"还在跑"，而不是一片空白。
    expect(
      (await screen.findAllByText(t("jobsImport.batch.status.waiting"))).length,
    ).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole("button", { name: t("jobsImport.batch.cancel") })[0]);
    await waitFor(() =>
      expect(taskMocks.cancelAiTaskEntry).toHaveBeenCalledWith("job_url_import#5"),
    );
  });

  /** 打开引擎下拉并选中一项（antd Select 的选项在 portal 里）。 */
  async function chooseEngine(label: string) {
    fireEvent.mouseDown(screen.getByRole("combobox"));
    const options = await screen.findAllByText(label);
    fireEvent.click(options[options.length - 1]);
  }

  it("显式选择 DeepSeek 网页抓取：任务 payload 如实带上这个引擎", async () => {
    render(<Harness />);
    await chooseEngine(t("jobsImport.form.engineDeepseek"));
    await startBatch();
    const input = taskMocks.startAiTask.mock.calls[0][0] as {
      payload: Record<string, unknown>;
    };
    expect(input.payload.engine).toBe("deepseek");
  });

  it("缺 DeepSeek Key 时就地给「去配置」，一次任务都不发", async () => {
    settingsMocks.getSearchConfig.mockResolvedValue({ deepseek_key_ready: false });
    render(<Harness />);
    await chooseEngine(t("jobsImport.form.engineDeepseek"));
    expect(await screen.findByText(t("jobsImport.form.deepseekMissing"))).toBeInTheDocument();
    const configure = screen.getByRole("button", {
      name: t("jobsImport.form.deepseekConfigure"),
    });
    expect(configure).toBeInTheDocument();
    fillUrl(URL);
    fireEvent.click(screen.getByRole("button", { name: t("jobsImport.action.fetch") }));
    expect(taskMocks.startAiTask).not.toHaveBeenCalled();
  });
});
