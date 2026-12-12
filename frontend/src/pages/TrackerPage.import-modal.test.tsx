// SPDX-License-Identifier: Apache-2.0
/**
 * 求职进度页的「导入预览」与「?job_id= 深链」两个域。
 *
 * 2026-10-22（行数预算审计 A10）：按 TrackerPage.test.tsx 既有豁免的触发条件从该文件
 * 拆出——本文件守「导入时不写脏数据」与「深链过滤口径」；页面通用行为与统计卡配色
 * 仍在 TrackerPage.test.tsx，共享夹具在 src/test/trackerPageHarness.tsx。
 *
 * 这两个域放同一个文件，是因为它们共用同一份 jobApiMocks（listJobs/getJob）：
 * 深链要看岗位名，导入面板的提醒下拉也拉岗位。
 */
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TRACKER_PARSE_TASK_KIND } from "../features/tracker/trackerParseStore";
import { t } from "../i18n";
import { dispatchAiTaskResult } from "../utils/aiTaskResultSink";
import { cleanupTrackerPage, renderPage, resetTrackerApiMocks } from "../test/trackerPageHarness";

const apiMocks = vi.hoisted(() => ({
  listTracks: vi.fn(),
  listTrackStats: vi.fn(),
  listTracksPage: vi.fn(),
  getTrack: vi.fn(),
  createTrack: vi.fn(),
  updateTrack: vi.fn(),
  deleteTrack: vi.fn(),
  parseTracks: vi.fn(),
  applyTracks: vi.fn(),
  exportTracks: vi.fn(),
}));

vi.mock("../api/tracker", () => apiMocks);
vi.mock("../utils/download", () => ({ downloadBlob: vi.fn(), printHtml: vi.fn() }));

// TrackerPage 还会拉岗位/简历做提醒面板下拉、深链标签岗位名；默认让它们失败走静默
// catch（与真实环境"接口不可达"同路径），深链用例再按需给 getJob 返回值。
const jobApiMocks = vi.hoisted(() => ({ listJobs: vi.fn(), getJob: vi.fn() }));

vi.mock("../api/jobs", () => jobApiMocks);

/**
 * 导入弹窗的识别已改成**服务端任务**（Q-10）：组件只负责 `startAiTask`，结果由轮询层经
 * `dispatchAiTaskResult("tracker_parse", ...)` 交回 `trackerParseStore`。这里只钉"发起了
 * 什么任务"与"结果回来后界面怎么变"，轮询本身归 `backgroundTasks` 的测试。
 *
 * 展开真实模块再覆盖：生产代码新增一个导出时，显式列举的 mock 会让调用方直接崩。
 */
const taskMocks = vi.hoisted(() => ({
  startAiTask: vi.fn(),
  attachAiTaskUi: vi.fn(() => () => {}),
  cancelAiTaskEntry: vi.fn(),
}));

vi.mock("../utils/aiTaskEntry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../utils/aiTaskEntry")>()),
  ...taskMocks,
}));

/** 弹窗打开时会先问"配了模型没有"；默认按已配置，免得每次识别都走降级分支。 */
const settingsMocks = vi.hoisted(() => ({ getLLMConfig: vi.fn() }));

vi.mock("../api/settings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/settings")>()),
  getLLMConfig: settingsMocks.getLLMConfig,
}));

beforeEach(() => {
  resetTrackerApiMocks(apiMocks, jobApiMocks);
  settingsMocks.getLLMConfig
    .mockReset()
    .mockResolvedValue({ base_url: "https://example.com", model: "m" });
  // 任务是秒回一个把手：识别结果不在 Promise 里，稍后由 `finishParseTask` 派发。
  taskMocks.startAiTask
    .mockReset()
    .mockResolvedValue({ id: 1, key: TRACKER_PARSE_TASK_KIND + "#1" });
  taskMocks.attachAiTaskUi.mockClear();
  taskMocks.cancelAiTaskEntry.mockReset();
});

afterEach(cleanupTrackerPage);

/**
 * 让"服务端任务"跑完：把结果派发给 `tracker_parse` 的 sink（等价于轮询层做的事）。
 *
 * 结果形状就是后端 `result_ref`：`items`（`TrackMergePreview`：record / action / reason /
 * current_status）、`notes`、`parse_engine`。任务化与同步端点共用 `preview_merges`，
 * 所以"会新增 / 会更新"的判决照样随预览一起到。
 */
async function finishParseTask(
  items: Record<string, unknown>[],
  notes: string[] = [],
  parseEngine: "ai" | "local" = "ai",
) {
  await waitFor(() => expect(taskMocks.startAiTask).toHaveBeenCalledTimes(1));
  await waitFor(() =>
    expect(taskMocks.attachAiTaskUi).toHaveBeenCalledWith(TRACKER_PARSE_TASK_KIND + "#1"),
  );
  await act(async () => {
    dispatchAiTaskResult(TRACKER_PARSE_TASK_KIND, 1, {
      items,
      notes,
      parse_engine: parseEngine,
    });
  });
}

/** 一条识别出的进度记录（与后端 `TrackRecordIn.model_dump()` 同形）。 */
function record(overrides: Record<string, unknown> = {}) {
  return {
    company: "示例科技",
    title: "后端开发实习生",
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
  currentStatus: string,
  overrides: Record<string, unknown> = {},
) {
  return { record: record(overrides), action, reason, current_status: currentStatus };
}

describe("TrackImportModal", () => {
  async function openImport() {
    renderPage();
    await screen.findByText(/还没有进度记录/);
    fireEvent.click(screen.getByRole("button", { name: /从通知导入/ }));
    fireEvent.change(screen.getByPlaceholderText(/按 Ctrl\+V 可以直接贴截图/), {
      target: { value: "【示例科技有限公司】您投递的「后端开发实习生」岗位已进入面试环节。" },
    });
    fireEvent.click(screen.getByRole("button", { name: /识别并预览/ }));
  }

  it("shows what will happen and why before writing anything", async () => {
    await openImport();
    await finishParseTask(
      [preview("updated", "「已投递」推进为「面试」", "applied", { evidence: "已进入面试环节" })],
      ["邮件里没有写投递日期"],
    );

    // 识别是任务而不是同步请求：正文与图片 data URL 都在 payload 里。
    expect(taskMocks.startAiTask).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: TRACKER_PARSE_TASK_KIND,
        payload: {
          source_text: "【示例科技有限公司】您投递的「后端开发实习生」岗位已进入面试环节。",
          image_data_urls: [],
        },
      }),
    );
    expect(await screen.findByText(t("trackerImport.mergeAction.updated"))).toBeInTheDocument();
    // 原因比结论重要：用户据此判断这条该不该勾。
    expect(screen.getByText("「已投递」推进为「面试」")).toBeInTheDocument();
    expect(screen.getByText("依据：已进入面试环节")).toBeInTheDocument();
    expect(screen.getByText(/邮件里没有写投递日期/)).toBeInTheDocument();
    // 有判决就不该退化成"待确认"——那只是服务端没给 action 时的兜底。
    expect(screen.queryByText(t("trackerImport.pending.tag"))).not.toBeInTheDocument();
    // 预览阶段绝不能写数据。
    expect(apiMocks.applyTracks).not.toHaveBeenCalled();
  });

  it("submits only the checked records", async () => {
    apiMocks.applyTracks.mockResolvedValue({
      items: [],
      created: 1,
      updated: 0,
      unchanged: 0,
    });

    await openImport();
    await finishParseTask([
      preview("created", "新增「示例科技 · 后端开发实习生」", ""),
      preview("unchanged", "状态本来就是「面试」，没有新变化", "interview", {
        title: "算法实习生",
      }),
    ]);

    await screen.findByText(t("trackerImport.mergeAction.created"));
    const checkboxes = screen.getAllByRole("checkbox");
    fireEvent.click(checkboxes[1]); // 取消第二条
    fireEvent.click(screen.getByRole("button", { name: /确认写入勾选的 1 条/ }));

    await waitFor(() => expect(apiMocks.applyTracks).toHaveBeenCalledTimes(1));
    const [submitted] = apiMocks.applyTracks.mock.calls[0];
    expect(submitted).toHaveLength(1);
    expect(submitted[0].title).toBe("后端开发实习生");
  });

  it("reports created and updated separately instead of a flat success", async () => {
    apiMocks.applyTracks.mockResolvedValue({ items: [], created: 1, updated: 2, unchanged: 0 });

    await openImport();
    await finishParseTask([preview("created", "新增", "")]);
    await screen.findByText(t("trackerImport.mergeAction.created"));
    fireEvent.click(screen.getByRole("button", { name: /确认写入/ }));

    // 全都说成"已保存"会让用户以为每条进度都更新了。
    expect(await screen.findByText(/新增 1 条，更新 2 条/)).toBeInTheDocument();
  });

  it("local 引擎（服务端回退关键词匹配）不预勾选：必须逐条确认，不能一键全写", async () => {
    await openImport();
    await finishParseTask([preview("created", "新增", "")], [], "local");

    await screen.findByText(t("trackerImport.mergeAction.created"));
    // 一行都没勾：点主按钮只会提示"请至少勾选一条"，不会把关键词匹配的结果一键写进去。
    fireEvent.click(screen.getByRole("button", { name: /确认写入勾选的 0 条/ }));
    expect(await screen.findByText(/请至少勾选一条/)).toBeInTheDocument();
    expect(apiMocks.applyTracks).not.toHaveBeenCalled();

    // 逐条勾上才写得出去。
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: /确认写入勾选的 1 条/ }));
    await waitFor(() => expect(apiMocks.applyTracks).toHaveBeenCalledTimes(1));
  });
});

describe("TrackerPage ?job_id= 深链（RF-11）", () => {
  it("带 job_id 进入：按其过滤并显示带岗位名的筛选标签", async () => {
    jobApiMocks.getJob.mockResolvedValue({ id: 7, title: "市场运营专员", company: "示例科技" });
    renderPage(["/tracker?job_id=7"]);

    // 过滤参数透传给分页端点。
    await waitFor(() =>
      expect(apiMocks.listTracksPage).toHaveBeenCalledWith(
        expect.objectContaining({ jobId: 7 }),
        1,
        20,
      ),
    );
    expect(await screen.findByText(/只看该岗位的投递/)).toBeInTheDocument();
    expect(screen.getByText(/市场运营专员 · 示例科技/)).toBeInTheDocument();
  });

  it("清除按钮：移除 job_id 参数并重拉（不再带过滤）", async () => {
    jobApiMocks.getJob.mockResolvedValue({ id: 7, title: "市场运营专员", company: "示例科技" });
    renderPage(["/tracker?job_id=7"]);
    await screen.findByText(/只看该岗位的投递/);

    fireEvent.click(screen.getByRole("button", { name: "清除岗位筛选" }));

    await waitFor(() =>
      expect(apiMocks.listTracksPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ jobId: undefined }),
        1,
        20,
      ),
    );
    expect(screen.queryByText(/只看该岗位的投递/)).toBeNull();
  });

  it("岗位已删除：标签仍显示但写明实话，仍可清除", async () => {
    jobApiMocks.getJob.mockRejectedValue(new Error("404"));
    renderPage(["/tracker?job_id=7"]);

    expect(await screen.findByText(/该岗位可能已删除/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "清除岗位筛选" }));
    await waitFor(() => expect(screen.queryByText(/只看该岗位的投递/)).toBeNull());
  });

  it("非法 job_id（非数字/≤0）一律忽略：不过滤、不出标签", async () => {
    renderPage(["/tracker?job_id=abc"]);
    await waitFor(() =>
      expect(apiMocks.listTracksPage).toHaveBeenCalledWith(
        expect.objectContaining({ jobId: undefined }),
        1,
        20,
      ),
    );
    expect(screen.queryByText(/只看该岗位的投递/)).toBeNull();

    cleanup();
    renderPage(["/tracker?job_id=-3"]);
    await waitFor(() =>
      expect(apiMocks.listTracksPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ jobId: undefined }),
        1,
        20,
      ),
    );
    expect(screen.queryByText(/只看该岗位的投递/)).toBeNull();
  });
});
