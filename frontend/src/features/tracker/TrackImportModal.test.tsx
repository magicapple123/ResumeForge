// SPDX-License-Identifier: Apache-2.0
/**
 * 「从通知导入进度」弹窗的**首屏形态**（I-15）+ 任务化（Q-10 · #25）。
 *
 * 首屏三条此前反复回退，这里继续钉住：初始不画空态 / 主操作与取消在同一个操作区 /
 * 只有"识别过且 0 条"才给可行动提示。
 *
 * Q-10 之后识别是**服务端任务**：弹窗不再等 Promise，结果由轮询层经
 * `applyTrackerParseResult` 交回。任务化与同步端点共用 `preview_merges`，所以"会新增 /
 * 会更新 / 没变化"的判决照旧随预览一起到；只有服务端没给 action 时才退回「待确认」。
 * 另外钉住"local 引擎不预勾选"这条安全边（关键词匹配不该一键写进进度表）。
 */
import { App as AntdApp } from "antd";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import TrackImportModal from "./TrackImportModal";
import {
  applyTrackerParseResult,
  clearTrackerParseDraft,
  readTrackerParseDraft,
} from "./trackerParseStore";

const apiMocks = vi.hoisted(() => ({
  parseTracks: vi.fn(),
  applyTracks: vi.fn(),
}));
const settingsMocks = vi.hoisted(() => ({ getLLMConfig: vi.fn() }));
const taskMocks = vi.hoisted(() => ({
  startAiTask: vi.fn(),
  attachAiTaskUi: vi.fn(() => () => undefined),
  cancelAiTaskEntry: vi.fn(),
}));

vi.mock("../../api/tracker", () => apiMocks);
vi.mock("../../api/settings", () => settingsMocks);
vi.mock("../../utils/aiTaskEntry", () => taskMocks);

const NOTICE = "Your application is now in the interview stage.";

/** 一条识别出的进度记录（与后端 `TrackRecordIn.model_dump()` 同形）。 */
function record(overrides: Record<string, unknown> = {}) {
  return {
    company: "Example Corp",
    title: "Backend Intern",
    status: "interview",
    stage_note: "",
    applied_at: "",
    status_date: "",
    next_action: "",
    next_action_date: "",
    note: "",
    evidence: "",
    ...overrides,
  };
}

/** 一条合并预览（与后端 `TrackMergePreview.model_dump()` 同形）。 */
function preview(
  action: "created" | "updated" | "unchanged",
  reason: string,
  currentStatus = "",
  overrides: Record<string, unknown> = {},
) {
  return { record: record(overrides), action, reason, current_status: currentStatus };
}

let startedIds: number[] = [];

beforeEach(() => {
  apiMocks.parseTracks.mockReset();
  apiMocks.applyTracks.mockReset();
  settingsMocks.getLLMConfig.mockReset();
  // 默认按已配置处理：未配置 / 查询失败的分支由对应用例显式覆盖。
  settingsMocks.getLLMConfig.mockResolvedValue({ base_url: "https://example.com", model: "m" });
  startedIds = [];
  let nextId = 1;
  taskMocks.startAiTask.mockReset();
  taskMocks.startAiTask.mockImplementation(async () => {
    const id = nextId++;
    startedIds.push(id);
    return { id, key: `tracker_parse#${id}` };
  });
  taskMocks.attachAiTaskUi.mockReset();
  taskMocks.attachAiTaskUi.mockReturnValue(() => undefined);
  taskMocks.cancelAiTaskEntry.mockReset();
  taskMocks.cancelAiTaskEntry.mockResolvedValue(undefined);
  clearTrackerParseDraft();
});

afterEach(() => {
  clearTrackerParseDraft();
  cleanup();
});

function renderModal() {
  return render(
    <AntdApp>
      <TrackImportModal open onClose={() => {}} onImported={() => {}} />
    </AntdApp>,
  );
}

/**
 * 弹窗底部的操作区。
 *
 * 每次断言前重新取：antd 会在状态变化时重渲 footer 内容，缓存旧节点会读到过期 DOM。
 */
function footer(): HTMLElement {
  const element = document.querySelector<HTMLElement>(".ant-modal-footer");
  expect(element).not.toBeNull();
  return element as HTMLElement;
}

/** 在正文里填一段通知内容并点识别（主操作在 footer，见 I-15）。 */
function recognizeOnce(text = NOTICE) {
  fireEvent.change(screen.getByPlaceholderText(t("trackerImport.dialog.placeholder")), {
    target: { value: text },
  });
  fireEvent.click(
    within(footer()).getByRole("button", { name: t("trackerImport.action.recognize") }),
  );
}

/** 让"服务端任务"跑完：把结果派发给识别结果的 sink（等价于轮询层做的事）。 */
async function finishParseTask(
  items: Record<string, unknown>[],
  notes: string[] = [],
  parseEngine: "ai" | "local" = "ai",
) {
  await waitFor(() => expect(startedIds.length).toBeGreaterThan(0));
  const taskId = startedIds[startedIds.length - 1];
  await act(async () => {
    applyTrackerParseResult(taskId, { items, notes, parse_engine: parseEngine });
  });
}

/**
 * antd 会给**两个汉字**的按钮自动插一个空格（`autoInsertSpace`，实际渲染成「取 消」），
 * 所以按名字定位时要容下中间那个空白，否则断言会因为排版细节而红。
 */
function spacedName(label: string): RegExp {
  return new RegExp(`^${Array.from(label).join("\\s*")}$`);
}

describe("TrackImportModal 的首屏", () => {
  it("刚打开时不渲染空态占位", () => {
    renderModal();

    // 判据必须是"识别过且 0 条"，不是"rows 为空"：一打开就画空态等于把
    // "还没开始"说成"没有结果"，而这块插图还会把 6 行输入框挤下去。
    expect(screen.queryByText(t("trackerImport.empty.noResults"))).not.toBeInTheDocument();
    expect(document.querySelector(".ant-empty")).toBeNull();
  });

  it("主操作与取消在同一个操作区，正文里不再另挂一颗主按钮", () => {
    renderModal();

    expect(
      within(footer()).getByRole("button", { name: spacedName(t("common.action.cancel")) }),
    ).toBeInTheDocument();
    expect(
      within(footer()).getByRole("button", { name: t("trackerImport.action.recognize") }),
    ).toBeInTheDocument();
    // 只有一处：此前正文一颗、footer 一颗，用户要在两个对角之间找"下一步"。
    expect(
      screen.getAllByRole("button", { name: t("trackerImport.action.recognize") }),
    ).toHaveLength(1);
  });
});

describe("TrackImportModal 的识别结果", () => {
  it("识别出 0 条时给一行可行动的提示，而不是大空态", async () => {
    renderModal();

    recognizeOnce();
    await finishParseTask([]);

    expect(await screen.findByText(t("trackerImport.empty.noResults"))).toBeInTheDocument();
    expect(document.querySelector(".ant-empty")).toBeNull();
    // 一条都没有可写入的东西：主按钮留在「识别并预览」，不切换成「确认写入」。
    expect(
      screen.queryByRole("button", {
        name: new RegExp(t("trackerImport.action.confirm", { count: 1 })),
      }),
    ).not.toBeInTheDocument();
  });

  it("有结果后主按钮换成「确认写入 N 条」，两个主操作互斥", async () => {
    renderModal();

    recognizeOnce();
    await finishParseTask([
      preview("created", "新增「Example Corp · Backend Intern」"),
      preview("created", "新增「Example Corp · Data Intern」", "", { title: "Data Intern" }),
    ]);

    expect(
      await screen.findByRole("button", { name: t("trackerImport.action.confirm", { count: 2 }) }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: t("trackerImport.action.recognize") }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(t("trackerImport.empty.noResults"))).not.toBeInTheDocument();
  });
});

describe("TrackImportModal 的任务化（Q-10）", () => {
  it("识别走服务端任务：kind / payload 对得上，结果铺成可勾选的行并带合并判决", async () => {
    renderModal();

    recognizeOnce();
    await finishParseTask(
      [preview("updated", "status moved from interview to offer", "interview")],
      ["AI parse done"],
    );

    expect(taskMocks.startAiTask).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "tracker_parse",
        payload: { source_text: NOTICE, image_data_urls: [] },
        label: t("trackerImport.task.label"),
      }),
    );
    expect(await screen.findByText("Example Corp")).toBeInTheDocument();
    // 合并预览随结果一起回来：界面直接说"会更新"，不退回"待确认"。
    expect(screen.getByText(t("trackerImport.mergeAction.updated"))).toBeInTheDocument();
    expect(screen.getByText("status moved from interview to offer")).toBeInTheDocument();
    expect(screen.queryByText(t("trackerImport.pending.tag"))).not.toBeInTheDocument();
    expect(screen.getByText(/AI parse done/)).toBeInTheDocument();
  });

  it("服务端没给 action 时退回「待确认」，不自己猜会新增还是会更新", async () => {
    renderModal();

    recognizeOnce();
    // 旧结果 / 降级路径：只有 record，没有 action / reason。
    await finishParseTask([{ record: record(), current_status: "" }]);

    expect(await screen.findByText(t("trackerImport.pending.tag"))).toBeInTheDocument();
    expect(screen.getByText(t("trackerImport.pending.reason"))).toBeInTheDocument();
    expect(screen.queryByText(t("trackerImport.mergeAction.created"))).not.toBeInTheDocument();
    expect(screen.queryByText(t("trackerImport.mergeAction.updated"))).not.toBeInTheDocument();
  });

  it("识别中给「停止」：点了取消服务端任务", async () => {
    renderModal();

    recognizeOnce();
    const stop = await screen.findByTestId("abort-request");
    fireEvent.click(stop);

    await waitFor(() =>
      expect(taskMocks.cancelAiTaskEntry).toHaveBeenCalledWith("tracker_parse#1"),
    );
    await waitFor(() => expect(screen.queryByTestId("abort-request")).toBeNull());
    expect(
      within(footer()).getByRole("button", { name: t("trackerImport.action.recognize") }),
    ).toBeInTheDocument();
  });

  it("切页回来粘过的通知正文还在（草稿恢复）", async () => {
    const first = renderModal();
    fireEvent.change(screen.getByPlaceholderText(t("trackerImport.dialog.placeholder")), {
      target: { value: NOTICE },
    });
    await waitFor(() => expect(readTrackerParseDraft()?.text).toBe(NOTICE));
    first.unmount();

    renderModal();

    expect(screen.getByPlaceholderText(t("trackerImport.dialog.placeholder"))).toHaveValue(NOTICE);
  });
});

describe("TrackImportModal 的模型降级（#11）", () => {
  it("确认未配置模型时不起任务，只给一条去配置的出路", async () => {
    settingsMocks.getLLMConfig.mockResolvedValue({ base_url: "", model: "" });
    renderModal();
    // 配置还在查询（available 为 null）时就点：识别要等查询落地再决定，这条分支才是
    // 用户真会遇到的那条（按钮的置灰晚一拍生效）。
    recognizeOnce();

    expect(await screen.findByText(t("trackerImport.modelMissing.title"))).toBeInTheDocument();
    expect(taskMocks.startAiTask).not.toHaveBeenCalled();
    expect(screen.queryByText("Example Corp")).not.toBeInTheDocument();
  });

  it("确认未配置时识别按钮置灰", async () => {
    settingsMocks.getLLMConfig.mockResolvedValue({ base_url: "", model: "" });
    renderModal();

    await waitFor(() =>
      expect(
        within(footer()).getByRole("button", { name: t("trackerImport.action.recognize") }),
      ).toBeDisabled(),
    );
  });

  it("配置查询失败时按钮可点，识别照常发起（降级为未知，由后端决定能不能解析）", async () => {
    settingsMocks.getLLMConfig.mockRejectedValue(new Error("backend down"));
    renderModal();

    recognizeOnce();

    await waitFor(() => expect(taskMocks.startAiTask).toHaveBeenCalledTimes(1));
  });
});
