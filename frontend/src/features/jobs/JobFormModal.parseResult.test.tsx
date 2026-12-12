// SPDX-License-Identifier: Apache-2.0
/**
 * 识别结果回到界面之后的两件事：提示条该不该弹、字段按什么顺序落位。
 *
 * 从 `JobFormModal.test.tsx` 拆出来的原因只有一条：那一份守的是「表单编辑 / 上传素材」
 * 这条线（粘贴、上传、来源标注、只提交一次），这一份守的是「解析结果怎么用」——两条
 * toast 的取舍与逐字段落位。两份共用同一套脚手架（任务 sink + 表单渲染），但断言的失败
 * 原因互不相干：改提示语不该去读上传的用例，反之亦然。
 */
import { App as AntdApp } from "antd";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import JobFormModal from "./JobFormModal";
import { t } from "../../i18n";
import type { JobMultiParseResult, ParsedJobDraft } from "../../types";
import { applyJdParseResult, clearJdParseInput } from "./jdParseStore";

const apiMocks = vi.hoisted(() => ({
  createJob: vi.fn(),
  updateJob: vi.fn(),
}));

const taskMocks = vi.hoisted(() => ({
  startAiTask: vi.fn(),
  attachAiTaskUi: vi.fn(() => () => {}),
  cancelAiTaskEntry: vi.fn(),
}));

vi.mock("../../utils/aiTaskEntry", () => taskMocks);

// 展开真实模块再覆盖：显式列出导出时，生产代码新增一个导出就会让调用方直接抛
// "export is not defined"，表现成组件崩了。
vi.mock("../../api/jobs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../api/jobs")>()),
  ...apiMocks,
}));

/**
 * 让"服务端任务"跑完：结果经 sink 派发（等价于轮询层拿到 succeeded 的那一次）。
 *
 * 任务几乎立刻完成（微任务里派发），这样 `await act(async () => {})` 一冲就能看到结果，
 * 与原先 `mockResolvedValue` 的时序等价；需要"任务一直不完成"的用例用 `mockParsePending`。
 */
function mockParse(
  result: { items: unknown[] } & Omit<Partial<JobMultiParseResult>, "items">,
) {
  const items = result.items as ParsedJobDraft[];
  const data: JobMultiParseResult = {
    items,
    parse_engine: result.parse_engine ?? items[0]?.parse_engine ?? "local",
    warnings: result.warnings ?? [],
  };
  taskMocks.startAiTask.mockImplementation(async () => {
    queueMicrotask(() => applyJdParseResult(1, data as unknown as Record<string, unknown>));
    return { id: 1, key: "jd_parse#1" };
  });
}

/** 任务一直不完成（用于"等待期读数"这类用例）。 */
function mockParsePending() {
  taskMocks.startAiTask.mockReturnValue(new Promise(() => {}));
}

const DRAFT = {
  title: "门店店长",
  company: "示例超市",
  location: "成都市武侯区",
  salary: "",
  job_type: "社招",
  description: "负责门店经营",
  requirements: "三年零售经验",
  additional_info: "",
  source_url: "",
  posted_at: "",
  status: "开放中",
  warnings: ["识别结果来自截图，请对照截图核对后再保存。"],
  parse_engine: "ai" as const,
  recognized_text: "门店店长 示例超市 成都市武侯区",
};

function renderModal(onSaved = vi.fn()) {
  const view = render(
    <AntdApp>
      <JobFormModal open initial={null} onClose={vi.fn()} onSaved={onSaved} />
    </AntdApp>,
  );
  return view;
}

function pasteScreenshot(textarea: HTMLElement, name = "shot.png") {
  const file = new File([new Uint8Array(64)], name, { type: "image/png" });
  fireEvent.paste(textarea, {
    clipboardData: { items: [{ kind: "file", type: "image/png", getAsFile: () => file }] },
  });
}

beforeEach(() => {
  apiMocks.createJob.mockReset();
  apiMocks.updateJob.mockReset();
  taskMocks.startAiTask.mockReset();
  taskMocks.cancelAiTaskEntry.mockReset();
  clearJdParseInput();
});

afterEach(() => cleanup());

/** T9-a/D：两条 toast 不许同时出现——只有真的回填了字段才说"已填入表单"。 */
describe("JobFormModal 识别结果提示（回填与否）", () => {
  const SUCCESS_RULE = "已使用本地规则识别并填入表单，请核对后再保存";
  const NO_FIELDS = "没有识别到内容，表单未改动";

  const EMPTY_DRAFT = {
    ...DRAFT,
    title: "",
    company: "",
    location: "",
    description: "",
    requirements: "",
    additional_info: "",
    source_url: "",
    posted_at: "",
    parse_engine: "local" as const,
    recognized_text: "",
  };

  it("只弹「表单未改动」，不弹「已填入表单」", async () => {
    mockParse({ items: [EMPTY_DRAFT] });
    renderModal();

    // 纯截图 + 文本模型 + OCR 全失败：后端现在短路返回一份空草稿
    pasteScreenshot(screen.getByLabelText("完整招聘信息"));
    await waitFor(() => expect(screen.getByAltText("shot.png")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /识别并填充/ }));

    expect(await screen.findByText(NO_FIELDS)).toBeInTheDocument();
    // 关键断言：另一条（假的成功提示）必须不出现
    expect(screen.queryByText(SUCCESS_RULE)).not.toBeInTheDocument();
  });

  it("回填了字段时仍然弹「已填入表单」，且不弹「表单未改动」", async () => {
    mockParse({ items: [{ ...DRAFT, parse_engine: "local" }] });
    renderModal();

    fireEvent.change(screen.getByLabelText("完整招聘信息"), { target: { value: "门店店长" } });
    fireEvent.click(screen.getByRole("button", { name: /识别并填充/ }));

    expect(await screen.findByText(SUCCESS_RULE)).toBeInTheDocument();
    expect(screen.queryByText(NO_FIELDS)).not.toBeInTheDocument();
  });
});

/** I-35：识别结果逐字段落位。用假定时器推进，断言"顺序"而不是"多久"。 */
describe("JobFormModal 逐字段落位", () => {
  const TEXTAREA = "完整招聘信息";

  async function startRecognition() {
    fireEvent.change(screen.getByLabelText(TEXTAREA), { target: { value: "门店店长" } });
    fireEvent.click(screen.getByRole("button", { name: /识别并填充/ }));
    // 先让接口 promise 落地（不推进定时器，此时一个字段都还没写）
    await act(async () => {});
  }

  it("fills fields in the fixed order instead of all at once", async () => {
    vi.useFakeTimers();
    try {
      mockParse({ items: [DRAFT] });
      renderModal();
      await startRecognition();

      // 第一步：岗位名称（顺序表的第一项）
      await act(async () => {
        vi.advanceTimersByTime(0);
      });
      expect(screen.getByLabelText("岗位名称")).toHaveValue("门店店长");
      // 岗位描述排在第 5 步，此时必须还是空的
      expect(screen.getByLabelText("岗位描述（JD）")).toHaveValue("");

      await act(async () => {
        vi.advanceTimersByTime(240);
      });
      expect(screen.getByLabelText("岗位描述（JD）")).toHaveValue("负责门店经营");

      // 走完之后：所有有值的字段都到了，没有值的字段不被写（不会闪一下再变空）
      await act(async () => {
        vi.advanceTimersByTime(600);
      });
      expect(screen.getByLabelText("公司名称")).toHaveValue("示例超市");
      expect(screen.getByLabelText("薪资范围")).toHaveValue("");
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops writing fields once the dialog is closed mid-fill", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    mockParse({ items: [DRAFT] });
    renderModal();
    await startRecognition();

    // 第一步刚写进去就关窗：剩下的 5 个字段还排在队列里
    await waitFor(() => expect(screen.getByLabelText("岗位名称")).toHaveValue("门店店长"));
    fireEvent.click(screen.getByRole("button", { name: /取\s*消/ }));

    // 关闭后继续走时间：不能在已卸载的表单上继续写（React 会报 update on unmounted）
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    expect(consoleError.mock.calls.filter((call) => String(call[0]).includes("unmounted"))).toEqual(
      [],
    );
    consoleError.mockRestore();
  });

  it("shows how many seconds the recognition has been running", async () => {
    vi.useFakeTimers();
    mockParsePending();
    try {
      renderModal();
      await startRecognition();

      await act(async () => {
        vi.advanceTimersByTime(3000);
      });
      // 读数只在等待期出现：没有它，"识别中"就是一枚永远转的圈。
      // 文案复用既有的 `backgroundTasks.bar.elapsed`（不新增键），所以按该键取。
      expect(
        screen.getByText(t("backgroundTasks.bar.elapsed", { seconds: 3 })),
      ).toBeInTheDocument();

      await act(async () => {
        applyJdParseResult(1, { items: [DRAFT], parse_engine: "ai", warnings: [] });
      });
      await act(async () => {
        vi.advanceTimersByTime(1000);
      });
      expect(
        screen.queryByText(t("backgroundTasks.bar.elapsed", { seconds: 4 })),
      ).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
